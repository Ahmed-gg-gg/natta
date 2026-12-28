// Linux login items, and one-time continuation after a restart.
import { execFile as execFileCallback } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, uptime } from 'node:os'
import { join, win32 } from 'node:path'
import { promisify } from 'node:util'
import { MAX_QUEUE } from '../src/task-queue.mjs'

const execQuote = (value) => '"' + String(value).replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%') + '"'

export function desktopEntry(executable, args = []) {
  if (/[\r\n]/.test(executable)) throw Error('Invalid program path')
  return ['[Desktop Entry]', 'Type=Application', 'Name=Natta', `Exec=${[executable, ...args].map(execQuote).join(' ')}`, 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''].join('\n')
}

const configHome = (env, home) => (env.XDG_CONFIG_HOME?.startsWith('/') ? env.XDG_CONFIG_HOME : join(home, '.config'))

// Electron has no login items on Linux. Give the tray the same two methods it uses elsewhere.
export function loginItemApp(app, { platform = process.platform, env = process.env, home = homedir(), executable = env.APPIMAGE || process.execPath, packaged = app.isPackaged } = {}) {
  if (platform !== 'linux' || !packaged) return app
  const file = join(configHome(env, home), 'autostart', 'natta.desktop')
  const read = () => {
    try {
      return readFileSync(file, 'utf8')
    } catch {
      return null
    }
  }
  return {
    getLocale: () => app.getLocale?.(),
    getLoginItemSettings: () => ({ openAtLogin: read()?.includes('X-GNOME-Autostart-enabled=true') === true }),
    setLoginItemSettings({ openAtLogin, args = [] }) {
      if (!openAtLogin) return rmSync(file, { force: true })
      mkdirSync(join(file, '..'), { recursive: true })
      writeFileSync(file, desktopEntry(executable, args), { mode: 0o644 })
    },
  }
}

export const CONTINUE_WINDOW_MS = 30 * 60_000
const FILE = 'continue-after-restart.json'
const WHEN = new Set(['always', 'found', 'missing'])

/** Remaining tasks survive exactly one restart that the person asked for. */
export function createContinuation({
  directory, app, platform = process.platform, env = process.env, home = homedir(), now = () => Date.now(), bootedAt = () => Date.now() - uptime() * 1000,
  executable = env.APPIMAGE || process.execPath, execFile = promisify(execFileCallback), startsWithComputer = () => false,
}) {
  const file = join(directory, FILE)
  const once = join(configHome(env, home), 'autostart', 'natta-continue.desktop')

  // Open once after the next sign-in, even if Natta does not normally start with the computer.
  async function openOnce() {
    if (startsWithComputer()) return
    if (platform === 'win32') {
      await execFile(win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce',
        '/v', 'NattaContinue', '/t', 'REG_SZ', '/d', `"${executable}"`, '/f'], { windowsHide: true, timeout: 10_000 })
    } else if (platform === 'linux') {
      mkdirSync(join(once, '..'), { recursive: true })
      writeFileSync(once, desktopEntry(executable), { mode: 0o644 })
    } else app.setLoginItemSettings({ openAtLogin: true })
  }

  return {
    async save({ tasks, settings }) {
      if (!tasks.length) return false
      await openOnce()
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      writeFileSync(file, JSON.stringify({ version: 1, savedAt: now(), tasks, settings }), { mode: 0o600 })
      return true
    },
    discard() {
      rmSync(file, { force: true })
    },
    // Reading always deletes, so a crash can never repeat the tasks.
    take() {
      let data = null
      try {
        data = JSON.parse(readFileSync(file, 'utf8'))
      } catch {}
      const pending = data !== null
      rmSync(file, { force: true })
      if (platform === 'linux') rmSync(once, { force: true })
      if (pending && platform === 'darwin' && !startsWithComputer()) app.setLoginItemSettings({ openAtLogin: false })
      if (data?.version !== 1 || !Number.isFinite(data.savedAt) || !Array.isArray(data.tasks)) return null
      const age = now() - data.savedAt
      // The computer must really have restarted since. Otherwise the restart was cancelled.
      if (age < 0 || age > CONTINUE_WINDOW_MS || bootedAt() < data.savedAt - 2000) return null
      const tasks = data.tasks
        .filter((task) => typeof task?.goal === 'string' && task.goal.trim() && task.goal.length <= 2500 && WHEN.has(task.when))
        .slice(0, MAX_QUEUE)
        .map(({ goal, when, voice }) => ({ goal, when, voice: voice === true }))
      return tasks.length ? { tasks, settings: data.settings && typeof data.settings === 'object' ? data.settings : {} } : null
    },
  }
}
