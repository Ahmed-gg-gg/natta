// Looking after the computer: how it is, what makes it slow, old temporary files, updates of the programs, dark
// and light, Bluetooth and Wi-Fi, the picture on the desktop. Nothing here deletes a file of the person.
import { execFile as execFileCallback } from 'node:child_process'
import { createRequire } from 'node:module'
import { readdir, rm, stat, statfs } from 'node:fs/promises'
import { cpus, freemem, homedir, tmpdir, totalmem, uptime } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const DAY = 24 * 3_600_000
const size = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} جيجا` : `${Math.max(1, Math.round(bytes / 1e6))} ميجا`)
const RADIOS = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$task = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait($operation, $type) { $it = $task.MakeGenericMethod($type).Invoke($null, @($operation)); $it.Wait(-1) | Out-Null; $it.Result }
[Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioState, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null
Wait ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
$all = Wait ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$mine = $all | Where-Object { $_.Kind -eq $env:NATTA_KIND }
if (-not $mine) { 'none'; exit }
$mine | ForEach-Object { Wait ($_.SetStateAsync($env:NATTA_STATE)) ([Windows.Devices.Radios.RadioAccessStatus]) }`

export function createCare({ platform = process.platform, env = process.env, execFile = promisify(execFileCallback), battery = () => null, load = () => createRequire(import.meta.url)('koffi'), temporary = null } = {}) {
  const windows = platform === 'win32'
  const shell = join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const ask = (script, { signal, timeout = 25_000, more = {} } = {}) => execFile(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env: { ...env, ...more }, windowsHide: true, timeout, signal, maxBuffer: 4e6 }).then(({ stdout }) => String(stdout).trim())
  let user = null
  const api = () => {
    if (user) return user
    const lib = load().load('user32.dll')
    return (user = {
      picture: lib.func('int SystemParametersInfoW(uint32_t, uint32_t, str16, uint32_t)'),
      tell: lib.func('intptr_t SendMessageTimeoutW(uintptr_t, uint32_t, uintptr_t, str16, uint32_t, uint32_t, void *)'),
    })
  }

  /** The programs that take the most memory, several windows of one program together. */
  async function heavy(signal) {
    const lines = windows
      ? JSON.parse(await ask("Get-Process | Where-Object { $_.WorkingSet64 -gt 60MB } | Group-Object ProcessName | ForEach-Object { [pscustomobject]@{ n = $_.Name; m = ($_.Group | Measure-Object WorkingSet64 -Sum).Sum } } | Sort-Object m -Descending | Select-Object -First 8 | ConvertTo-Json -Compress", { signal }) || '[]')
      : (await execFile('ps', ['-eo', 'comm=,rss='], { signal, timeout: 8000 })).stdout.trim().split('\n').map((line) => ({ n: line.trim().split(/\s+/)[0], m: Number(line.trim().split(/\s+/).at(-1)) * 1024 }))
    const all = new Map()
    for (const { n, m } of [lines].flat()) all.set(n, (all.get(n) ?? 0) + m)
    return [...all].map(([name, bytes]) => ({ name, bytes })).filter(({ name }) => !/^(?:Memory Compression|System|Idle|svchost|Registry|dwm|csrss|lsass|MsMpEng|explorer|Natta|electron)$/i.test(name)).sort((a, b) => b.bytes - a.bytes).slice(0, 5)
  }
  /** Old temporary files. What a program still holds on to, or made in the last two days, stays. */
  async function leftovers({ remove = false, signal } = {}) {
    const folders = [temporary ?? (windows && env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Temp') : tmpdir())]
    let bytes = 0
    let count = 0
    const weigh = async (path) => {
      const it = await stat(path).catch(() => null)
      if (!it) return { bytes: 0, newest: Infinity }
      if (!it.isDirectory()) return { bytes: it.size, newest: it.mtimeMs }
      let sum = { bytes: 0, newest: it.mtimeMs }
      for (const entry of (await readdir(path, { withFileTypes: true }).catch(() => [])).slice(0, 4000)) {
        signal?.throwIfAborted()
        if (entry.isSymbolicLink()) return { bytes: 0, newest: Infinity }
        const one = await weigh(join(path, entry.name))
        sum = { bytes: sum.bytes + one.bytes, newest: Math.max(sum.newest, one.newest) }
      }
      return sum
    }
    for (const folder of folders) for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      signal?.throwIfAborted()
      if (entry.isSymbolicLink() || /^natta|^scoped_dir|^playwright/i.test(entry.name)) continue
      const path = join(folder, entry.name)
      const { bytes: own, newest } = await weigh(path)
      if (!own || Date.now() - newest < 2 * DAY) continue
      if (remove && !(await rm(path, { recursive: true, force: true }).then(() => true, () => false))) continue
      bytes += own
      count++
    }
    return { bytes, count }
  }

  return {
    async status({ signal } = {}) {
      const disk = await statfs(windows ? (env.SystemDrive || 'C:') + '\\' : homedir()).catch(() => null)
      const free = disk && disk.bavail * disk.bsize
      const used = 1 - freemem() / totalmem()
      const power = battery()
      const hours = Math.floor(uptime() / 3600)
      const points = [
        ...(power ? [`البطارية ${power.percent}%${power.charging ? ' وبتشحن' : ''}`] : []),
        ...(disk ? [`فاضي على الهارد ${size(free)} من ${size(disk.blocks * disk.bsize)}`] : []),
        `الرام مستخدم منها ${Math.round(used * 100)}% من ${size(totalmem())}`,
        `شغال من ${hours < 1 ? 'أقل من ساعة' : hours < 48 ? `${hours} ساعة` : `${Math.round(hours / 24)} يوم من غير ريستارت`}`,
        `المعالج ${cpus()[0]?.model.replace(/\s+/g, ' ').trim() ?? ''}`.trim(),
      ]
      signal?.throwIfAborted()
      const worry = [...(disk && free < 10e9 ? ['الهارد قرب يتملي'] : []), ...(used > 0.88 ? ['الرام قربت تخلص'] : []), ...(hours > 24 * 7 ? ['محتاج ريستارت'] : []), ...(power && power.percent < 20 && !power.charging ? ['البطارية محتاجة شاحن'] : [])]
      return { ok: true, text: worry.length ? `خد بالك: ${worry.join('، و')}.` : 'الجهاز كويس.', points }
    },
    async slow({ signal } = {}) {
      const list = await heavy(signal)
      const used = 1 - freemem() / totalmem()
      const text = !list.length ? 'مش لاقية حاجة تقيلة شغالة.' : used > 0.8 ? `الرام مليانة ${Math.round(used * 100)}%. أكتر برنامج واخد منها ${list[0].name}.` : `الرام كويسة (${Math.round(used * 100)}%). أتقل برنامج شغال ${list[0].name}.`
      return { ok: true, text, points: [...list.map(({ name, bytes }) => `${name}: ${size(bytes)}`), ...(list.length ? [`لو مش محتاجه، قول: اقفلي ${list[0].name}`] : []), ...(uptime() > 5 * 86_400 ? ['الجهاز بقاله كذا يوم من غير ريستارت، وده بيفرق.'] : [])] }
    },
    leftovers,
    size,
    /** Newer versions of the programs that Windows can update by itself. */
    async updates({ signal } = {}) {
      if (!windows) return null
      const { stdout } = await execFile('winget.exe', ['upgrade', '--accept-source-agreements', '--disable-interactivity'], { windowsHide: true, timeout: 90_000, signal, maxBuffer: 4e6 }).catch((error) => ({ stdout: error.stdout ?? '' }))
      const lines = String(stdout).split(/\r?\n/)
      const line = lines.findIndex((it) => /^-{5,}\s*$/.test(it))
      return line < 0 ? [] : lines.slice(line + 1).map((it) => /^(.+?)\s{2,}\S+\s+\S*\d\S*\s+\S*\d\S*(?:\s+\S+)?\s*$/.exec(it)?.[1].trim()).filter(Boolean).slice(0, 60)
    },
    upgrade: ({ signal } = {}) => execFile('winget.exe', ['upgrade', '--all', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'], { windowsHide: true, timeout: 45 * 60_000, signal, maxBuffer: 16e6 }).then(() => true, (error) => (signal?.throwIfAborted(), /successfully|بنجاح/i.test(error.stdout ?? ''))),
    async dark(on, { signal } = {}) {
      if (!windows) return false
      for (const name of ['AppsUseLightTheme', 'SystemUsesLightTheme']) await execFile('reg.exe', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', name, '/t', 'REG_DWORD', '/d', on ? '0' : '1', '/f'], { windowsHide: true, timeout: 8000, signal })
      api().tell(0xffff, 0x001a, 0, 'ImmersiveColorSet', 2, 300, Buffer.alloc(8))
      return true
    },
    /** @returns {Promise<boolean|null>} null when this computer has none */
    async radio(kind, on, { signal } = {}) {
      if (!windows) return null
      const said = await ask(RADIOS, { signal, more: { NATTA_KIND: kind, NATTA_STATE: on ? 'On' : 'Off' } }).catch(() => (signal?.throwIfAborted(), ''))
      return /none/.test(said) ? null : /Allowed/.test(said)
    },
    /** @returns {Promise<string>} the picture that was there before, "" when nobody can tell */
    async wallpaper(path) {
      if (!windows) return null
      const before = await execFile('reg.exe', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper'], { windowsHide: true, timeout: 5000 }).then(({ stdout }) => /REG_SZ\s+(.+?)\s*$/m.exec(String(stdout))?.[1] ?? '', () => '')
      return api().picture(0x0014, 0, path, 3) ? before : null
    },
  }
}
