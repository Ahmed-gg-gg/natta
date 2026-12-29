// Films the screen, and hears what the computer plays, in a page nobody sees. Both only while the person
// asked for it, and never into the network from here.
import { appendFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const MOST_MS = 3 * 3_600_000

/** Cuts sound into sentences at the pauses. */
export function createCutter({ onPiece, rate = 16000, pauseMs = 420, leastMs = 450, mostMs = 7500 }) {
  let parts = []
  let length = 0
  let calm = 0
  let loud = 0
  let floor = 0.004
  const flush = () => {
    if (loud >= (leastMs / 1000) * rate) {
      const piece = new Float32Array(length)
      let at = 0
      for (const part of parts) piece.set(part, at), (at += part.length)
      onPiece(piece)
    }
    parts = []
    length = calm = loud = 0
  }
  return {
    push(samples) {
      const step = Math.round(rate * 0.032)
      for (let from = 0; from < samples.length; from += step) {
        const frame = samples.subarray(from, from + step)
        let sum = 0
        for (const value of frame) sum += value * value
        const level = Math.sqrt(sum / frame.length)
        // What is always there, music under the words for example, is not speech.
        floor = level < floor ? floor * 0.9 + level * 0.1 : floor * 0.9995 + level * 0.0005
        const speaks = level > Math.max(0.006, floor * 2.2)
        if (!speaks && !length) continue
        parts.push(frame.slice())
        length += frame.length
        if (speaks) loud += frame.length, (calm = 0)
        else calm += frame.length
        if (calm > (pauseMs / 1000) * rate || length > (mostMs / 1000) * rate) flush()
      }
    },
    flush,
  }
}

export function createCapture({ electron, root, testSound = '', platform = process.platform, everyMs = 400 }) {
  const { BrowserWindow, desktopCapturer, session, screen } = electron
  let prepared = null

  function sessionOfItsOwn() {
    if (prepared) return prepared
    prepared = session.fromPartition('natta-capture')
    prepared.setPermissionRequestHandler((_, permission, allow) => allow(['media', 'display-capture'].includes(permission)))
    prepared.setDisplayMediaRequestHandler((request, allow) => {
      desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then((sources) => {
        const mine = String(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id)
        const video = sources.find(({ display_id: id }) => id === mine) ?? sources[0]
        allow(video ? { video, ...(request.audioRequested && platform === 'win32' && { audio: 'loopback' }) } : {})
      }, () => allow({}))
    })
    prepared.webRequest.onBeforeRequest((details, answer) => answer({ cancel: !/^(?:file|blob|devtools):/.test(details.url) }))
    return prepared
  }
  async function page() {
    const win = new BrowserWindow({
      show: false, width: 200, height: 100, skipTaskbar: true, focusable: false, title: 'Natta capture',
      webPreferences: { session: sessionOfItsOwn(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    await win.loadURL(pathToFileURL(join(root, 'ui/natta/capture.html')).href)
    const run = (code) => (win.isDestroyed() ? Promise.reject(Error('gone')) : win.webContents.executeJavaScript(code, true))
    for (let i = 0; i < 40 && !(await run('Boolean(window.film)')); i++) await new Promise((next) => setTimeout(next, 50))
    return { run, close: () => win.isDestroyed() || win.destroy() }
  }

  let filming = null
  let hearing = null
  let noticing = null
  return {
    filming: () => (filming ? { since: filming.since } : null),
    /** @param {(kind: 'mp4'|'webm') => string} place where the film goes. @returns {Promise<{path: string}>} */
    async film(place) {
      if (filming) return filming
      const { run, close } = await page()
      try {
        const { type, audio } = await run(`window.film(${platform === 'win32'})`)
        const mine = (filming = { path: place(/mp4/.test(type) ? 'mp4' : 'webm'), audio, since: Date.now(), run, close, line: Promise.resolve() })
        const collect = () => (mine.line = mine.line.then(async () => {
          const piece = await run('window.pieces()')
          if (piece?.length) await appendFile(mine.path, piece)
        }).catch(() => {}))
        mine.collect = collect
        mine.timer = setInterval(() => {
          if (Date.now() - mine.since > MOST_MS) return void this.cut()
          collect()
        }, 1500)
        return mine
      } catch (error) {
        close()
        filming = null
        throw error
      }
    },
    /** @returns {Promise<{path: string, seconds: number}|null>} */
    async cut() {
      const mine = filming
      if (!mine) return null
      filming = null
      clearInterval(mine.timer)
      await mine.run('window.cut()').catch(() => {})
      await mine.collect()
      mine.close()
      const size = await stat(mine.path).then(({ size }) => size, () => 0)
      if (size < 2000) {
        await rm(mine.path, { force: true })
        return null
      }
      return { path: mine.path, seconds: Math.round((Date.now() - mine.since) / 1000) }
    },
    /** Every sentence the computer plays. @returns {Promise<boolean>} false when this computer cannot be heard */
    async hear(onPiece) {
      this.deaf()
      const { run, close } = await page()
      const works = await run(`window.hear(${testSound ? JSON.stringify(pathToFileURL(testSound).href) : ''})`).catch(() => false)
      if (!works) {
        close()
        return false
      }
      const cutter = createCutter({ onPiece })
      const mine = (hearing = { close })
      mine.timer = setInterval(() => run('window.heard()').then((samples) => hearing === mine && samples?.length && cutter.push(samples instanceof Float32Array ? samples : Float32Array.from(Object.values(samples)))).catch(() => {}), everyMs)
      mine.flush = cutter.flush
      return true
    },
    hearing: () => Boolean(hearing),
    /** Only how loud the computer is, for "لما الفيلم يخلص". Nothing of the sound itself is kept. */
    ear: {
      async open() {
        noticing?.close()
        const mine = (noticing = await page())
        const works = await mine.run(`window.hear(${testSound ? JSON.stringify(pathToFileURL(testSound).href) : ''})`).catch(() => false)
        if (!works) this.close()
        return works
      },
      level: async () => (noticing ? noticing.run('window.loudness()') : 0),
      close() {
        noticing?.close()
        noticing = null
      },
    },
    deaf() {
      const mine = hearing
      hearing = null
      if (!mine) return false
      clearInterval(mine.timer)
      mine.flush?.()
      mine.close()
      return true
    },
    close() {
      this.deaf()
      this.ear.close()
      if (filming) clearInterval(filming.timer), filming.close()
      filming = null
    },
  }
}
