// Is a game, a film or a presentation covering the whole screen? Then the island steps aside.
import { createRequire } from 'node:module'

const CAPTION = 0x00c00000
// The desktop itself, the taskbar and the Start menu also cover the screen or sit in front.
const SHELL = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow', 'MultitaskingViewFrame', 'ForegroundStaging'])

/** Pure part: does this foreground window fill the display without a title bar? */
export function coversScreen({ rect, style, name }, display) {
  if (!rect || !display || SHELL.has(name) || (style & CAPTION) === CAPTION) return false
  const { x, y, width, height } = display
  return rect.left <= x && rect.top <= y && rect.right >= x + width && rect.bottom >= y + height
}

export function createFullscreenCheck({ platform = process.platform, screen, pid = process.pid, load = () => createRequire(import.meta.url)('koffi') } = {}) {
  if (platform !== 'win32') return () => false
  let api = null
  try {
    const koffi = load()
    const user = koffi.load('user32.dll')
    api = {
      foreground: user.func('uintptr_t GetForegroundWindow()'),
      rect: user.func('int GetWindowRect(uintptr_t, void *)'),
      style: user.func('int32_t GetWindowLongW(uintptr_t, int)'),
      name: user.func('int GetClassNameW(uintptr_t, void *, int)'),
      owner: user.func('uint32_t GetWindowThreadProcessId(uintptr_t, void *)'),
    }
  } catch {
    return () => false
  }
  return () => {
    try {
      const window = api.foreground()
      if (!window) return false
      const id = Buffer.alloc(4)
      api.owner(window, id)
      if (id.readUInt32LE() === pid) return false
      const box = Buffer.alloc(16)
      if (!api.rect(window, box)) return false
      const text = Buffer.alloc(256)
      const length = api.name(window, text, 127)
      const display = screen.getPrimaryDisplay()
      const bounds = screen.dipToScreenRect ? screen.dipToScreenRect(null, display.bounds) : display.bounds
      return coversScreen({
        rect: { left: box.readInt32LE(0), top: box.readInt32LE(4), right: box.readInt32LE(8), bottom: box.readInt32LE(12) },
        style: api.style(window, -16),
        name: text.toString('utf16le', 0, length * 2),
      }, bounds)
    } catch {
      return false
    }
  }
}
