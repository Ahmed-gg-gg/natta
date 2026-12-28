// Installs nothing and approves nothing: starts desktop control with a local stand-in model on the
// current screen, checks the island and the real computer functions, and saves two pictures.
// Runs on Windows in CI. SKYDIVE_TEST_EXECUTABLE=Natta.exe SKYDIVE_SCREENSHOTS=folder node tools/check-island-desktop.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { openPractice } from './launch-practice.mjs'

const shots = process.env.SKYDIVE_SCREENSHOTS
if (shots) mkdirSync(shots, { recursive: true })
const profile = await mkdtemp(join(tmpdir(), 'natta-island-'))
const server = createServer((_req, res) => res.writeHead(200, { 'Content-Type': 'application/json' })
  .end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"actions":[{"name":"done","text":"تمام.","outcome":"success"}]}' } }] })))
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const env = { ...process.env, SKYDIVE_SHELL: 'island', SKYDIVE_SPEECH_WARMUP: '0', CHAT_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, CHAT_MODEL: 'stand-in' }
const executable = process.env.SKYDIVE_TEST_EXECUTABLE
const start = () => _electron.launch({
  executablePath: executable || createRequire(import.meta.url)('electron'),
  args: ['--user-data-dir=' + profile, ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : []), ...(executable ? [] : ['.'])], env,
})
// The whole screen, so the picture shows where the island really is.
const picture = async (app, name) => {
  if (!shots) return
  const file = join(shots, name + '.png')
  if (process.platform === 'win32') {
    const script = 'Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height;' +
      '[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);$i.Save($env:NATTA_SHOT)'
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, NATTA_SHOT: file } })
  } else execFileSync('import', ['-window', 'root', file])
}

let app = await start()
try {
  let page = await app.firstWindow()
  page.setDefaultTimeout(20_000)
  await openPractice(page)
  await page.locator('#computer').click()
  await page.locator('#tabModels').click()
  await page.locator('#mode').selectOption('chat')
  await page.locator('#tabGeneral').click()
  if (await page.locator('#consent').isVisible()) await page.locator('#consent').check()
  await page.locator('#apply').click()
  const island = async () => {
    await page.waitForFunction(() => document.body.dataset.shellMode === 'capsule' && document.querySelector('.island')?.dataset.kind === 'idle')
    await page.waitForTimeout(900)
    const { bounds, area, top } = await app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().includes('index.html'))
      return { bounds: win.getBounds(), area: screen.getPrimaryDisplay().workArea, top: win.isAlwaysOnTop() }
    })
    assert.equal(bounds.y, area.y)
    assert.ok(Math.abs(bounds.x + bounds.width / 2 - (area.x + area.width / 2)) <= 1, JSON.stringify({ bounds, area }))
    assert.ok(bounds.width <= 210 && bounds.height <= 70, JSON.stringify(bounds))
    assert.equal(top, true)
  }
  await island()
  await picture(app, 'island')
  console.log('PASS  The island sits at the top centre, above other windows')

  const say = async (text) => {
    if (!(await page.locator('.islandField').isVisible())) await page.locator('.islandMain').click()
    await page.locator('.islandField').fill(text)
    await page.locator('.islandField').press('Enter')
  }
  const reply = (pattern) => page.waitForFunction((source) => {
    const shell = document.querySelector('.island')
    return ['done', 'error'].includes(shell.dataset.kind) && new RegExp(source).test(shell.textContent)
  }, pattern.source)
  await say('الساعة كام؟')
  await reply(/الساعة/)
  if (process.platform === 'win32') {
    // Real Windows calls that change nothing important on the machine.
    await say('خلي الصوت على تلاتين')
    await reply(/30%/)
    await say('البطارية كام؟')
    await reply(/بطارية|البطارية/)
    await say('صوري الشاشة')
    await reply(/الصورة/)
  }
  await page.locator('.islandMain').click()
  await page.waitForTimeout(700)
  await picture(app, 'island-open')
  console.log('PASS  Computer commands answered in Arabic')
  await app.close()

  app = await start()
  page = await app.firstWindow()
  page.setDefaultTimeout(20_000)
  await island()
  console.log('PASS  Opening Natta again goes straight to the island')
} catch (error) {
  await picture(app, 'island-failed').catch(() => {})
  throw error
} finally {
  await app.close().catch(() => {})
  server.close()
  await rm(profile, { recursive: true, force: true }).catch(() => {})
}
