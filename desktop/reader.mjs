// Reads public web pages for Natta: quickly as plain HTML, and in a hidden, throw-away browser
// window when a page needs its scripts to show anything. It is not the browser of the person: it
// has none of their logins, keeps nothing, downloads nothing and cannot reach their own network.
import { isIP } from 'node:net'
import { extractPage, extractResults } from './page-text.mjs'

const MOST = 3 * 1024 * 1024
const WALL = /^لحظة|لحظة…|robot check|captcha|access denied|just a moment|attention required|are you (?:a )?human|verify you are|pardon our interruption|unusual traffic|service unavailable/i
// What only costs time here.
const SKIP = new Set(['image', 'imageset', 'media', 'font', 'object', 'ping', 'cspReport', 'csp_report', 'beacon'])
const TRACKERS = /(?:^|\.)(?:doubleclick\.net|googletagmanager\.com|google-analytics\.com|googlesyndication\.com|adservice\.google\.[a-z.]+|facebook\.net|hotjar\.com|criteo\.(?:com|net)|taboola\.com|outbrain\.com|amazon-adsystem\.com|clarity\.ms|newrelic\.com|nr-data\.net|segment\.(?:io|com)|onesignal\.com|moatads\.com|scorecardresearch\.com|teads\.tv|adnxs\.com|smartadserver\.com)$/

/** The addresses of a home network and of this computer are nobody's business, least of all a web page's. */
export function isPrivate(address) {
  const host = String(address).toLowerCase().replace(/^\[|\]$/g, '')
  if (/^(?:localhost|.*\.(?:localhost|local|internal|lan|home|corp|intranet))$/.test(host) || !host) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)?.[1]
  const version = isIP(mapped ?? host)
  if (version === 4) {
    const [a, b] = (mapped ?? host).split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))
  }
  if (version === 6) return host === '::' || host === '::1' || /^(?:f[cd]|fe[89ab])/.test(host)
  return !host.includes('.')
}

/** Is this page worth handing on, or is it an empty shell or a wall against robots? */
export const worthReading = (page) => Boolean(page) && !(WALL.test(page.title) && page.text.length < 2500) && (page.products.length > 0 || page.cards.length >= 3 || page.text.length >= 700)

/**
 * @param {{electron: object, testWeb?: string}} options `testWeb` is a server on this computer that
 * plays the web in automated checks.
 */
export function createReader({ electron, testWeb = '', languages = 'ar-EG,ar,en-US,en', idleMs = 90_000, windows = 3 } = {}) {
  const { BrowserWindow, session: sessions } = electron
  let ses = null
  let desk = null
  let deskReady = null
  let idle = null
  let open = 0
  const waiting = []
  const live = new Set()

  // Automated checks: the same addresses, served by one local server.
  const through = (address) => {
    if (!testWeb) return address
    const { host, pathname, search } = new URL(address)
    return `${testWeb}/${host}${pathname}${search}`
  }
  const allowed = ({ url, resourceType }) => {
    if (/^(?:data|blob|about):/.test(url)) return resourceType !== 'mainFrame' || url.startsWith('data:text/html')
    if (SKIP.has(resourceType)) return false
    try {
      const { protocol, hostname } = new URL(url)
      if (testWeb && url.startsWith(testWeb + '/')) return true
      return /^https?:$/.test(protocol) && !isPrivate(hostname) && !TRACKERS.test(hostname)
    } catch {
      return false
    }
  }

  function web() {
    if (ses) return ses
    // Without "persist:" everything stays in memory and is gone with the program.
    ses = sessions.fromPartition('natta-reader')
    ses.setUserAgent(ses.getUserAgent().replace(/\s(?!Mozilla|AppleWebKit|Chrome|Safari)[\w-]+\/[\d.]+(?=\s|$)/g, ''), languages)
    ses.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
    ses.setPermissionCheckHandler(() => false)
    ses.on('will-download', (event) => event.preventDefault())
    ses.webRequest.onBeforeRequest((details, answer) => answer({ cancel: !allowed(details) }))
    return ses
  }

  function page(options = {}) {
    web()
    const win = new BrowserWindow({
      show: false, width: 1280, height: 1800, skipTaskbar: true, focusable: false, title: 'Natta reader',
      webPreferences: { partition: 'natta-reader', sandbox: true, contextIsolation: true, nodeIntegration: false, images: false, webgl: false, spellcheck: false, disableDialogs: true, backgroundThrottling: false, autoplayPolicy: 'document-user-activation-required', ...options },
    })
    live.add(win)
    win.on('closed', () => live.delete(win))
    win.webContents.setAudioMuted(true)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-attach-webview', (event) => event.preventDefault())
    return win
  }

  // One empty page takes HTML apart. Scripts in that HTML never run.
  async function parser() {
    if (desk && !desk.isDestroyed()) return deskReady.then(() => desk)
    desk = page({ javascript: true })
    deskReady = desk.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><title>reader</title>'))
    await deskReady
    return desk
  }
  const inside = (win, code) => win.webContents.executeJavaScriptInIsolatedWorld(971, [{ code }])
  async function parse(extract, html, address) {
    const win = await parser()
    return inside(win, `(${extract})(new DOMParser().parseFromString(${JSON.stringify(html)}, 'text/html'), ${JSON.stringify(address)})`)
  }

  function rest() {
    clearTimeout(idle)
    idle = setTimeout(close, idleMs)
    idle.unref?.()
  }
  function close() {
    clearTimeout(idle)
    for (const win of live) if (!win.isDestroyed()) win.destroy()
    desk = deskReady = null
  }

  async function check(address) {
    const url = new URL(address)
    if (!/^https?:$/.test(url.protocol) || isPrivate(url.hostname)) throw Error('Not a public address')
    if (testWeb || isIP(url.hostname)) return
    // Behind a proxy it is the proxy that looks up names and decides what can be reached.
    if (!/^DIRECT/i.test(await web().resolveProxy(url.href))) return
    // A public name can point at the router of the person.
    const { endpoints } = await web().resolveHost(url.hostname)
    if (!endpoints.length || endpoints.some(({ address: ip }) => isPrivate(ip))) throw Error('Not a public address')
  }

  /** The HTML of a page, without running anything. */
  async function html(address, { signal, headers = {} } = {}) {
    await check(address)
    rest()
    const response = await web().fetch(through(address), {
      signal, redirect: 'follow', credentials: 'include',
      headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'ar-EG,ar;q=0.9,en;q=0.7', 'Upgrade-Insecure-Requests': '1', ...headers },
    })
    if (!testWeb && response.url && isPrivate(new URL(response.url).hostname)) throw Error('Not a public address')
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || (type && !/html|xml|text|json/i.test(type))) {
      response.body?.cancel().catch(() => {})
      throw Error(`${response.status} ${type}`)
    }
    const reader = response.body.getReader()
    const chunks = []
    let size = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.length
      if (size > MOST) {
        reader.cancel().catch(() => {})
        break
      }
    }
    const bytes = Buffer.concat(chunks)
    const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8'
    try {
      return new TextDecoder(charset).decode(bytes)
    } catch {
      return bytes.toString('utf8')
    }
  }

  /** What a public service says, as data. */
  async function json(address, { signal, limitMs = 9000 } = {}) {
    return JSON.parse(await html(address, { signal: AbortSignal.any([AbortSignal.timeout(limitMs), ...(signal ? [signal] : [])]), headers: { Accept: 'application/json' } }))
  }

  async function room(signal) {
    while (open >= windows) await new Promise((free, stop) => {
      const leave = () => stop(signal.reason)
      signal?.addEventListener('abort', leave, { once: true })
      waiting.push(() => {
        signal?.removeEventListener('abort', leave)
        free()
      })
    })
    signal?.throwIfAborted()
    open++
  }

  /** The page as a browser shows it, after its scripts ran. */
  async function render(address, { signal, extract = extractPage, enough = worthReading } = {}) {
    await check(address)
    await room(signal)
    rest()
    const win = page()
    let best = null
    const stop = () => !win.isDestroyed() && win.destroy()
    signal?.addEventListener('abort', stop, { once: true })
    try {
      const ready = new Promise((done) => win.webContents.once('dom-ready', done))
      const failed = win.loadURL(through(address)).then(() => 'loaded', (error) => (error.code === 'ERR_ABORTED' ? 'loaded' : Promise.reject(error)))
      await Promise.race([ready, failed])
      for (let looks = 0; looks < 16 && !win.isDestroyed(); looks++) {
        const now = await inside(win, `(${extract})(document, ${JSON.stringify(address)})`).catch(() => null)
        // Lists fill up bit by bit. Two looks with the same size mean that it is done.
        const size = (it) => (Array.isArray(it) ? it.length : (it?.cards.length ?? 0) * 200 + (it?.products.length ?? 0) * 200 + (it?.text.length ?? 0))
        const same = best && size(now) === size(best)
        if (now && size(now) >= size(best ?? [])) best = now
        if (enough(best) && same) break
        await new Promise((next) => setTimeout(next, 350))
      }
      return best
    } catch (error) {
      signal?.throwIfAborted()
      if (best) return best
      throw error
    } finally {
      signal?.removeEventListener('abort', stop)
      stop()
      open--
      waiting.shift()?.()
    }
  }

  /** What is on a page, by the quickest way that works. */
  async function read(address, { signal, scripts = true } = {}) {
    let quick = null
    try {
      quick = await parse(extractPage, await html(address, { signal }), address)
      if (worthReading(quick)) return { ...quick, url: address }
    } catch {
      signal?.throwIfAborted()
    }
    if (!scripts) return quick && { ...quick, url: address }
    const full = await render(address, { signal }).catch(() => {
      signal?.throwIfAborted()
      return null
    })
    return worthReading(full) || !quick ? full && { ...full, url: address } : { ...quick, url: address }
  }

  /** The results of a search engine. */
  async function results(address, { signal, scripts = false } = {}) {
    const found = scripts ? null : await html(address, { signal }).then((text) => parse(extractResults, text, address))
    if (found?.length || !scripts) return found ?? []
    return (await render(address, { signal, extract: extractResults, enough: (list) => list?.length >= 4 })) ?? []
  }

  return { html, json, read, render, results, close, warm: () => parser().then(rest, () => {}) }
}
