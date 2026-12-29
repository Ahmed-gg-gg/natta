// Closes, shrinks and enlarges the windows of other programs. A window is asked to close exactly
// the way its own X button asks, so a program with unsaved work can still say so.
import { createRequire } from 'node:module'
import { delay } from '../src/actions.mjs'
import { arabicAppNames } from '../src/arabic.mjs'

// The desktop, the taskbar and the Start menu are windows too, but nobody means them.
const SHELL = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow', 'MultitaskingViewFrame', 'ForegroundStaging', 'Shell_InputSwitchTopLevelWindow'])
const CLOSES_MS = 1500

// The file name of a program is often not the name people know.
const FILES = {
  word: ['winword'], excel: ['excel'], powerpoint: ['powerpnt'], outlook: ['outlook', 'olk'], onenote: ['onenote'], edge: ['msedge'], chrome: ['chrome'], 'visual studio code': ['code'], 'vs code': ['code'],
  'file explorer': ['explorer'], 'task manager': ['taskmgr'], calculator: ['calculatorapp', 'calc'], settings: ['systemsettings'], notepad: ['notepad'], paint: ['mspaint'], 'vlc media player': ['vlc'],
  'roblox player': ['robloxplayerbeta'], roblox: ['robloxplayerbeta'], steam: ['steam', 'steamwebhelper'], 'epic games launcher': ['epicgameslauncher'], 'microsoft teams': ['msteams', 'teams'],
  'adobe photoshop': ['photoshop'], 'obs studio': ['obs64', 'obs32', 'obs'], photos: ['photos', 'microsoftphotos'], 'windows media player': ['wmplayer', 'microsoftmediaplayer'],
}
// Words that many programs share say nothing about which one is meant.
const COMMON = /\b(?:microsoft|google|adobe|mozilla|app|desktop|player|the|for|windows|browser)\b/g
const letters = (text) => String(text ?? '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '')

/** Does this window belong to the program people call `name`? */
export function belongsTo(name, window) {
  // On an Arabic Windows the program is "المفكرة" and its file is still notepad.exe.
  return [name, ...arabicAppNames(String(name ?? ''))].some((one) => isIts(one, window))
}
function isIts(name, { title = '', process = '' }) {
  const wanted = String(name ?? '').toLowerCase().normalize('NFC').trim()
  if (!letters(wanted)) return false
  const own = wanted.replace(COMMON, ' ').replace(/\s+/g, ' ').trim() || wanted
  const file = letters(process)
  if ([...(FILES[wanted] ?? []), ...(FILES[own] ?? [])].includes(file)) return true
  const short = letters(own)
  if (file && (file === letters(wanted) || file === short || (short.length >= 4 && file.startsWith(short)) || (file.length >= 5 && short.startsWith(file)))) return true
  // "Document1 - Word", "WhatsApp". Only the last part of a title names the program.
  const last = title.split(/ [-–—|] /).at(-1).trim().toLowerCase()
  return last === wanted || last === own
}

// A name like this can only be given once in a process, however often the functions are asked for.
let monitorProc = null
export function windowsApi() {
  const koffi = createRequire(import.meta.url)('koffi')
  const user = koffi.load('user32.dll')
  const kernel = koffi.load('kernel32.dll')
  const cloak = koffi.load('dwmapi.dll').func('int32_t DwmGetWindowAttribute(uintptr_t, uint32_t, void *, uint32_t)')
  const name = user.func('int GetClassNameW(uintptr_t, void *, int)')
  const caption = user.func('int GetWindowTextW(uintptr_t, void *, int)')
  const owner = user.func('uint32_t GetWindowThreadProcessId(uintptr_t, void *)')
  const open = kernel.func('void *OpenProcess(uint32_t, int, uint32_t)')
  const image = kernel.func('int QueryFullProcessImageNameW(void *, uint32_t, void *, void *)')
  const done = kernel.func('int CloseHandle(void *)')
  const top = user.func('uintptr_t GetTopWindow(uintptr_t)')
  const next = user.func('uintptr_t GetWindow(uintptr_t, uint32_t)')
  const child = user.func('uintptr_t FindWindowExW(uintptr_t, uintptr_t, str16, void *)')
  const root = user.func('uintptr_t GetAncestor(uintptr_t, uint32_t)')
  const look = user.func('int32_t GetWindowLongW(uintptr_t, int)')
  const visible = user.func('int IsWindowVisible(uintptr_t)')
  const exists = user.func('int IsWindow(uintptr_t)')
  const small = user.func('int IsIconic(uintptr_t)')
  const foreground = user.func('uintptr_t GetForegroundWindow()')
  const post = user.func('int PostMessageW(uintptr_t, uint32_t, uintptr_t, intptr_t)')
  const showWindow = user.func('int ShowWindowAsync(uintptr_t, int)')
  const front = user.func('int SetForegroundWindow(uintptr_t)')
  const allow = user.func('int AllowSetForegroundWindow(uint32_t)')
  const join = user.func('int AttachThreadInput(uint32_t, uint32_t, int)')
  const raise = user.func('int BringWindowToTop(uintptr_t)')
  const tap = user.func('void keybd_event(uint8_t, uint8_t, uint32_t, uintptr_t)')
  const put = user.func('int SetWindowPos(uintptr_t, uintptr_t, int, int, int, int, uint32_t)')
  const outer = user.func('int GetWindowRect(uintptr_t, void *)')
  const monitorOf = user.func('uintptr_t MonitorFromWindow(uintptr_t, uint32_t)')
  const monitorInfo = user.func('int GetMonitorInfoW(uintptr_t, void *)')
  monitorProc ??= koffi.proto('int __stdcall NattaMonitorProc(uintptr_t, uintptr_t, void *, intptr_t)')
  const monitors = user.func('EnumDisplayMonitors', 'int', ['uintptr_t', 'void *', koffi.pointer(monitorProc), 'intptr_t'])
  const four = (buffer, from = 0) => [0, 4, 8, 12].map((i) => buffer.readInt32LE(from + i))
  const workArea = (monitor) => {
    const info = Buffer.alloc(40)
    info.writeUInt32LE(40)
    return monitorInfo(monitor, info) ? four(info, 20) : null
  }
  const thread = koffi.load('kernel32.dll').func('uint32_t GetCurrentThreadId()')
  const text = (read, id, size) => {
    const buffer = Buffer.alloc(size * 2)
    return buffer.toString('utf16le', 0, read(id, buffer, size) * 2)
  }
  const pidOf = (id) => {
    const buffer = Buffer.alloc(4)
    owner(id, buffer)
    return buffer.readUInt32LE()
  }
  const cloaked = (id) => {
    const buffer = Buffer.alloc(4)
    return cloak(id, 14, buffer, 4) === 0 && buffer.readUInt32LE() !== 0
  }
  function programOf(pid) {
    const handle = open(0x1000, 0, pid) // PROCESS_QUERY_LIMITED_INFORMATION
    if (!handle) return ''
    try {
      const path = Buffer.alloc(2048)
      const length = Buffer.alloc(4)
      length.writeUInt32LE(1024)
      return image(handle, 0, path, length) ? path.toString('utf16le', 0, length.readUInt32LE() * 2).split('\\').pop().replace(/\.exe$/i, '') : ''
    } finally {
      done(handle)
    }
  }
  const describe = (id) => {
    let pid = pidOf(id)
    const kind = text(name, id, 256)
    // Programs from the store live in a frame that belongs to Windows.
    if (kind === 'ApplicationFrameWindow') {
      const inner = child(id, 0, 'Windows.UI.Core.CoreWindow', null)
      if (inner) pid = pidOf(inner)
    }
    return { id, pid, kind, title: text(caption, id, 512), process: programOf(pid), small: Boolean(small(id)) }
  }
  const ordinary = (id) => {
    if (!visible(id) || cloaked(id)) return false
    const style = look(id, -20)
    if (style & 0x40000) return true // WS_EX_APPWINDOW
    return !(style & 0x80) && !(style & 0x08000000) && !next(id, 4) // tool window, never active, owned by another
  }
  return {
    // Front to back, as Alt+Tab would list them.
    list() {
      const found = []
      const seen = new Set()
      const focused = foreground()
      const add = (id) => {
        if (id && !seen.has(id)) seen.add(id), found.push(describe(id))
      }
      // A dialog in front has an owner, but it is the window the person is looking at.
      if (focused && visible(focused)) add(root(focused, 2))
      for (let id = top(0), n = 0; id && n < 2000; id = next(id, 2), n++) if (ordinary(id)) add(id)
      return found
    },
    close: (id) => Boolean(post(id, 0x0010, 0, 0)), // WM_CLOSE
    gone: (id) => !exists(id) || !visible(id) || cloaked(id),
    minimize: (id) => showWindow(root(id, 3) || id, 6),
    maximize: (id) => showWindow(root(id, 3) || id, 3),
    restore: (id) => showWindow(id, 9),
    /** A part of the screen, as fractions of the space above the taskbar. `other`: of the next screen. */
    place(id, { x, y, w, h }, { other = false } = {}) {
      let monitor = monitorOf(id, 2)
      if (other) {
        const all = []
        monitors(0, null, (one) => (all.push(one), 1), 0)
        if (all.length < 2) return false
        monitor = all[(all.findIndex((one) => one === monitor) + 1) % all.length]
      }
      const area = workArea(monitor)
      const [whole, seen] = [Buffer.alloc(16), Buffer.alloc(16)]
      if (!area || !outer(id, whole)) return false
      // Windows draws an invisible border around most windows. It must not leave a gap.
      const [a, b] = [four(whole), cloak(id, 9, seen, 16) === 0 ? four(seen) : four(whole)]
      const edge = b.map((value, i) => (i < 2 ? value - a[i] : a[i] - value))
      const [width, height] = [area[2] - area[0], area[3] - area[1]]
      return Boolean(put(id, 0, Math.round(area[0] + x * width - edge[0]), Math.round(area[1] + y * height - edge[1]), Math.round(w * width + edge[0] + edge[2]), Math.round(h * height + edge[1] + edge[3]), 0x0014))
    },
    focus: (id) => front(id),
    /** For somebody who is away and lets her use another window: it has to come, whoever is in front now. */
    take(id) {
      const there = () => root(foreground(), 2) === id
      if (there() || (front(id) && there())) return true
      // Windows lets only the program in front give the front away. Belong to it for a moment.
      const [mine, its] = [thread(), owner(foreground(), Buffer.alloc(4))]
      const joined = its && its !== mine && join(mine, its, 1)
      try {
        raise(id)
        front(id)
      } finally {
        if (joined) join(mine, its, 0)
      }
      if (there()) return true
      // While Alt is held down everybody may.
      tap(0x12, 0, 0, 0)
      front(id)
      tap(0x12, 0, 2, 0)
      return there()
    },
    focused: () => root(foreground(), 2),
    // Whatever is opened next may take the front itself.
    allowFront: () => Boolean(allow(0xffffffff)),
  }
}

function x11Api() {
  const koffi = createRequire(import.meta.url)('koffi')
  const xcb = koffi.load('libxcb.so.1')
  const cookie = koffi.struct({ sequence: 'unsigned int' })
  const connect = xcb.func('void *xcb_connect(void *, void *)')
  const failed = xcb.func('int xcb_connection_has_error(void *)')
  const setup = xcb.func('void *xcb_get_setup(void *)')
  const screens = xcb.func('xcb_setup_roots_iterator', koffi.struct({ data: 'void *', rem: 'int', index: 'int' }), ['void *'])
  const intern = xcb.func('xcb_intern_atom', cookie, ['void *', 'uint8_t', 'uint16_t', 'const char *'])
  const interned = xcb.func('xcb_intern_atom_reply', 'void *', ['void *', cookie, 'void *'])
  const get = xcb.func('xcb_get_property', cookie, ['void *', 'uint8_t', 'uint32_t', 'uint32_t', 'uint32_t', 'uint32_t', 'uint32_t'])
  const got = xcb.func('xcb_get_property_reply', 'void *', ['void *', cookie, 'void *'])
  const value = xcb.func('void *xcb_get_property_value(void *)')
  const size = xcb.func('int xcb_get_property_value_length(void *)')
  const send = xcb.func('xcb_send_event', cookie, ['void *', 'uint8_t', 'uint32_t', 'uint32_t', 'const void *'])
  const flush = xcb.func('int xcb_flush(void *)')
  const connection = connect(null, null)
  if (!connection || failed(connection)) throw Error('No X11 display')
  const screen = screens(setup(connection)).data
  const root = koffi.decode(screen, 0, 'uint32_t')
  const atoms = new Map()
  const atom = (name) => {
    if (!atoms.has(name)) {
      const reply = interned(connection, intern(connection, 0, name.length, name), null)
      atoms.set(name, reply ? koffi.decode(reply, 8, 'uint32_t') : 0)
      if (reply) koffi.free(reply)
    }
    return atoms.get(name)
  }
  const read = (id, name) => {
    const reply = got(connection, get(connection, 0, id, atom(name), 0, 0, 1024), null)
    if (!reply) return Buffer.alloc(0)
    try {
      const bytes = size(reply)
      return bytes > 0 ? Buffer.from(koffi.decode(value(reply), 'uint8_t', bytes)) : Buffer.alloc(0)
    } finally {
      koffi.free(reply)
    }
  }
  const numbers = (bytes) => Array.from({ length: Math.floor(bytes.length / 4) }, (_, i) => bytes.readUInt32LE(i * 4))
  const states = (id) => numbers(read(id, '_NET_WM_STATE'))
  const tell = (id, type, ...data) => {
    const event = Buffer.alloc(32)
    event.writeUInt8(33, 0) // ClientMessage
    event.writeUInt8(32, 1)
    event.writeUInt32LE(id, 4)
    event.writeUInt32LE(atom(type), 8)
    data.forEach((item, i) => event.writeUInt32LE(item, 12 + i * 4))
    send(connection, 0, root, 0x180000, event) // SubstructureNotify | SubstructureRedirect
    flush(connection)
    return true
  }
  const wide = () => [atom('_NET_WM_STATE_MAXIMIZED_VERT'), atom('_NET_WM_STATE_MAXIMIZED_HORZ')]
  const listed = () => numbers(read(root, '_NET_CLIENT_LIST_STACKING'))
  return {
    list: () => listed().reverse().flatMap((id) => {
      const kinds = numbers(read(id, '_NET_WM_WINDOW_TYPE'))
      const state = states(id)
      if (kinds.some((kind) => [atom('_NET_WM_WINDOW_TYPE_DOCK'), atom('_NET_WM_WINDOW_TYPE_DESKTOP')].includes(kind)) || state.includes(atom('_NET_WM_STATE_SKIP_TASKBAR'))) return []
      const title = read(id, '_NET_WM_NAME').toString() || read(id, 'WM_NAME').toString('latin1')
      return [{ id, pid: numbers(read(id, '_NET_WM_PID'))[0] ?? 0, kind: '', title, process: read(id, 'WM_CLASS').toString('latin1').split('\0')[1] ?? '', small: state.includes(atom('_NET_WM_STATE_HIDDEN')) }]
    }),
    close: (id) => tell(id, '_NET_CLOSE_WINDOW', 0, 2),
    gone: (id) => !listed().includes(id),
    minimize: (id) => tell(id, 'WM_CHANGE_STATE', 3),
    maximize: (id) => tell(id, '_NET_WM_STATE', 1, ...wide(), 2),
    restore(id) {
      tell(id, '_NET_WM_STATE', 0, ...wide(), 2)
      return tell(id, '_NET_ACTIVE_WINDOW', 2)
    },
    place(id, { x, y, w, h }) {
      const [left = 0, top = 0, width = 0, height = 0] = numbers(read(root, '_NET_WORKAREA'))
      if (!width) return false
      tell(id, '_NET_WM_STATE', 0, ...wide(), 2)
      return tell(id, '_NET_MOVERESIZE_WINDOW', 0x2f00, Math.round(left + x * width), Math.round(top + y * height), Math.round(w * width), Math.round(h * height))
    },
    focus: (id) => tell(id, '_NET_ACTIVE_WINDOW', 2),
    focused: () => numbers(read(root, '_NET_ACTIVE_WINDOW'))[0] ?? 0,
  }
}

const BROWSER = /^(?:chrome|msedge|firefox|brave|opera|vivaldi|google-chrome|chromium|microsoft-edge)/i
const NONE = 'No window is open.'
const PARTS = {
  left: { x: 0, y: 0, w: 0.5, h: 1 }, right: { x: 0.5, y: 0, w: 0.5, h: 1 }, top: { x: 0, y: 0, w: 1, h: 0.5 }, bottom: { x: 0, y: 0.5, w: 1, h: 0.5 }, center: { x: 0.15, y: 0.1, w: 0.7, h: 0.8 }, other: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  'top-left': { x: 0, y: 0, w: 0.5, h: 0.5 }, 'top-right': { x: 0.5, y: 0, w: 0.5, h: 0.5 }, 'bottom-left': { x: 0, y: 0.5, w: 0.5, h: 0.5 }, 'bottom-right': { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
  'third-1': { x: 0, y: 0, w: 1 / 3, h: 1 }, 'third-2': { x: 1 / 3, y: 0, w: 1 / 3, h: 1 }, 'third-3': { x: 2 / 3, y: 0, w: 1 / 3, h: 1 },
}
export const PLACES = Object.freeze(['full', ...Object.keys(PARTS)])
const UNSUPPORTED = 'This computer does not support that command.'

const running = (pid) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

export function createWindowControl({ platform = process.platform, pid = process.pid, load = { win32: windowsApi, linux: x11Api }[platform], wait = delay, now = Date.now, alive = running } = {}) {
  let api = null
  let lastSmall = 0
  // Windows that were closed here a moment ago.
  let shutting = { at: 0, items: [] }
  function native() {
    if (!load) throw Error(UNSUPPORTED)
    try {
      return (api ??= load())
    } catch (error) {
      throw Error(UNSUPPORTED, { cause: error })
    }
  }
  const others = () => native().list().filter((item) => item.pid !== pid && !SHELL.has(item.kind))
  /** The window the person is looking at, never one of Natta's own. */
  function front() {
    const found = others().find((item) => !item.small)
    if (!found) throw Error(NONE)
    return found
  }
  async function shut(items, signal) {
    const asked = items.filter(({ id }) => native().close(id))
    if (!asked.length) throw Error('This program does not let Natta close it.')
    const browser = asked.some(({ process }) => BROWSER.test(process))
    for (let waited = 0; waited < CLOSES_MS + (browser ? 1500 : 0); waited += 60) {
      if (asked.every(({ id }) => native().gone(id))) {
        shutting = { at: now(), items: asked }
        return true
      }
      // A browser that is just loading a page can lose the request. Asking it again does no harm: a page
      // with unsaved words still asks the person first.
      if (waited === 1080) for (const { id, process } of asked) if (BROWSER.test(process) && !native().gone(id)) native().close(id)
      await wait(60, signal)
    }
    return false
  }
  const STILL_OPEN = 'The window is still open. It may be asking about unsaved work.'

  return {
    async close(signal) {
      return { message: (await shut([front()], signal)) ? 'The window is closed.' : STILL_OPEN }
    },
    async closeApp(name, signal) {
      const mine = others().filter((item) => belongsTo(name, item)).slice(0, 20)
      // Nothing went wrong, and "اقفلي كروم وافتحي إيدج" can go on.
      if (!mine.length) return { message: 'That program is not open.' }
      return { message: (await shut(mine, signal)) ? `Closed · ${name}` : STILL_OPEN }
    },
    /** Every ordinary window, the one in front first. */
    all() {
      try {
        return others().map(({ id, title, process, small }) => ({ id, title, process, small }))
      } catch {
        return []
      }
    },
    focus(id) {
      try {
        const api = native()
        if (api.list().find((item) => item.id === id)?.small) api.restore(id)
        return Boolean(api.take ? api.take(id) : api.focus(id))
      } catch {
        return false
      }
    },
    /**
     * "حطي كروم يمين والوورد شمال". Names of programs, "" for the window in front.
     * @returns {Promise<{missing: string[], failed: boolean}>}
     */
    async arrange(list, signal) {
      const open = others()
      const used = new Set()
      const missing = []
      const found = list.map(({ name, where }) => {
        const item = open.find((it) => !used.has(it.id) && (name ? belongsTo(name, it) : !it.small))
        if (!item) return void missing.push(name)
        used.add(item.id)
        return { item, where }
      }).filter(Boolean)
      let failed = false
      for (const { item } of found) native().restore(item.id)
      await wait(220, signal)
      for (const { item, where } of found.toReversed()) {
        if (where === 'full') native().maximize(item.id)
        else if (!native().place?.(item.id, PARTS[where] ?? PARTS.center, { other: where === 'other' })) failed = true
        if (where === 'other' && !failed) native().maximize(item.id)
        native().focus(item.id)
        await wait(60, signal)
      }
      return { missing, failed }
    },
    /** What the program in front calls itself. */
    frontNames() {
      try {
        const { title, process } = front()
        return [process, title]
      } catch {
        return []
      }
    },
    minimize() {
      const { id } = front()
      native().minimize(id)
      lastSmall = id
      return { message: 'The window is minimised.' }
    },
    maximize() {
      const list = others()
      const target = list.find((item) => !item.small) ?? list[0]
      if (!target) throw Error(NONE)
      native().maximize(target.id)
      return { message: 'The window fills the screen.' }
    },
    restore() {
      const list = others()
      const target = list.find((item) => item.small && item.id === lastSmall) ?? list.find((item) => !item.small) ?? list[0]
      if (!target) throw Error(NONE)
      native().restore(target.id)
      lastSmall = 0
      return { message: 'The window is back.' }
    },
    /** What is open now, to be passed to `bring` after something was started. Never fails. */
    look() {
      try {
        const list = native().list()
        return { titles: new Map(list.map(({ id, title }) => [id, title])), front: native().focused() }
      } catch {
        return null
      }
    },
    /**
     * "اقفلي كروم وافتحيه تاني": the window is gone at once, but the program needs a moment to end,
     * and a browser forgets what it is asked to open in that moment. Wait for it, not longer than
     * needed: some programs stay in the background for good.
     */
    async ended(names, signal) {
      if (now() - shutting.at > 6000) return
      const mine = shutting.items.filter((item) => [names].flat().some((name) => belongsTo(name, item)))
      for (let waited = 0; waited < 2400 && mine.some((item) => alive(item.pid)); waited += 100) await wait(100, signal)
    },
    allowFront() {
      try {
        return native().allowFront?.() ?? false
      } catch {
        return false
      }
    },
    /**
     * Something was just asked to open. Windows likes to leave the window of a program that a
     * background program started behind the others, so wait for it and hand it the front. People
     * who switched to another window in the meantime are left alone.
     * @param {string|string[]} names what the program is called
     * @param {{changed?: boolean, busy?: () => boolean}} options `changed`: a window that was already
     * open only counts when its title is another one now, as with a new page in a browser. `busy`:
     * nothing is brought to the front as long as this is true.
     */
    async bring(names, before, { signal, nudge = () => {}, limit = 5000, changed = false, busy = () => false } = {}) {
      if (!before || !load) return false
      const step = 120
      for (let waited = 0; waited <= limit; waited += step) {
        await wait(step, signal)
        let list
        let focused
        try {
          list = others()
          focused = native().focused()
        } catch {
          return false
        }
        const its = (item) => [names].flat().some((name) => belongsTo(name, item))
        const open = list.filter((item) => !item.small)
        const fresh = open.filter((item) => !before.titles.has(item.id))
        const old = (item) => its(item) && (!changed || before.titles.get(item.id) !== item.title)
        // Its new window, then a window of it that was already open, then any new window at all.
        const mine = fresh.find(its) ?? (waited > 900 ? open.find(old) ?? list.find(old) : null) ?? (waited > 2500 ? fresh[0] : null)
        if (!mine) continue
        if (focused === mine.id) return true
        if (busy()) continue
        if (focused !== before.front && focused && open.some((item) => item.id === focused)) return false
        nudge()
        if (mine.small) native().restore(mine.id)
        native().focus(mine.id)
        await wait(80, signal)
        if (native().focused() === mine.id) return true
      }
      return false
    },
    /** Keys go to whatever is in front. Make sure that is not Natta herself. */
    async focusFront(signal) {
      const { id } = front()
      for (let tries = 0; tries < 8; tries++) {
        if (native().focused() === id) return id
        native().focus(id)
        await wait(50, signal)
      }
      if (native().focused() !== id) throw Error('The window did not come to the front.')
      return id
    },
  }
}
