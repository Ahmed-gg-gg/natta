// Starts a page that a model just wrote, in a window nobody sees and without any way to the network, plays
// with it for a moment and says what went wrong in it. A person should not be the first to find out.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const LOAD_MS = 6000
const KEYS = ['Enter', 'Space', 'Right', 'Down', 'Left', 'Up', 'Space']
const HARMLESS = /favicon|ERR_BLOCKED_BY_CLIENT|ERR_FAILED|AudioContext was not allowed|Autoplay|deprecat|Permissions policy/i

export function createPageTest({ electron }) {
  const { BrowserWindow } = electron
  /**
   * @param {{pictures?: string[]|null}} options `pictures` gets how it looks at the start and after somebody played with it
   * @returns {Promise<string[]>} the errors of the page, none when it works
   */
  return async function tryPage(html, { signal, pictures = null } = {}) {
    const folder = mkdtempSync(join(tmpdir(), 'natta-page-'))
    const file = join(folder, 'page.html')
    writeFileSync(file, html)
    const win = new BrowserWindow({
      show: false, width: 1100, height: 720, skipTaskbar: true, title: 'Natta page test',
      webPreferences: { partition: 'natta-page-test-' + Date.now(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', disableDialogs: true },
    })
    const errors = []
    const { webContents } = win
    webContents.session.webRequest.onBeforeRequest((details, answer) => answer({ cancel: !/^(?:file|data|blob|devtools):/.test(details.url) }))
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    webContents.setAudioMuted(true)
    webContents.on('will-prevent-unload', (event) => event.preventDefault())
    webContents.on('console-message', (event) => {
      const { level, message, lineNumber } = event
      if (level === 'error' && !HARMLESS.test(message)) errors.push(`line ${lineNumber}: ${String(message).slice(0, 300)}`)
    })
    webContents.on('render-process-gone', () => errors.push('The page crashed.'))
    webContents.on('unresponsive', () => errors.push('The page does not respond any more: there is an endless loop in it.'))
    const pause = (ms) => new Promise((next) => setTimeout(next, ms))
    const alive = () => !win.isDestroyed() && !webContents.isCrashed()
    try {
      const loaded = await Promise.race([win.loadFile(file).then(() => true, () => true), pause(LOAD_MS).then(() => false)])
      if (!loaded) return ['The page never finishes loading: there is an endless loop in it.']
      await pause(700)
      signal?.throwIfAborted()
      const photo = async () => {
        const image = await webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }).catch(() => null)
        if (image && !image.isEmpty()) pictures.push('data:image/jpeg;base64,' + image.resize({ width: 900 }).toJPEG(80).toString('base64'))
      }
      if (pictures && alive()) await photo()
      // The buttons somebody would press first, and the keys of a game.
      const buttons = await Promise.race([webContents.executeJavaScript(`[...document.querySelectorAll('button')].filter((it) => it.offsetWidth && !it.disabled).slice(0, 3).map((it) => { const { x, y, width, height } = it.getBoundingClientRect(); return [x + width / 2, y + height / 2] })`), pause(1500).then(() => null)]).catch(() => null)
      if (buttons === null && alive()) return [...errors, 'The page does not respond any more: there is an endless loop in it.']
      for (const [x, y] of buttons ?? []) {
        if (!alive()) break
        for (const type of ['mouseDown', 'mouseUp']) webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
        await pause(120)
      }
      for (const keyCode of KEYS) {
        if (!alive()) break
        for (const type of ['keyDown', 'keyUp']) webContents.sendInputEvent({ type, keyCode })
        await pause(90)
      }
      await pause(900)
      signal?.throwIfAborted()
      if (pictures && alive()) await photo()
      const body = alive() ? await Promise.race([webContents.executeJavaScript('document.body?.innerText.trim().length + document.querySelectorAll("canvas,svg,img,input,button").length'), pause(1500).then(() => -1)]).catch(() => -1) : -1
      if (body === -1 && alive()) errors.push('The page does not respond any more: there is an endless loop in it.')
      if (body === 0) errors.push('The page is empty: nothing can be seen in it.')
      return [...new Set(errors)].slice(0, 8)
    } finally {
      if (!win.isDestroyed()) win.destroy()
      rmSync(folder, { recursive: true, force: true })
    }
  }
}
