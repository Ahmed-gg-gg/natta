// The two windows people see. The island floats at the top centre from the first second and is
// never tied to keys, setup or a running task. The app opens only when somebody asks for it.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// The window of the island never changes size, so nothing flickers. Only the black shape inside
// it moves, and the mouse passes through everything around that shape.
export const ISLAND = Object.freeze({ width: 480, height: 420, top: 0 })
export const APP = Object.freeze({ width: 1040, height: 712, margin: 26 })
const LOOK_MS = 90

const contains = (box, point, extra = 0) =>
  Boolean(box) && point.x >= box.x - extra && point.y >= box.y - extra && point.x < box.x + box.width + extra && point.y < box.y + box.height + extra

export function islandPlace(display) {
  const { workArea } = display
  return { x: Math.round(workArea.x + (workArea.width - ISLAND.width) / 2), y: workArea.y + ISLAND.top, width: ISLAND.width, height: ISLAND.height }
}

/** Below the island and inside the screen. On a small or strongly enlarged screen the whole window shrinks. */
export function appPlace({ workArea }) {
  const room = 54
  const high = APP.height - 2 * APP.margin
  // The clear margin around the glass stays on the screen too, or some systems push the window up.
  const zoom = Math.min(1, workArea.width / APP.width, (workArea.height - room) / (APP.height - APP.margin))
  return {
    zoom, width: Math.round(APP.width * zoom), height: Math.round(APP.height * zoom),
    x: Math.round(workArea.x + (workArea.width - APP.width * zoom) / 2), y: Math.round(workArea.y + Math.max(room, (workArea.height - high * zoom) / 2) - APP.margin * zoom),
  }
}

function harden(win, url) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  // Zooming would make the shape and the place where clicks land disagree.
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(1))
  return url
}

export function createIslandWindow({ electron, root, platform = process.platform, isFullscreen = () => false, wantsHiding = () => true, onHover = () => {}, onBlur = () => {}, timers = { set: setInterval, clear: clearInterval }, env = process.env }) {
  const { BrowserWindow, screen } = electron
  // Wayland does not say where the mouse is. Cut the window to the visible shape there.
  const cut = platform === 'linux' && (env.XDG_SESSION_TYPE === 'wayland' || Boolean(env.WAYLAND_DISPLAY))
  const file = join(root, 'ui/natta/island.html')
  const url = pathToFileURL(file).href + '?lang=ar'
  const win = new BrowserWindow({
    ...islandPlace(screen.getPrimaryDisplay()),
    title: 'Natta', icon: join(root, 'assets/icon.png'),
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, show: false, acceptFirstMouse: true, alwaysOnTop: true, focusable: true,
    ...(platform === 'win32' && { type: 'toolbar', thickFrame: false, roundedCorners: false }),
    webPreferences: { preload: join(root, 'desktop/natta-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  })
  harden(win, url)
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true })

  // Where the visible shape is inside the window, as told by the page.
  let shape = { x: ISLAND.width / 2 - 90, y: 8, width: 180, height: 38 }
  let hover = null
  let open = false
  let called = false
  let away = false
  let tick = 0
  let closed = false

  const inScreen = () => {
    const { x, y } = win.getBounds()
    return { x: x + shape.x, y: y + shape.y, width: shape.width, height: shape.height }
  }
  function letThrough(through) {
    // With room for its light.
    if (cut) win.setShape([{ x: Math.max(0, Math.round(shape.x - 18)), y: 0, width: Math.round(Math.min(ISLAND.width, shape.width + 36)), height: Math.round(Math.min(ISLAND.height, shape.y + shape.height + 26)) }])
    else win.setIgnoreMouseEvents(through)
  }
  function look() {
    if (closed || win.isDestroyed()) return
    if (++tick % 16 === 0) stay()
    if (away) return
    const over = contains(inScreen(), screen.getCursorScreenPoint(), 2)
    if (over === hover) return
    hover = over
    letThrough(!over)
    onHover(over)
  }
  // Win+D, another topmost program or a game can push the island down. Bring it back quietly.
  function stay() {
    const hide = wantsHiding() && !open && !called && isFullscreen()
    if (hide !== away) {
      away = hide
      if (hide) win.hide()
      else show()
      return
    }
    if (away) return
    if (!win.isVisible() || win.isMinimized()) show()
    else if (!win.isAlwaysOnTop()) win.setAlwaysOnTop(true, 'screen-saver')
  }
  function show() {
    if (win.isMinimized()) win.restore()
    win.showInactive()
    win.setAlwaysOnTop(true, 'screen-saver')
    win.moveTop?.()
  }
  const place = () => win.setBounds(islandPlace(screen.getPrimaryDisplay()))
  const timer = timers.set(look, LOOK_MS)
  const moved = () => {
    if (!win.isDestroyed()) place()
  }
  for (const event of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(event, moved)
  win.on('blur', () => onBlur())
  win.on('closed', () => {
    closed = true
    timers.clear(timer)
    for (const event of ['display-metrics-changed', 'display-added', 'display-removed']) screen.removeListener(event, moved)
  })
  letThrough(true)

  // What the task engine calls "the panel" is only the visible shape. It covers nothing else in
  // the pictures it takes, and moving it out of the way moves the window by the same distance.
  const move = (x, y) => {
    const now = inScreen()
    const { x: left, y: top } = win.getBounds()
    win.setBounds({ x: Math.round(left + x - now.x), y: Math.round(top + y - now.y), width: ISLAND.width, height: ISLAND.height })
  }
  const panel = {
    getBounds: () => {
      const { x, y, width, height } = inScreen()
      return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
    },
    setBounds: ({ x, y }) => move(x, y),
    setPosition: (x, y) => move(x, y),
    isDestroyed: () => win.isDestroyed(),
    isVisible: () => win.isVisible(),
    isMinimized: () => false,
    isFocused: () => win.isFocused(),
    blur: () => win.blur(),
    getNativeWindowHandle: () => win.getNativeWindowHandle(),
    getMediaSourceId: () => win.getMediaSourceId(),
    get webContents() {
      return win.webContents
    },
    hide() {},
    show() {},
    showInactive() {},
  }

  return {
    win,
    panel,
    url,
    load: () => win.loadFile(file, { query: { lang: 'ar' } }),
    show() {
      away = false
      show()
    },
    place,
    /** The page reports its shape whenever it settles. */
    setShape(next) {
      shape = { x: next.x, y: next.y, width: next.width, height: next.height }
      if (cut) letThrough(false)
    },
    /** An open card or a question keeps the island in front, even above a film. */
    setOpen(value) {
      open = value
      if (value) stay()
    },
    setCalled(value) {
      called = value
      if (value) stay()
    },
    bounds: inScreen,
    isAway: () => away,
    focus() {
      win.show()
      win.focus()
    },
  }
}

/** A tiny, unreadable copy of the desktop behind the window. Scaled up it looks like frosted glass. */
export async function frostedDesktop({ desktopCapturer, screen }) {
  try {
    const display = screen.getPrimaryDisplay()
    const { width, height } = display.size
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 320, height: Math.round((320 * height) / width) }, fetchWindowIcons: false })
    const source = sources.find((item) => item.display_id === String(display.id)) ?? sources[0]
    if (!source || source.thumbnail.isEmpty()) return null
    const small = source.thumbnail.resize({ width: 48, quality: 'best' })
    return { image: small.toDataURL(), ...display.bounds }
  } catch {
    return null
  }
}

export function createAppWindow({ electron, root, platform = process.platform, onOpen = () => {}, onClose = () => {}, isQuitting = () => false }) {
  const { BrowserWindow, screen } = electron
  const file = join(root, 'ui/natta/app.html')
  const url = pathToFileURL(file).href + '?lang=ar'
  let win = null
  let ready = null
  let glass = null
  let zoom = 1

  function create() {
    win = new BrowserWindow({
      width: APP.width, height: APP.height, title: 'نطّة', icon: join(root, 'assets/icon.png'),
      frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, maximizable: false, fullscreenable: false, show: false, center: true,
      ...(platform === 'win32' && { thickFrame: false, roundedCorners: false }),
      webPreferences: { preload: join(root, 'desktop/natta-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    })
    harden(win, url)
    win.on('close', (event) => {
      if (isQuitting()) return
      // Closing the app never closes Natta. The island keeps listening.
      event.preventDefault()
      hide()
    })
    win.on('closed', () => {
      win = null
      ready = null
    })
    win.on('move', moved)
    ready = new Promise((done) => (win.nattaReady = done))
    void win.loadFile(file, { query: { lang: 'ar' } })
  }
  const moved = () => {
    if (win && !win.isDestroyed()) win.webContents.send('natta:event', 'moved', { ...win.getBounds(), zoom })
  }
  function place() {
    const { zoom: next, ...bounds } = appPlace(screen.getPrimaryDisplay())
    zoom = next
    win.setBounds(bounds)
  }
  // Another resolution or another size of text, while the window is open.
  screen.on('display-metrics-changed', () => {
    if (!win || win.isDestroyed()) return
    place()
    moved()
  })
  function hide() {
    if (!win || win.isDestroyed()) return
    win.hide()
    onClose()
  }

  return {
    url,
    get win() {
      return win
    },
    isOpen: () => Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()),
    glass: () => glass,
    bounds: () => (win && !win.isDestroyed() ? { ...win.getBounds(), zoom } : null),
    pageReady: () => win?.nattaReady?.(),
    async open(page = 'home') {
      if (!win) create()
      const visible = win.isVisible() && !win.isMinimized()
      if (!visible) {
        if (!win.isMinimized()) place()
        // Taken before the window appears, so it shows what is behind it.
        glass = await frostedDesktop(electron)
      }
      await Promise.race([ready, new Promise((late) => setTimeout(late, 4000))])
      if (!win || win.isDestroyed()) return
      win.webContents.send('natta:event', 'open', { page, glass, bounds: { ...win.getBounds(), zoom } })
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      onOpen()
    },
    hide,
    minimize: () => win?.minimize(),
    send(op, value) {
      if (win && !win.isDestroyed()) win.webContents.send('natta:event', op, value)
    },
  }
}
