// Updates an installed, already published Natta the way people do it: settings, "دوّر على جديد",
// "حدّث دلوقتي". The release page is a stand-in on this computer that offers a new installer.
// Windows only, on a machine that may be changed:
//   node tools/check-update.mjs <installed Natta.exe> <new installer.exe>
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { _electron } from 'playwright-core'
import { windowsApi } from '../desktop/window-control.mjs'
import { sha256 } from './stage-app.mjs'

if (process.platform !== 'win32') throw Error('Windows only')
const [executable, installer] = process.argv.slice(2)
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

const before = installed()
assert.ok(before && before !== version, `Expected an older version than ${version}, found "${before}"`)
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

const profile = await mkdtemp(join(tmpdir(), 'natta-update-'))
let failed = null
try {
  const app = await _electron.launch({ executablePath: executable, args: ['--user-data-dir=' + profile], env: { ...process.env, SKYDIVE_UPDATE_URL: base }, timeout: 60_000 })
  const gone = new Promise((done) => app.process().once('exit', done))
  let page
  await until('the app opened', () => (page = app.windows().find((item) => item.url().includes('app.html'))), 30_000)
  await page.waitForSelector('body[data-ready=yes]')
  await page.locator('.tab').nth(3).click()
  await page.getByText('دوّر على جديد').click()
  await until('the new version is downloaded and offered', async () => /حدّث دلوقتي/.test(await page.locator('.update').innerText().catch(() => '')) && !(await page.locator('.update').isDisabled()), 180_000)
  console.log(`PASS  Natta ${before} found ${version} and downloaded ${(sent / 1e6).toFixed(0)} MB`)
  if (process.env.SKYDIVE_SCREENSHOTS) {
    mkdirSync(process.env.SKYDIVE_SCREENSHOTS, { recursive: true })
    await page.screenshot({ path: join(process.env.SKYDIVE_SCREENSHOTS, 'update.png'), omitBackground: true })
  }
  await page.evaluate(() => void setTimeout(() => document.querySelector('.update').click()))
  await Promise.race([gone, pause(60_000).then(() => { throw Error('The old version never ended') })])
  await until(`version ${version} is installed`, () => installed() === version, 180_000)
  await until('the new version started by itself', running, 60_000)
  await pause(5000)
  assert.equal(running(), true)
  const open = windowsApi().list().filter((item) => item.process === 'Natta' && item.title)
  assert.deepEqual(open.map(({ title }) => title), [], 'after an update only the island is there')
  console.log(`PASS  One click on "حدّث دلوقتي" replaced ${before} with ${version}, and it started by itself with only the island`)
} catch (error) {
  failed = error
  console.error('FAIL ', error)
  try {
    console.error(execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-ChildItem -Recurse '${profile}\\updates','${profile}\\*.json' -ErrorAction SilentlyContinue | Select-Object FullName,Length | Format-Table -AutoSize | Out-String -Width 200; Get-Content '${profile}\\*upgrade*.json' -ErrorAction SilentlyContinue`]).toString())
  } catch {}
} finally {
  try {
    execFileSync('taskkill.exe', ['/F', '/IM', 'Natta.exe'], { stdio: 'ignore' })
  } catch {}
  server.close()
  server.closeAllConnections()
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }).catch(() => {})
}
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, failed ? 'Update failed\n' : `Updated ${before} to ${version} by its own button\n`, { flag: 'a' })
process.exit(failed ? 1 : 0)
