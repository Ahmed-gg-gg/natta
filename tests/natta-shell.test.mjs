import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cleanTranscript, level } from '../desktop/ears.mjs'
import { createEarsHost, findEars } from '../desktop/ears-host.mjs'
import { coversScreen, createFullscreenCheck } from '../desktop/fullscreen.mjs'
import { createHearing, wavBase64 } from '../desktop/hearing.mjs'
import { cleanSettings, createSettings, DEFAULTS } from '../desktop/natta-settings.mjs'
import { testOrigins } from '../desktop/natta-shell.mjs'
import { APP, appPlace, ISLAND, islandPlace } from '../desktop/natta-windows.mjs'
import { ORIGINS } from '../desktop/brain.mjs'
import { arabicSpelling, phrasesFor } from '../src/phrases.mjs'
import { quickIntent } from '../src/quick-intents.mjs'
import { startsWriting } from '../src/writing.mjs'
import { selfCommand } from '../src/self-commands.mjs'
import { nearest } from '../src/spoken.mjs'
import { arabicAddress } from '../src/arabic.mjs'
import { browserAddress, quickPlan } from '../src/fast.mjs'
import { parseSystemCommand } from '../src/system-commands.mjs'
import { chooseDevice, tidyLabel } from '../ui/natta/mic.mjs'

test('only a request about Natta herself opens her window', () => {
  const cases = {
    'افتحي التطبيق': 'open', 'افتح نفسك': 'open', 'وريني نطة': 'open', 'افتحي إعداداتك': 'settings', 'افتحي الإعدادات بتاعتك': 'settings', 'افتحي المفاتيح': 'keys', 'عايز أغير المفتاح': 'keys',
    'اقفلي التطبيق': 'close', 'اقفلي إعداداتك': 'close', 'اقفلي المايك': 'mic-off', 'بطلي تسمعي': 'mic-off', 'اختفي': 'hide', 'اظهري': 'show', 'اقفلي نفسك خالص': 'quit',
  }
  for (const [text, command] of Object.entries(cases)) assert.equal(selfCommand(text), command, text)
  // These belong to the computer, not to her.
  for (const text of ['افتحي الإعدادات', 'افتحي إعدادات الصوت', 'اقفلي الجهاز', 'اقفلي الصوت', 'افتحي يوتيوب', 'افتحي تطبيق الواتساب', 'اقفلي كروم', 'متقفليش التطبيق', 'open settings', '']) assert.equal(selfCommand(text), null, text)
})

test('the programs of this computer can be called by their Arabic sound', () => {
  assert.equal(arabicSpelling('Roblox'), 'روبلوكس')
  const installed = { apps: [{ name: 'HackFix' }, { name: 'PlanetVPN' }, { name: 'Google Chrome' }, { name: 'Go' }] }
  const list = phrasesFor(installed)
  assert.equal(phrasesFor(installed), list, 'built once, compared all day')
  const find = (text) => nearest(text, list, { least: 0.6, margin: 0.05 })?.text
  assert.equal(find('افتحي هاك فيكس'), 'افتحي HackFix')
  assert.equal(find('اقفلي بلانت في بي ان'), 'اقفلي PlanetVPN')
  assert.equal(find('افتحي كروم'), 'افتحي كروم')
  assert.ok(!list.some(({ text }) => text.endsWith(' Go')), 'two letters sound like everything')
  for (const phrase of list.filter(({ careful }) => careful)) assert.match(phrase.text, /جهاز|كمبيوتر|لاب|ريستارت|شاشة|شاشه|خروج/)
})

test('everything the listener recognises by its sound is something she really does', () => {
  const installed = { apps: ['Google Chrome', 'WhatsApp', 'Discord', 'Notepad', 'HackFix', 'Calculator'].map((name) => ({ name, path: 'C:/' + name + '.lnk', appId: name, platform: 'win32' })) }
  const understood = (text) => {
    try {
      return Boolean(selfCommand(text) || startsWriting(text) || quickIntent(text, { closed: true }) || arabicAddress(text) || parseSystemCommand(text) || browserAddress(text) || quickPlan(text, { desktop: true, mode: 'vision', quick: true }, undefined, 0, installed))
    } catch {
      return false
    }
  }
  assert.deepEqual(phrasesFor(installed).map(({ text }) => text).filter((text) => !understood(text)), [])
})

test('settings survive nonsense and a restart', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'natta-settings-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const settings = createSettings(directory)
  assert.equal(settings.first, true)
  assert.equal(settings.get().mic, true, 'the microphone is open from the first start')
  settings.set({ mic: false, policy: 'smart', nonsense: 1, needName: 'yes' })
  const again = createSettings(directory)
  assert.equal(again.first, false)
  assert.deepEqual(again.get(), { ...DEFAULTS, mic: false, policy: 'smart' })
  writeFileSync(join(directory, 'natta.json'), '{broken')
  assert.deepEqual(createSettings(directory).get(), DEFAULTS)
  assert.equal(cleanSettings({ policy: 'never-ask' }).policy, 'turbo')
})

test('films and games are told from the desktop and from ordinary windows', () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 }
  const full = { left: 0, top: 0, right: 1920, bottom: 1080 }
  assert.equal(coversScreen({ rect: full, style: 0x94000000, name: 'UnityWndClass' }, display), true)
  assert.equal(coversScreen({ rect: full, style: 0x94000000, name: 'WorkerW' }, display), false)
  // A maximised window sticks out on every side but keeps its title bar.
  assert.equal(coversScreen({ rect: { left: -8, top: -8, right: 1928, bottom: 1088 }, style: 0x14cf0000, name: 'Notepad' }, display), false)
  assert.equal(coversScreen({ rect: { ...full, bottom: 1032 }, style: 0x94000000, name: 'x' }, display), false)
  assert.equal(createFullscreenCheck({ platform: 'linux' })(), false)
  assert.equal(createFullscreenCheck({ platform: 'win32', load: () => { throw Error('no koffi') } })(), false)
})

test('starting with the computer twice never opens the app', async () => {
  const { claimSingleInstance } = await import('../desktop/single-instance.mjs')
  const app = Object.assign(new EventEmitter(), { requestSingleInstanceLock: () => true })
  const seen = []
  claimSingleInstance(app, (argv) => seen.push(argv))
  app.emit('second-instance', {}, ['Natta.exe', '--at-login'], 'C:/')
  app.emit('second-instance', {}, ['Natta.exe'], 'C:/')
  assert.deepEqual(seen, [['Natta.exe', '--at-login'], ['Natta.exe']])
})

test('the island sits at the top centre of any screen', () => {
  for (const workArea of [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 0, y: 48, width: 1366, height: 720 }, { x: -2560, y: 0, width: 2560, height: 1400 }]) {
    const place = islandPlace({ workArea })
    assert.ok(Math.abs(place.x + place.width / 2 - (workArea.x + workArea.width / 2)) <= 1)
    assert.equal(place.y, workArea.y + ISLAND.top)
  }
})

test('the app fits every screen and never opens under the island', () => {
  // 1080p at 100, 125 and 150 percent, a small laptop, the same one enlarged, and a second screen on the left.
  for (const [x, y, width, height, full] of [[0, 0, 1920, 1032, true], [0, 0, 1536, 816, true], [0, 0, 1280, 672], [0, 0, 1366, 720], [0, 0, 1093, 566], [-2560, 40, 2560, 1360, true], [0, 0, 683, 480]]) {
    const place = appPlace({ workArea: { x, y, width, height } })
    const margin = APP.margin * place.zoom
    assert.ok(place.x + margin >= x && place.x + place.width - margin <= x + width + 1, `${width}x${height} wide`)
    assert.ok(place.y + margin >= y + 53 && place.y + place.height - margin <= y + height + 1, `${width}x${height} high`)
    assert.ok(place.y + place.height <= y + height + 1)
    assert.equal(place.zoom === 1, full === true, `${width}x${height}: ${place.zoom}`)
  }
})

test('a headset keeps its music: another microphone is preferred to Bluetooth', () => {
  const devices = [{ id: 'default', label: '' }, { id: 'a', label: 'Headset (WH-1000XM5 Hands-Free)' }, { id: 'b', label: 'Stereo Mix (Realtek)' }, { id: 'c', label: 'Microphone Array (Realtek)' }]
  assert.equal(chooseDevice(devices, '', 'Headset (WH-1000XM5 Hands-Free)').id, 'c')
  assert.equal(chooseDevice(devices, 'a', '').id, 'a', 'the choice of the person wins')
  assert.equal(chooseDevice(devices, 'gone', 'Microphone Array (Realtek)'), null, 'the system default is fine')
  assert.equal(chooseDevice(devices.slice(0, 2), '', 'Headset (WH-1000XM5 Hands-Free)'), null, 'the only microphone is used')
  assert.equal(tidyLabel('Default - Microphone (USB Audio) (0d8c:0014)'), 'Microphone (USB Audio)')
})

test('checks can only be pointed at this computer', () => {
  assert.equal(testOrigins(undefined), ORIGINS)
  for (const bad of ['https://example.com', 'http://example.com', 'http://127.0.0.1.example.com', 'https://127.0.0.1:1', 'nonsense']) assert.equal(testOrigins(bad), ORIGINS, bad)
  assert.equal(testOrigins('http://127.0.0.1:4000').google, 'http://127.0.0.1:4000/google')
})

test('one sentence is sent to a model that can hear, as a small WAV', async () => {
  const wav = Buffer.from(wavBase64(new Float32Array([0, 1, -1, 2])), 'base64')
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.deepEqual([44, 46, 48, 50].map((at) => wav.readInt16LE(at)), [0, 32767, -32767, 32767])
  const asked = []
  const hearing = createHearing({ hears: () => true, ask: async (question, options) => (asked.push({ question, options }), { value: question.accept('{"text":" افتحي  يوتيوب ","called":true}') }) })
  assert.deepEqual(await hearing.hear(new Float32Array(1600), { guess: 'افتحي يوتوب' }), { text: 'افتحي يوتيوب', called: true })
  assert.equal(asked[0].options.kind, 'hear')
  assert.ok(asked[0].options.budgetMs <= 10_000, 'nobody waits long to be understood')
  assert.match(asked[0].question.text, /افتحي يوتوب/)
})

test('noise is not written down as words, and a soft voice is raised', () => {
  assert.equal(cleanTranscript('نعم. نعم. نعم. نعم. نعم.'), '')
  assert.equal(cleanTranscript('ااااااااا'), '')
  assert.equal(cleanTranscript(' ... '), '')
  assert.equal(cleanTranscript('<|ar|> يا نطة  افتحي'), 'يا نطة افتحي')
  assert.ok(Math.abs(level(new Float32Array([0.1, -0.05]))[0] - 0.5) < 0.01)
  const loud = new Float32Array([0.9])
  assert.equal(level(loud), loud)
})

class FakeWorker extends EventEmitter {
  static all = []
  sent = []
  constructor() {
    super()
    FakeWorker.all.push(this)
  }
  postMessage(message) {
    this.sent.push(message)
  }
}
test('what is said while the ears wake up is kept, and a crash is followed by new ears', () => {
  FakeWorker.all = []
  const states = []
  const heard = []
  const waiting = []
  const host = createEarsHost({ files: { vad: 'x' }, Worker: FakeWorker, onState: (state) => states.push(state), onHeard: ({ text }) => heard.push(text), timers: { set: (run, ms) => waiting.push({ run, ms }), clear: () => {} } })
  host.start()
  host.push(new Float32Array(1600))
  const [first] = FakeWorker.all
  assert.deepEqual(first.sent, [])
  first.emit('message', { type: 'ready' })
  assert.equal(first.sent[0].samples.length, 1600)
  first.emit('message', { type: 'heard', text: 'يا نطة' })
  assert.deepEqual(heard, ['يا نطة'])
  first.emit('error', Error('crash'))
  first.emit('exit', 1)
  assert.equal(waiting.length, 1, 'one restart, not two')
  waiting[0].run()
  assert.equal(FakeWorker.all.length, 2)
  FakeWorker.all[1].emit('message', { type: 'ready' })
  assert.equal(host.state, 'ready')
  host.stop()
  assert.deepEqual(FakeWorker.all[1].sent.at(-1), { type: 'close' })
  assert.deepEqual(states, ['starting', 'ready', 'starting', 'ready', 'off'])
  // The old worker has nothing more to say.
  FakeWorker.all[0].emit('message', { type: 'heard', text: 'late' })
  assert.deepEqual(heard, ['يا نطة'])
})

test('without the recognizer files she says so instead of pretending to listen', () => {
  assert.equal(findEars({ root: '/nowhere', resources: '/nowhere', env: {}, exists: () => false }), null)
  assert.match(findEars({ root: '/app', resources: '/res', env: {}, exists: (path) => path.replaceAll('\\', '/').startsWith('/res/ears/') }).vad.replaceAll('\\', '/'), /^\/res\/ears\/silero_vad\.onnx$/)
  const host = createEarsHost({ files: null, Worker: FakeWorker })
  assert.equal(host.state, 'missing')
  host.start()
  host.push(new Float32Array(10))
  assert.equal(host.state, 'missing')
})

test('the report for a helper says what went wrong, never a key and never the words of the person', async () => {
  const { createReport } = await import('../desktop/natta-report.mjs')
  const report = createReport({ now: () => new Date('2026-12-28T11:01:02Z'), secrets: () => ['secret-key-of-some-new-shape'] })
  report.add('engine', '找到多个同名应用「كروم بتاعي」，请先明确')
  report.add('model', 'openrouter/auto key 401: Incorrect API key sk-or-v1-0123456789abcdef or secret-key-of-some-new-shape')
  report.add('ears', 'stopped: exit 1')
  report.add('ears', 'stopped: exit 1')
  const text = report.text(['Natta 2.0.1'])
  assert.match(text, /^Natta 2\.0\.1\n\n11:01:02 engine: 找到多个同名应用「…」/)
  assert.match(text, /exit 1 \(2x\)$/)
  assert.doesNotMatch(text, /كروم|0123456789|some-new-shape/)
  for (let i = 0; i < 200; i++) report.add('engine', 'line ' + i)
  assert.ok(report.text().split('\n').length < 70)
})
