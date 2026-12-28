// Everything around the task engine: the island, the app window, the keys, the open microphone,
// the tray. The engine only ever hears "do this"; it does not know how the request arrived.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { release } from 'node:os'
import { join } from 'node:path'
import { arabicAddress } from '../src/arabic.mjs'
import { createListener } from '../src/listener.mjs'
import { phrasesFor } from '../src/phrases.mjs'
import { selfCommand } from '../src/self-commands.mjs'
import { laterTasks } from '../src/task-queue.mjs'
import { createBrain, ORIGINS, PROVIDERS } from './brain.mjs'
import { createEarsHost, findEars } from './ears-host.mjs'
import { createFullscreenCheck } from './fullscreen.mjs'
import { createHearing } from './hearing.mjs'
import { createKeyStore } from './key-store.mjs'
import { createReport } from './natta-report.mjs'
import { createSettings } from './natta-settings.mjs'
import { createNattaTray } from './natta-tray.mjs'
import { createAppWindow, createIslandWindow } from './natta-windows.mjs'
import { testImage } from './probe.mjs'
import { sameWindowUrl } from './window-policy.mjs'

const KEY_PAGES = {
  google: 'https://aistudio.google.com/apikey',
  deepseek: 'https://platform.deepseek.com/api_keys',
  openrouter: 'https://openrouter.ai/settings/keys',
}
const HISTORY = 12
const FRONT = /برنامج|تطبيق|[اأ]بلي?كيشن/u

// Started by Windows or by an update. Nobody asked for the app then.
const byItself = (argv) => argv.includes('--at-login') || argv.includes('--hidden')

// Automated checks talk to a stand-in on this computer. Nothing outside it can be named here.
export function testOrigins(value) {
  const url = value ? URL.parse(value) : null
  if (!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return ORIGINS
  return Object.fromEntries(PROVIDERS.map((provider) => [provider, url.origin + '/' + provider]))
}

export function createNatta({ electron, app, loginItems = app, root, directory, engine, updater = () => null, legacyKeys = () => ({}), env = process.env, argv = process.argv, platform = process.platform }) {
  const { ipcMain, shell, powerMonitor, globalShortcut } = electron
  // Otherwise Chromium downloads an English dictionary at every first start. Nothing here needs one.
  electron.session.defaultSession.setSpellCheckerEnabled(false)
  const settings = createSettings(directory)
  const keys = createKeyStore({ safeStorage: electron.safeStorage, directory, platform, legacy: legacyKeys })
  const report = createReport({ secrets: () => PROVIDERS.map(keys.get) })
  const memory = join(directory, 'brain.json')
  const brain = createBrain({
    getKey: keys.get,
    // Chromium's network: it knows the proxy of the computer and trusts the certificates Windows
    // trusts, so antivirus programs that inspect HTTPS do not break it.
    send: (url, options) => electron.net.fetch(url, options),
    origins: testOrigins(env.NATTA_TEST_API),
    load: () => {
      try {
        return JSON.parse(readFileSync(memory, 'utf8'))
      } catch {
        return null
      }
    },
    save: (data) => {
      try {
        writeFileSync(memory + '.tmp', JSON.stringify(data), { mode: 0o600 })
        renameSync(memory + '.tmp', memory)
      } catch {}
    },
    onStatus: () => changed(),
    onProblem: ({ route, code, status, message, ms }) => report.add('model', `${route} ${code}${status ? ' ' + status : ''} after ${ms} ms: ${message}`),
  })

  let quitting = false
  let voice = 'idle' // idle, awake, understanding
  let speaking = false
  let typing = false
  let mic = { state: 'starting', label: '', device: '', devices: [] }
  let task = { phase: 'idle', text: '' }
  let queue = null
  let note = null
  let noteId = 0
  let history = []
  let running = null
  let checks = {}
  let update = null
  let hidden = false

  const micWanted = () => settings.get().mic && !tray.isLocked()

  // ---- what the windows show ------------------------------------------------------------------
  function keyView() {
    const { keys: hints, ...storage } = keys.status()
    const states = brain.status()
    return { ...storage, list: Object.fromEntries(PROVIDERS.map((provider) => [provider, { ...states[provider], hint: hints[provider], ...checks[provider] }])) }
  }
  const view = () => ({
    version: app.getVersion(), platform, settings: settings.get(), keys: keyView(), mic: { ...mic, on: settings.get().mic, locked: tray.isLocked() }, ears: ears.state,
    voice, speaking, task, queue, note, history, update,
  })
  let telling = false
  function changed() {
    if (telling || quitting) return
    telling = true
    setImmediate(() => {
      telling = false
      if (quitting) return
      const now = view()
      tell(island.win, 'state', now)
      appWindow.send('state', now)
      tray.refresh()
    })
  }
  const tell = (win, op, value) => {
    if (win && !win.isDestroyed()) win.webContents.send('natta:event', op, value)
  }
  // One short sentence that is not the result of a task: "مسمعتش كويس", "محتاجة مفتاح".
  function say(code, data = {}) {
    note = { id: ++noteId, at: Date.now(), code, ...data }
    reveal()
    changed()
  }

  // ---- requests -------------------------------------------------------------------------------
  const installed = () => {
    try {
      return engine.knownApps()
    } catch {
      return null
    }
  }
  const isKnown = (text) => Boolean(selfCommand(text) || arabicAddress(text) || engine.isLocal(text))

  // A new request that the engine has not started yet. Until then it talks about the one before.
  let coming = null
  function remember(text, spoken) {
    const item = { id: Date.now() + Math.random(), text, spoken, at: Date.now(), status: 'working', answer: '' }
    history = [item, ...history].slice(0, HISTORY)
    return item
  }
  function end(status, answer = '') {
    if (!running) return
    settle(running, status, answer)
    running = null
  }
  const settle = ({ id }, status, answer = '') => (history = history.map((item) => (item.id === id ? { ...item, status, answer } : item)))

  async function request(text, { spoken = false } = {}) {
    text = String(text ?? '').trim().slice(0, 2500)
    if (!text || quitting) return
    note = null
    const own = selfCommand(text)
    // "اقفلي البرنامج" means her window while it is open, and the window in front otherwise.
    if (own === 'close' && !appWindow.isOpen() && FRONT.test(text)) text = 'اقفلي النافذة'
    else if (own) return self(own)
    if (tray.isLocked()) return
    reveal()
    // "لما تخلصي ..." joins the list. "وطي الصوت" is done on the side. Anything else replaces what is running.
    if (working() && laterTasks(text)) {
      say('queued')
      return engine.submit(text, { voice: spoken })
    }
    if (running && engine.isSmall(text) && (running === coming || engine.isWorking())) return aside(text, spoken)
    end('stopped')
    const mine = (running = coming = remember(text, spoken))
    // Show at once that she got it. The first look at the screen takes a moment.
    task = { phase: 'thinking', text: '' }
    changed()
    try {
      await engine.findApps(text).catch(() => {})
      // Something else was asked for meanwhile, or "وقفي".
      if (running !== mine) return
      if (!brain.connected().length && !engine.isLocal(text) && !arabicAddress(text)) {
        end('failed', 'natta:no-key')
        task = { phase: 'idle', text: '' }
        return say('need-key')
      }
      await engine.takeHands()
      if (running !== mine) return
      coming = null
      engine.submit(text, { voice: spoken })
    } catch (error) {
      report.add('request', error.message)
      if (running !== mine) return
      end('failed', error.message)
      task = { phase: 'error', text: error.message, at: Date.now() }
      changed()
    }
  }

  /** A small thing while she works on something bigger. It has its own line and its own answer. */
  async function aside(text, spoken) {
    const mine = remember(text, spoken)
    changed()
    try {
      const { message } = await engine.aside(text)
      settle(mine, 'done', message)
      say('done', { text: message })
    } catch (error) {
      report.add('request', error.message)
      settle(mine, 'failed', error.message)
      say('failed', { text: error.message })
    }
  }

  function self(command) {
    switch (command) {
      case 'open': return void open('home')
      case 'settings': return void open('settings')
      case 'keys': return void open('keys')
      case 'close':
        appWindow.hide()
        return say('closed')
      case 'mic-off':
        setMic(false)
        return say('mic-off')
      case 'hide':
        hidden = true
        return island.win.hide()
      case 'show':
        return say('here')
      case 'quit':
        return tray.quit()
    }
  }

  // The person hid the island, or a film covers the screen. Being called brings it back.
  function reveal() {
    if (hidden || island.isAway()) {
      hidden = false
      island.show()
    }
  }

  async function open(page = 'home') {
    if (quitting) return
    await appWindow.open(page)
    changed()
  }

  // ---- the open microphone --------------------------------------------------------------------
  const ears = createEarsHost({
    files: findEars({ root, env }),
    onState: (state) => {
      if (state === 'missing') report.add('ears', 'the recognizer files are missing')
      changed()
    },
    onProblem: (message) => report.add('ears', message),
    onSpeech(on) {
      if (speaking === on) return
      speaking = on
      tell(island.win, 'speaking', on)
      appWindow.send('speaking', on)
    },
    onHeard: ({ text, samples }) => {
      if (env.NATTA_LOG === '1') console.info('[natta] heard', JSON.stringify(text))
      void listener.heard({ text, samples })
    },
  })
  const working = () => ['thinking', 'running'].includes(task.phase)
  const listener = createListener({
    isKnown,
    phrases: () => phrasesFor(installed()),
    hearing: createHearing(brain),
    useCloud: () => settings.get().cloud,
    needName: () => settings.get().needName,
    context: () => ({ asking: task.phase === 'review' || Boolean(queue?.held) || task.phase === 'paused', working: working() }),
    onAwake(on) {
      voice = on ? 'awake' : 'idle'
      island.setCalled(on)
      if (on) reveal()
      changed()
    },
    onUnderstanding(on) {
      voice = on ? 'understanding' : listener.isAwake() ? 'awake' : 'idle'
      if (on) reveal()
      changed()
    },
    onRequest: (text) => void request(text, { spoken: true }),
    onAnswer: (yes) => answer(yes),
    onStop: () => stop(),
    onLost: () => say('lost'),
  })

  function setMic(on) {
    settings.set({ mic: on })
    applyMic()
    changed()
  }
  function applyMic() {
    const on = micWanted()
    if (on) ears.start()
    else {
      listener.cancel()
      ears.stop()
      speaking = false
    }
    mic = { ...mic, state: on ? (mic.state === 'off' ? 'starting' : mic.state) : 'off' }
    tell(island.win, 'mic', { on, device: settings.get().device })
  }

  // ---- answers ----------------------------------------------------------------------------------
  function answer(yes) {
    if (task.phase === 'review') return engine.answer(task.id, yes)
    if (queue?.held) return yes ? engine.queue.resume() : queue.held.reason === 'condition' ? engine.queue.skip() : engine.queue.clear()
    if (task.phase === 'paused') return yes ? engine.resume() : stop()
  }
  function stop() {
    listener.cancel()
    engine.stop()
    end('stopped')
    task = { phase: 'idle', text: '' }
    note = null
    changed()
  }

  /** Everything the engine says arrives here. */
  function fromEngine(op, value) {
    if (coming && coming === running && (op === 'state' || op === 'error')) return
    if (op === 'state') {
      const { phase, text = '' } = value
      // A stop the person asked for needs no message.
      if (phase === 'idle' && running && !['thinking', 'running'].includes(task.phase)) end('stopped')
      task = {
        phase, text, at: Date.now(), id: value.id, review: value.review, message: value.messageReview, countdownMs: value.countdownMs ?? 0, until: value.countdownMs ? Date.now() + value.countdownMs : 0,
        uncertain: value.uncertain === true, fromModel: value.fromModel === true,
      }
      if (phase === 'done') end('done', text)
      if (phase === 'error') {
        report.add('engine', text)
        end('failed', text)
      }
      island.setOpen(['review', 'paused'].includes(phase))
      if (['review', 'paused', 'done', 'error'].includes(phase)) {
        reveal()
        island.place()
      }
      // She has to see the screen, not her own window.
      if (phase === 'thinking' && appWindow.isOpen() && brain.connected().length && !engine.isLocal(running?.text ?? '')) appWindow.minimize()
      changed()
    } else if (op === 'queue') {
      queue = value?.items?.length ? value : null
      changed()
    } else if (op === 'error') {
      report.add('engine', String(value))
      if (working()) return
      end('failed', String(value))
      task = { phase: 'error', text: String(value), at: Date.now() }
      reveal()
      changed()
    } else if (op === 'updateStatus') {
      update = value
      changed()
    }
  }

  // ---- keys -------------------------------------------------------------------------------------
  async function checkKey(provider) {
    if (!keys.get(provider)) return null
    checks = { ...checks, [provider]: { checking: true } }
    changed()
    const key = keys.get(provider)
    const result = await brain.check(provider, { image: testImage })
    if (keys.get(provider) !== key) return null
    checks = { ...checks, [provider]: { checking: false, checked: result } }
    changed()
    return result
  }
  function setKey({ provider, key }) {
    const placed = keys.set(provider, key)
    brain.forget(placed.provider)
    engine.brainChanged()
    void checkKey(placed.provider)
    changed()
    return placed
  }
  function removeKey(provider) {
    keys.remove(provider)
    brain.forget(provider)
    const { [provider]: _, ...rest } = checks
    checks = rest
    engine.brainChanged()
    changed()
  }

  // ---- windows ----------------------------------------------------------------------------------
  const fullscreen = createFullscreenCheck({ platform, screen: electron.screen })
  const island = createIslandWindow({
    electron, root, platform,
    isFullscreen: () => hidden || fullscreen(),
    wantsHiding: () => hidden || settings.get().hideInFullscreen,
    onHover: (over) => tell(island.win, 'hover', over),
    onBlur: () => tell(island.win, 'blur', null),
  })
  const appWindow = createAppWindow({ electron, root, platform, isQuitting: () => quitting || tray.isQuitting(), onOpen: () => changed(), onClose: () => changed() })
  const tray = createNattaTray({
    electron, app: loginItems, root, platform, settings,
    hooks: { setMic, stop, open: (page) => void open(page), changed, quit: () => (quitting = true, app.quit()) },
  })

  const from = (event, target, url) => {
    const win = target
    return Boolean(win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && sameWindowUrl(event.senderFrame.url.split('#')[0], url, platform))
  }
  const micOnly = (contents, permission, details) =>
    contents === island.win.webContents && permission === 'media' && !(details?.mediaTypes ?? [details?.mediaType]).includes('video')
  const profile = island.win.webContents.session
  profile.setPermissionCheckHandler((contents, permission, _origin, details) => micOnly(contents, permission, details))
  profile.setPermissionRequestHandler((contents, permission, callback, details) => callback(micOnly(contents, permission, details)))

  let lastLevel = 0
  ipcMain.on('natta:sound', (event, samples) => {
    if (!from(event, island.win, island.url) || !(samples instanceof Float32Array) || !samples.length || samples.length > 8000 || !micWanted()) return
    if (appWindow.isOpen() && Date.now() - lastLevel > 60) {
      lastLevel = Date.now()
      let sum = 0
      for (const value of samples) sum += value * value
      appWindow.send('level', Math.sqrt(sum / samples.length))
    }
    ears.push(samples)
  })

  const forIsland = {
    ready: () => {
      applyMic()
      return view()
    },
    shape: (shape) => {
      if ([shape?.x, shape?.y, shape?.width, shape?.height].every(Number.isFinite)) island.setShape(shape)
    },
    open: (value) => {
      typing = value === true
      island.setOpen(value === true || ['review', 'paused'].includes(task.phase))
      if (value === true) island.focus()
    },
    'mic-state': (state) => {
      const before = mic.state
      mic = { ...mic, ...state }
      if (before === 'on' && state.state !== 'on') ears.reset()
      if (!['on', 'off', 'starting'].includes(state.state) && state.state !== before) report.add('microphone', state.state)
      changed()
    },
  }
  const forApp = {
    ready: () => {
      appWindow.pageReady()
      return { ...view(), glass: appWindow.glass(), bounds: appWindow.bounds() }
    },
    'set-key': setKey,
    'remove-key': (provider) => PROVIDERS.includes(provider) && removeKey(provider),
    'check-key': (provider) => PROVIDERS.includes(provider) && checkKey(provider),
    'key-page': (provider) => KEY_PAGES[provider] && shell.openExternal(KEY_PAGES[provider]),
    'mic-privacy': () => platform === 'win32' && shell.openExternal('ms-settings:privacy-microphone'),
    settings(patch) {
      const { atLogin, mic: _mic, ...rest } = patch ?? {}
      const before = settings.get()
      settings.set(rest)
      if (typeof atLogin === 'boolean') tray.startWithComputer(atLogin)
      if (before.device !== settings.get().device) applyMic()
      engine.brainChanged()
      changed()
      return settings.get()
    },
    close: () => appWindow.hide(),
    minimize: () => appWindow.minimize(),
    'check-update': () => updater()?.check?.({}),
    'apply-update': () => engine.applyUpdate(),
    quit: () => tray.quit(),
    // For somebody who can help. Says what went wrong, never what was asked for and never a key.
    'copy-report'() {
      const now = view()
      const states = Object.entries(now.keys.list).map(([provider, key]) => `${provider} ${key.connected ? key.state : 'none'}`).join(', ')
      electron.clipboard.writeText(report.text([
        `Natta ${now.version}, ${platform} ${release()}, screen ${electron.screen.getPrimaryDisplay().size.width}x${electron.screen.getPrimaryDisplay().size.height} at ${electron.screen.getPrimaryDisplay().scaleFactor}`,
        `Keys: ${states}`, `Microphone: ${now.mic.on ? now.mic.state : 'closed'}, ears ${now.ears}`, `Programs known: ${installed()?.apps?.length ?? 0}`, `Asks: ${now.settings.policy}, name needed: ${now.settings.needName}, second listening: ${now.settings.cloud}`,
      ]))
      return true
    },
  }
  const forBoth = {
    submit: (text) => void request(text),
    stop: () => stop(),
    answer: (yes) => answer(yes === true),
    mic: (on) => setMic(on === true),
    listen: () => {
      if (!settings.get().mic) setMic(true)
      listener.wake()
    },
  }
  ipcMain.handle('natta:call', async (event, op, value) => {
    const table = from(event, island.win, island.url) ? forIsland : from(event, appWindow.win, appWindow.url) ? forApp : null
    const run = table && (Object.hasOwn(table, op) ? table[op] : Object.hasOwn(forBoth, op) ? forBoth[op] : null)
    if (!run) return { error: 'refused' }
    try {
      return (await run(value)) ?? null
    } catch (error) {
      return { error: error.code ?? error.message, other: error.other }
    }
  })

  // A locked or sleeping computer hears nothing and does nothing.
  const away = (reason) => () => {
    tray.lock(reason)
    engine.stop()
    engine.rest()
    applyMic()
    changed()
  }
  const back = (reason) => () => {
    tray.unlock(reason)
    ears.reset()
    applyMic()
    island.place()
    changed()
  }
  powerMonitor.on('lock-screen', away('lock'))
  powerMonitor.on('unlock-screen', back('lock'))
  powerMonitor.on('suspend', away('sleep'))
  powerMonitor.on('resume', back('sleep'))

  return {
    brain, keys, settings, island, appWindow, tray, fromEngine, request, open, view,
    /** The card for writing a request is open. */
    typing: () => typing,
    /** Another start of Natta by name means: show me the app. */
    openAgain: (argv = []) => (byItself(argv) ? undefined : void open('home')),
    async start() {
      tray.show()
      await island.load()
      island.show()
      // Started by the computer, only the island appears. Started by a person, the app does too.
      if (settings.first) settings.set({})
      if (app.isPackaged) tray.keepStarting()
      if (!byItself(argv)) void open(brain.connected().length ? 'home' : 'keys')
      try {
        globalShortcut.register('Control+Shift+Space', () => tell(island.win, 'type', null))
      } catch {}
      setTimeout(() => {
        installed()
        void brain.warm()
        void engine.refreshApps()
      }, 1500).unref?.()
    },
    async dispose() {
      quitting = true
      listener.cancel()
      tray.destroy()
      await ears.dispose()
    },
  }
}
