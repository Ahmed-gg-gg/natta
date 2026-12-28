// The small icon next to the clock: a way back in, a way out, and starting with the computer.
import { join } from 'node:path'
import { syncLoginItem } from './tray.mjs'

export function createNattaTray({ electron, app, root, platform = process.platform, settings, hooks }) {
  const { Menu, Tray, nativeImage } = electron
  let tray = null
  let quitting = false
  let loginError = ''
  const locked = new Set()

  function template() {
    const { mic } = settings.get()
    return [
      { label: mic ? 'المايك مفتوح · اقفله' : 'المايك مقفول · افتحه', click: () => hooks.setMic(!mic) },
      { label: 'وقّفي اللي بتعمليه', click: () => hooks.stop() },
      { type: 'separator' },
      { label: 'افتح نطّة', click: () => hooks.open('home') },
      { label: 'المفاتيح', click: () => hooks.open('keys') },
      { label: 'الإعدادات', click: () => hooks.open('settings') },
      { type: 'separator' },
      { label: 'اقفل نطّة خالص', click: () => quit() },
    ]
  }
  function refresh() {
    if (!tray || tray.isDestroyed()) return
    tray.setContextMenu(Menu.buildFromTemplate(template()))
    tray.setToolTip('نطّة')
  }
  function show() {
    try {
      const icon = nativeImage.createFromPath(join(root, 'assets/icon.png')).resize({ width: platform === 'darwin' ? 18 : 32, height: platform === 'darwin' ? 18 : 32, quality: 'best' })
      tray = new Tray(icon)
      // A click shows the menu. The app itself opens only when it is asked for.
      tray.on('click', () => tray.popUpContextMenu())
      refresh()
    } catch {
      // Some Linux desktops have no tray. The island and launching Natta again still work.
      tray = null
    }
  }
  function quit() {
    if (quitting) return
    quitting = true
    hooks.quit()
  }
  function startWithComputer(on) {
    const result = syncLoginItem(app, platform, on, true)
    loginError = result.error ?? ''
    if (result.applied) settings.set({ atLogin: on })
    return result
  }

  /** Another version or a cleaner may have removed the entry. One that the person switched off in Windows stays off. */
  function keepStarting() {
    try {
      // Versions before 2.0 used a name that belongs to every unnamed Electron program.
      const old = 'electron.app.Electron'
      const mine = (item) => item.name === old && String(item.path).toLowerCase().includes(process.execPath.toLowerCase())
      if (platform === 'win32' && app.getLoginItemSettings().launchItems?.some(mine)) app.setLoginItemSettings({ openAtLogin: false, name: old })
      if (settings.get().atLogin && !app.getLoginItemSettings(platform === 'win32' ? { args: ['--at-login'] } : {}).openAtLogin) startWithComputer(true)
    } catch {}
  }

  return {
    show,
    refresh,
    startWithComputer,
    keepStarting,
    // What the task engine asks about: may it look at the screen right now?
    captureBlocked: () => quitting || locked.size > 0,
    isHidden: () => false,
    isQuitting: () => quitting,
    markQuitting: () => {
      quitting = true
    },
    lock: (reason) => locked.add(reason),
    unlock: (reason) => locked.delete(reason),
    isLocked: () => locked.size > 0,
    status: () => ({ trayEnabled: true, openAtLogin: settings.get().atLogin, openAtLoginSupported: typeof app.setLoginItemSettings === 'function', showAtLogin: true, ...(loginError && { loginSyncError: loginError }) }),
    setPreferences(patch = {}) {
      if (typeof patch.openAtLogin === 'boolean') startWithComputer(patch.openAtLogin)
      hooks.changed()
      return this.status()
    },
    refreshMenu: refresh,
    hideToTray: () => false,
    reveal: () => true,
    quit,
    destroy() {
      quitting = true
      if (tray && !tray.isDestroyed()) tray.destroy()
      tray = null
    },
  }
}
