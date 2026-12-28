// Runs the computer-wide commands from src/system-commands.mjs. Main process only.
// Every program is called with a fixed path and a fixed argument list; the only
// variable part is a number that systemCommand() already validated.
import { execFile as execFileCallback } from 'node:child_process'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, win32 } from 'node:path'
import { promisify } from 'node:util'
import { delay } from '../src/actions.mjs'
import { describeSystem, isPowerOp, systemCommand } from '../src/system-commands.mjs'
import { resolvePowerShellCommand } from './tts.mjs'
import { createWindowControl } from './window-control.mjs'

const VK = { mute: 0xad, volumeDown: 0xae, volumeUp: 0xaf, next: 0xb0, previous: 0xb1, playPause: 0xb3, win: 0x5b, d: 0x44, control: 0x11, w: 0x57 }
// [key, held key] for Windows, and the same for X11.
const PRESS = {
  copy: [[0x43, 0x11], 'ctrl+c'], cut: [[0x58, 0x11], 'ctrl+x'], paste: [[0x56, 0x11], 'ctrl+v'], save: [[0x53, 0x11], 'ctrl+s'], enter: [[0x0d], 'Return'], escape: [[0x1b], 'Escape'], space: [[0x20], 'space'],
  refresh: [[0x74], 'F5'], back: [[0x25, 0x12], 'alt+Left'], forward: [[0x27, 0x12], 'alt+Right'], print: [[0x50, 0x11], 'ctrl+p'], 'zoom-in': [[0xbb, 0x11], 'ctrl+equal'], 'zoom-out': [[0xbd, 0x11], 'ctrl+minus'], 'new-tab': [[0x54, 0x11], 'ctrl+t'],
}
const PRESSED = { copy: 'Copied.', cut: 'Cut.', paste: 'Pasted.', save: 'Saved.', 'new-tab': 'A new tab is open.', print: 'The print window is open.' }
const REPEAT = (code, count) => Array(count).fill(code)
const UNSUPPORTED = 'This computer does not support that command.'

const SETTINGS_URI = {
  win32: {
    home: 'ms-settings:', wifi: 'ms-settings:network-wifi', bluetooth: 'ms-settings:bluetooth', display: 'ms-settings:display', sound: 'ms-settings:sound',
    apps: 'ms-settings:appsfeatures', update: 'ms-settings:windowsupdate', power: 'ms-settings:powersleep', language: 'ms-settings:regionlanguage',
    time: 'ms-settings:dateandtime', printers: 'ms-settings:printers', storage: 'ms-settings:storagesense', background: 'ms-settings:personalization-background',
    accounts: 'ms-settings:yourinfo', mouse: 'ms-settings:mousetouchpad',
  },
  darwin: {
    home: 'x-apple.systempreferences:', wifi: 'x-apple.systempreferences:com.apple.wifi-settings-extension',
    bluetooth: 'x-apple.systempreferences:com.apple.BluetoothSettings', display: 'x-apple.systempreferences:com.apple.Displays-Settings.extension',
    sound: 'x-apple.systempreferences:com.apple.Sound-Settings.extension', update: 'x-apple.systempreferences:com.apple.Software-Update-Settings.extension',
    power: 'x-apple.systempreferences:com.apple.Battery-Settings.extension', background: 'x-apple.systempreferences:com.apple.Wallpaper-Settings.extension',
  },
}

// Sleep, lock and the screen switch have no command-line tool that behaves the same on every PC.
export function windowsPowerApi() {
  const koffi = createRequire(import.meta.url)('koffi')
  const user = koffi.load('user32.dll')
  const power = koffi.load('powrprof.dll')
  const kernel = koffi.load('kernel32.dll')
  const suspend = power.func('uint8_t SetSuspendState(uint8_t, uint8_t, uint8_t)')
  const capabilities = power.func('uint8_t GetPwrCapabilities(void *)')
  const status = kernel.func('int GetSystemPowerStatus(void *)')
  return {
    lock: user.func('int LockWorkStation()'),
    // Returns once the computer has woken up again, so never block the main thread on it.
    suspend: (hibernate) => new Promise((resolve, reject) => suspend.async(hibernate ? 1 : 0, 0, 0, (error, ok) => (error ? reject(error) : resolve(Boolean(ok))))),
    canSuspend() {
      const buffer = Buffer.alloc(256)
      if (!capabilities(buffer)) return true
      return Boolean(buffer[3] || buffer[4] || buffer[5]) // SystemS1..S3
    },
    // Computers with Modern Standby have no S3. Switching the screen off starts their sleep.
    screenOff: () => user.func('int PostMessageW(uintptr_t, uint32_t, uintptr_t, intptr_t)')(0xffff, 0x0112, 0xf170, 2),
    battery() {
      const buffer = Buffer.alloc(12)
      if (!status(buffer)) return null
      const percent = buffer[2]
      return percent > 100 ? null : { percent, charging: buffer[0] === 1 }
    },
  }
}

export function createSystemControl({
  platform = process.platform,
  env = process.env,
  execFile = promisify(execFileCallback),
  shell,
  folder = () => '',
  capture,
  mediaKeys,
  autostart,
  beforePower = async () => {},
  powerFailed = () => {},
  windowsApi = windowsPowerApi,
  windowControl = createWindowControl({ platform }),
  now = () => new Date(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  onScheduled = async () => {},
  locale = () => 'ar-EG-u-nu-latn',
}) {
  let api
  let scheduled = null
  const native = () => (api ??= windowsApi())
  const run = (command, args, signal) => execFile(command, args, { signal, timeout: 15_000, windowsHide: true })
  const system32 = (name) => win32.join(env.SystemRoot || env.SYSTEMROOT || env.windir || 'C:\\Windows', 'System32', name)
  const osascript = (script, signal) => run('/usr/bin/osascript', ['-e', script], signal)

  async function firstWorking(commands, signal) {
    for (const [command, ...args] of commands) {
      try {
        return await run(command, args, signal)
      } catch (error) {
        signal?.throwIfAborted()
        if (error?.code !== 'ENOENT' && command !== commands.at(-1)[0]) continue
      }
    }
    throw Error(UNSUPPORTED)
  }

  async function keys(codes, signal, held = []) {
    if (typeof mediaKeys !== 'function') throw Error(UNSUPPORTED)
    // Windows drops media keys that arrive in one large burst.
    for (let i = 0; i < codes.length; i += 10) {
      signal?.throwIfAborted()
      mediaKeys(codes.slice(i, i + 10), ...(held.length ? [held] : []))
      if (i + 10 < codes.length) await delay(20, signal)
    }
  }

  const windows = {
    // "/t 0" is deliberate. Any longer timeout implies /f, which closes programs without
    // letting them ask about unsaved work.
    shutdown: (signal) => run(system32('shutdown.exe'), ['/s', '/t', '0'], signal),
    restart: (signal) => run(system32('shutdown.exe'), ['/r', '/t', '0'], signal),
    logout: (signal) => run(system32('shutdown.exe'), ['/l'], signal),
    async sleep() {
      if (!native().canSuspend()) return void native().screenOff()
      if (!(await native().suspend(false))) throw Error('Windows refused to sleep. Check the power settings.')
    },
    async hibernate() {
      if (!(await native().suspend(true))) throw Error('Hibernation is turned off on this computer.')
    },
    lock() {
      if (!native().lock()) throw Error('Windows did not lock the screen.')
    },
    'volume-up': (signal) => keys(REPEAT(VK.volumeUp, 5), signal),
    'volume-down': (signal) => keys(REPEAT(VK.volumeDown, 5), signal),
    // Each press is two percent. Go to zero first, because the current level is unknown.
    'volume-set': (signal, { value }) => keys([...REPEAT(VK.volumeDown, 50), ...REPEAT(VK.volumeUp, Math.round(value / 2))], signal),
    // The mute key is a toggle. A volume key always unmutes, so the last press decides.
    mute: (signal) => keys([VK.volumeDown, VK.volumeUp, VK.mute], signal),
    unmute: (signal) => keys([VK.volumeDown, VK.volumeUp], signal),
    'play-pause': (signal) => keys([VK.playPause], signal),
    'next-track': (signal) => keys([VK.next], signal),
    'previous-track': (signal) => keys([VK.previous], signal),
    'close-tab': (signal) => keys([VK.w], signal, [VK.control]),
    press: (signal, { press }) => keys([PRESS[press][0][0]], signal, PRESS[press][0].slice(1)),
    'show-desktop'() {
      if (typeof mediaKeys !== 'function') throw Error(UNSUPPORTED)
      mediaKeys([VK.d], [VK.win])
    },
    brightness: (signal, change) => {
      const target = change.value === undefined ? `[Math]::Max(0,[Math]::Min(100,$c+(${change.by})))` : String(change.value)
      return run(resolvePowerShellCommand({ env }), ['-NoProfile', '-NonInteractive', '-Command',
        `$ErrorActionPreference='Stop';$c=(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness|Select-Object -First 1).CurrentBrightness;` +
        `$m=Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods|Select-Object -First 1;` +
        `Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{Timeout=[uint32]1;Brightness=[byte](${target})}|Out-Null`], signal)
        .catch((error) => {
          signal?.throwIfAborted()
          throw Error('This screen does not let programs change its brightness. Use the buttons on the screen.', { cause: error })
        })
    },
    trash: (signal) => run(win32.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'explorer.exe'), ['shell:RecycleBinFolder'], signal)
      // Explorer reports exit code 1 even when it opened the window.
      .catch((error) => { if (error?.code !== 1) throw error }),
    battery: () => native().battery(),
  }

  const mac = {
    shutdown: (signal) => osascript('tell application "System Events" to shut down', signal),
    restart: (signal) => osascript('tell application "System Events" to restart', signal),
    logout: (signal) => osascript('tell application "System Events" to log out', signal),
    sleep: (signal) => run('/usr/bin/pmset', ['sleepnow'], signal),
    hibernate: (signal) => run('/usr/bin/pmset', ['sleepnow'], signal),
    lock: (signal) => osascript('tell application "System Events" to keystroke "q" using {control down, command down}', signal),
    'volume-up': (signal) => osascript('set volume output volume ((output volume of (get volume settings)) + 10)', signal),
    'volume-down': (signal) => osascript('set volume output volume ((output volume of (get volume settings)) - 10)', signal),
    'volume-set': (signal, { value }) => osascript(`set volume output volume ${value}`, signal),
    mute: (signal) => osascript('set volume output muted true', signal),
    unmute: (signal) => osascript('set volume output muted false', signal),
    'show-desktop': (signal) => osascript('tell application "System Events" to key code 103', signal),
    trash: (signal) => run('/usr/bin/open', [join(env.HOME ?? '', '.Trash')], signal),
    async battery(signal) {
      const { stdout } = await run('/usr/bin/pmset', ['-g', 'batt'], signal)
      const percent = /(\d{1,3})%/.exec(stdout)?.[1]
      return percent ? { percent: Number(percent), charging: /AC Power/.test(stdout) } : null
    },
  }

  const sink = '@DEFAULT_SINK@'
  const wp = '@DEFAULT_AUDIO_SINK@'
  const linux = {
    shutdown: (signal) => run('systemctl', ['poweroff'], signal),
    restart: (signal) => run('systemctl', ['reboot'], signal),
    sleep: (signal) => run('systemctl', ['suspend'], signal),
    hibernate: (signal) => run('systemctl', ['hibernate'], signal),
    logout: (signal) => run('loginctl', ['terminate-user', env.USER || String(process.getuid?.() ?? '')], signal),
    lock: (signal) => run('loginctl', ['lock-session'], signal),
    'volume-up': (signal) => firstWorking([['pactl', 'set-sink-volume', sink, '+10%'], ['wpctl', 'set-volume', '-l', '1', wp, '10%+'], ['amixer', '-q', 'sset', 'Master', '10%+']], signal),
    'volume-down': (signal) => firstWorking([['pactl', 'set-sink-volume', sink, '-10%'], ['wpctl', 'set-volume', wp, '10%-'], ['amixer', '-q', 'sset', 'Master', '10%-']], signal),
    'volume-set': (signal, { value }) => firstWorking([['pactl', 'set-sink-volume', sink, value + '%'], ['wpctl', 'set-volume', wp, value + '%'], ['amixer', '-q', 'sset', 'Master', value + '%']], signal),
    mute: (signal) => firstWorking([['pactl', 'set-sink-mute', sink, '1'], ['wpctl', 'set-mute', wp, '1'], ['amixer', '-q', 'sset', 'Master', 'mute']], signal),
    unmute: (signal) => firstWorking([['pactl', 'set-sink-mute', sink, '0'], ['wpctl', 'set-mute', wp, '0'], ['amixer', '-q', 'sset', 'Master', 'unmute']], signal),
    'play-pause': (signal) => run('playerctl', ['play-pause'], signal),
    'next-track': (signal) => run('playerctl', ['next'], signal),
    'previous-track': (signal) => run('playerctl', ['previous'], signal),
    'show-desktop': (signal) => run('wmctrl', ['-k', 'on'], signal),
    'close-tab': (signal) => run('xdotool', ['key', '--clearmodifiers', 'ctrl+w'], signal),
    press: (signal, { press }) => run('xdotool', ['key', '--clearmodifiers', PRESS[press][1]], signal),
    brightness: (signal, { value, by }) => run('brightnessctl', ['set', value === undefined ? (by > 0 ? by + '%+' : -by + '%-') : value + '%'], signal),
    trash: (signal) => run('gio', ['open', 'trash:///'], signal),
    async battery() {
      const root = '/sys/class/power_supply'
      for (const name of (await readdir(root).catch(() => [])).filter((entry) => /^BAT/.test(entry))) {
        const percent = Number(await readFile(join(root, name, 'capacity'), 'utf8').catch(() => NaN))
        const state = await readFile(join(root, name, 'status'), 'utf8').catch(() => '')
        if (Number.isFinite(percent)) return { percent, charging: !/Discharging/i.test(state) }
      }
      return null
    },
  }
  const table = { win32: windows, darwin: mac, linux }[platform] ?? {}

  async function runNative(name, signal, command) {
    if (!table[name]) throw Error(UNSUPPORTED)
    try {
      return await table[name](signal, command)
    } catch (error) {
      signal?.throwIfAborted()
      if (error?.code === 'ENOENT') throw Error(UNSUPPORTED, { cause: error })
      throw error
    }
  }

  function cancelScheduled() {
    if (!scheduled) return false
    clearTimer(scheduled.timer)
    scheduled = null
    return true
  }

  function schedule(command) {
    cancelScheduled()
    const at = new Date(now().getTime() + command.delayMs)
    const { delayMs, ...later } = command
    const entry = { op: command.op, at, timer: null }
    entry.timer = setTimer(() => {
      if (scheduled !== entry) return
      scheduled = null
      void onScheduled(later)
    }, delayMs)
    entry.timer?.unref?.()
    scheduled = entry
    return at
  }

  const clock = (date) => new Intl.DateTimeFormat(locale(), { hour: 'numeric', minute: '2-digit' }).format(date)

  // Resolves with a finished sentence for the panel.
  async function perform(input, { signal = new AbortController().signal } = {}) {
    const command = systemCommand(input)
    signal?.throwIfAborted()
    if (isPowerOp(command.op)) {
      if (command.delayMs) {
        const at = schedule(command)
        return { message: `${describeSystem(command)} at ${clock(at)}. Keep Natta open until then.` }
      }
      cancelScheduled()
      const continues = await beforePower(command)
      try {
        signal?.throwIfAborted()
        await runNative(command.op, signal, command)
      } catch (error) {
        powerFailed()
        throw error
      }
      if (command.op === 'sleep' || command.op === 'hibernate') return { message: 'The computer went to sleep.' }
      return { message: command.op === 'restart' ? (continues ? 'Restarting. The remaining tasks continue afterwards.' : 'Restarting.') : command.op === 'logout' ? 'Signing out.' : 'Shutting down.' }
    }
    switch (command.op) {
      case 'cancel-power':
        return { message: cancelScheduled() ? 'The scheduled shutdown is cancelled.' : 'No shutdown was scheduled.' }
      case 'autostart-on':
      case 'autostart-off': {
        const on = command.op === 'autostart-on'
        await autostart(on)
        return { message: on ? 'Natta now opens by itself when the computer starts.' : 'Natta no longer opens when the computer starts.' }
      }
      case 'brightness-up':
      case 'brightness-down':
      case 'brightness-set': {
        await runNative('brightness', signal, command.op === 'brightness-set' ? { value: command.value } : { by: command.op === 'brightness-up' ? 10 : -10 })
        return { message: command.op === 'brightness-set' ? `Brightness set to ${command.value}%.` : 'Brightness changed.' }
      }
      case 'screenshot': {
        const png = await capture(signal)
        signal?.throwIfAborted()
        const directory = join(folder('pictures'), 'Natta')
        await mkdir(directory, { recursive: true })
        const stamp = now().toISOString().replace(/[:.]/g, '-').slice(0, 19)
        const file = join(directory, `screenshot-${stamp}.png`)
        await writeFile(file, png, { flag: 'wx' })
        return { message: `Screenshot saved in Pictures, in the Natta folder.`, note: 'saved ' + file, file }
      }
      case 'folder': {
        if (command.folder === 'trash') await runNative('trash', signal)
        else {
          const failed = await shell.openPath(folder(command.folder))
          if (failed) throw Error('The folder did not open.')
        }
        return { message: 'The folder is open.' }
      }
      case 'settings': {
        const uri = SETTINGS_URI[platform]?.[command.page] ?? SETTINGS_URI[platform]?.home
        if (uri) await shell.openExternal(uri)
        else await firstWorking([['gnome-control-center'], ['systemsettings'], ['xfce4-settings-manager']], signal)
        return { message: 'The settings are open.' }
      }
      case 'battery': {
        const battery = await runNative('battery', signal)
        if (!battery) return { message: 'This computer has no battery.' }
        return { message: battery.charging ? `Battery at ${battery.percent}%, plugged in.` : `Battery at ${battery.percent}%.` }
      }
      case 'clock':
        return { message: `The time is ${clock(now())}.` }
      case 'date':
        return { message: `Today is ${new Intl.DateTimeFormat(locale(), { dateStyle: 'full' }).format(now())}.` }
      case 'window-close':
        return windowControl.close(signal)
      case 'window-minimize':
        return windowControl.minimize()
      case 'window-maximize':
        return windowControl.maximize()
      case 'window-restore':
        return windowControl.restore()
      case 'app-close':
        return windowControl.closeApp(command.app, signal)
      case 'tab-close':
        await windowControl.focusFront(signal)
        await runNative('close-tab', signal)
        return { message: 'The tab is closed.' }
      case 'press':
        await windowControl.focusFront(signal)
        await runNative('press', signal, command)
        return { message: PRESSED[command.press] ?? 'Done.' }
      case 'lock':
        await runNative('lock', signal)
        return { message: 'The screen is locked.' }
      case 'volume-set':
        await runNative('volume-set', signal, command)
        return { message: `Volume set to ${command.value}%.` }
      default:
        await runNative(command.op, signal, command)
        return { message: { mute: 'Sound muted.', unmute: 'Sound is on.', 'show-desktop': 'The desktop is showing.' }[command.op] ?? 'Done.' }
    }
  }

  return { perform, windows: windowControl, cancelScheduled, scheduled: () => (scheduled ? { op: scheduled.op, at: scheduled.at.getTime() } : null), close: cancelScheduled }
}
