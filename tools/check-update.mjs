// Updates an already published Natta the way people do it: settings, "دوّر على جديد", "حدّث دلوقتي".
// The release page is a stand-in on this computer that offers a new installer. An update that fails
// once in a while leaves somebody without Natta, so it is repeated.
// Windows only, on a machine that may be changed:
//   node tools/check-update.mjs <published installer.exe> <new installer.exe> [times]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { _electron } from 'playwright-core'
import { windowsApi } from '../desktop/window-control.mjs'
import { sha256 } from './stage-app.mjs'

if (process.platform !== 'win32') throw Error('Windows only')
const [published, installer, times = '1'] = process.argv.slice(2)
const executable = join(process.env.LOCALAPPDATA, 'Programs/Natta/Natta.exe')
const version = /^Natta-(\d+\.\d+\.\d+)-windows-x64\.exe$/.exec(basename(installer))?.[1]
assert.ok(version, 'The installer needs its published name')
const installed = () => {
  try {
    return JSON.parse(readFileSync(join(dirname(executable), 'resources/app/package.json'), 'utf8')).version
  } catch {
    return ''
  }
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(what, check, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(500)) if (await check()) return
  throw Error('Waited in vain: ' + what)
}
const running = () => execFileSync('tasklist.exe', ['/FI', 'IMAGENAME eq Natta.exe', '/NH']).toString().includes('Natta.exe')
const shell = (command) => {
  try {
    return execFileSync('powershell.exe', ['-NoProfile', '-Command', command]).toString().trim()
  } catch (error) {
    return String(error.stdout ?? '') + error.message
  }
}
let base = ''
const digest = await sha256(installer)
let sent = 0
const server = createServer((request, response) => {
  if (request.url.endsWith('/latest/download/latest.json')) {
    const name = basename(installer)
    return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      version, tag: 'v' + version, releaseUrl: `${base}/tag/v${version}`,
      assets: { 'win32-x64-installer': { name, url: `${base}/download/v${version}/${name}`, sha256: digest, size: statSync(installer).size } },
    }))
  }
  if (!request.url.endsWith('/' + basename(installer))) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': statSync(installer).size })
  createReadStream(installer).on('data', (chunk) => (sent += chunk.length)).pipe(response)
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
base = `http://127.0.0.1:${server.address().port}/releases`

async function round(number) {
  execFileSync(published, ['/S'])
  const before = installed()
  assert.ok(before && before !== version, `Expected an older version than ${version}, found "${before}"`)
  const profile = await mkdtemp(join(tmpdir(), 'natta-update-'))
  sent = 0
  const at = Date.now()
  try {
    const app = await _electron.launch({ executablePath: executable, args: ['--user-data-dir=' + profile], env: { ...process.env, SKYDIVE_UPDATE_URL: base }, timeout: 60_000 })
    const gone = new Promise((done) => app.process().once('exit', done))
    let page
    await until('the app opened', () => (page = app.windows().find((item) => item.url().includes('app.html'))), 30_000)
    await page.waitForSelector('body[data-ready=yes]')
    await page.locator('.tab').nth(3).click()
    await page.getByText('دوّر على جديد').click()
    await until('the new version is downloaded and offered', async () => /حدّث دلوقتي/.test(await page.locator('.update').innerText().catch(() => '')) && !(await page.locator('.update').isDisabled()), 180_000)
    console.log(`PASS  ${number}: Natta ${before} found ${version} and downloaded ${(sent / 1e6).toFixed(0)} MB`)
    await page.evaluate(() => void setTimeout(() => document.querySelector('.update').click()))
    const clicked = Date.now()
    await Promise.race([gone, pause(60_000).then(() => { throw Error('The old version never ended') })])
    await until(`version ${version} is installed`, () => installed() === version, 90_000)
    await until('the new version started by itself', running, 60_000)
    const seconds = ((Date.now() - clicked) / 1000).toFixed(0)
    await pause(4000)
    assert.equal(running(), true)
    const open = windowsApi().list().filter((item) => item.process === 'Natta' && item.title)
    assert.deepEqual(open.map(({ title }) => title), [], 'after an update only the island is there')
    console.log(`PASS  ${number}: One click on "حدّث دلوقتي" replaced ${before} with ${version} in ${seconds} s, and it started by itself with only the island`)
    return true
  } catch (error) {
    console.error('FAIL ', number, error)
    console.error(`Installed now: "${installed()}"`)
    console.error(shell(`Get-ChildItem '${dirname(executable)}' | Select-Object Name,Length,LastWriteTime | Format-Table -AutoSize | Out-String -Width 160; Get-ChildItem -Recurse '${profile}\\updates' | Select-Object FullName,Length | Format-Table -AutoSize | Out-String -Width 200; Get-Process | Where-Object { $_.Name -match 'natta|uninst|taskkill|powershell' } | Select-Object Name,Id,StartTime | Format-Table | Out-String`))
    // With the logs of tools/ordinary-windows.ps1: what the helper said, and which programs started and ended how.
    console.error(shell(`Get-ChildItem -Recurse "$env:TEMP\\transcripts" -Filter *.txt -ErrorAction SilentlyContinue | Where-Object LastWriteTime -gt (Get-Date).AddMilliseconds(${at - Date.now()}) | Sort-Object LastWriteTime | ForEach-Object { Get-Content $_.FullName -Raw } | Select-String -Pattern 'apply-win' | ForEach-Object { $_.Line.Substring(0, [Math]::Min(6000, $_.Line.Length)) }`))
    console.error(shell(`Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4688, 4689; StartTime = (Get-Date).AddMilliseconds(${at - Date.now()}) } -ErrorAction SilentlyContinue | Sort-Object TimeCreated | Where-Object { $_.Message -match 'Natta|Uninstall|powershell|taskkill|Au_|ns[a-z0-9]+\.tmp' } | ForEach-Object { $text = $_.Message; $name = [regex]::Match($text, '(?:New Process Name|Process Name):\\s+(.+)').Groups[1].Value.Trim(); $exit = [regex]::Match($text, 'Exit Status:\\s+(\\S+)').Groups[1].Value; '{0:HH:mm:ss.fff} {1} {2} {3}' -f $_.TimeCreated, $(if ($_.Id -eq 4688) { 'start' } else { 'end  ' }), $name, $exit } | Select-Object -Last 120 | Out-String -Width 220`))
    const again = shell(`$p = Start-Process '${installer}' -ArgumentList '/S' -Wait -PassThru; "The installer by itself: exit code $($p.ExitCode)"`)
    console.error(again, `Installed now: "${installed()}"`)
    return false
  } finally {
    try {
      execFileSync('taskkill.exe', ['/F', '/IM', 'Natta.exe'], { stdio: 'ignore' })
    } catch {}
    await pause(1000)
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }).catch(() => {})
  }
}

let good = 0
for (let number = 1; number <= Number(times); number++) good += await round(number)
server.close()
server.closeAllConnections()
const failed = good < Number(times)
console.log(`${good} of ${times} updates worked`)
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${good} of ${times} updates to ${version} worked\n`, { flag: 'a' })
process.exit(failed ? 1 : 0)
