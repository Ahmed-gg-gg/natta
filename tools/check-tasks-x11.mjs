// Runs a list of Arabic tasks, conditions, computer commands and a restart on a private X11 display.
// The model is a local stand-in. Power, sound and the browser are replaced by scripts that only write a log,
// so nothing here can switch the machine off.
// DISPLAY=:78 SKYDIVE_PRIVATE_XVFB=:78 node tools/check-tasks-x11.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, chromium } from 'playwright-core'
import { openPractice } from './launch-practice.mjs'


if (!/^:\d+$/.test(process.env.DISPLAY) || process.env.DISPLAY !== process.env.SKYDIVE_PRIVATE_XVFB)
  throw Error('Only run on a private Xvfb instance. Set SKYDIVE_PRIVATE_XVFB to its DISPLAY.')
const browserPath = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find((path) => path && existsSync(path))
const xdo = (...args) => execFileSync('xdotool', args.map(String)).toString().trim()
const root = await mkdtemp(join(tmpdir(), 'natta-tasks-'))
const [profile, bin, home, log] = ['profile', 'bin', 'home', 'calls.log'].map((name) => join(root, name))
for (const path of [profile, bin, home]) mkdirSync(path)
for (const name of ['systemctl', 'loginctl', 'pactl', 'wpctl', 'amixer', 'xdg-open', 'gio', 'playerctl', 'shutdown', 'reboot', 'poweroff']) {
  writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n`)
  chmodSync(join(bin, name), 0o755)
}
const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])
const shots = process.env.SKYDIVE_SCREENSHOTS
const wm = spawn('openbox', { stdio: 'ignore' })
const compositor = spawn('xcompmgr', { stdio: 'ignore' }).on('error', () => {})
const screen = xdo('getdisplaygeometry').split(' ').map(Number)
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), PATH: bin + ':' + process.env.PATH, SKYDIVE_SPEECH_WARMUP: '0', SKYDIVE_SHELL: 'island' }

const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>دفتر</title><style>body{margin:0;background:#eef3fb;font:17px "Noto Sans Arabic",Arial}
body{direction:ltr}main{direction:rtl;width:620px;margin:150px 0 0 60px;background:#fff;border-radius:20px;padding:30px}label{display:block;margin:12px 0 6px}input{width:100%;padding:13px;font:inherit;border:2px solid #ccd6ee;border-radius:12px;box-sizing:border-box}</style>
<main><h2>ملاحظات</h2><label>الاسم</label><input id="name"><label>المدينة</label><input id="city"></main></html>`

const seen = []
let answer = () => [{ name: 'done', text: 'تم', outcome: 'success' }]
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!req.url.endsWith('/chat/completions')) return res.writeHead(404).end()
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const parts = body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]))
  const raw = parts.map((p) => p.text).find((text) => text?.includes('"currentRequest"'))
  const request = raw ? JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) : {}
  seen.push(request)
  const text = JSON.stringify({ actions: answer(request) })
  if (!body.stream)
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }] }))
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] }) + '\n\n')
  res.end('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n')
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
Object.assign(env, { CHAT_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, CHAT_MODEL: 'stand-in-vision' })

let app, browser, page
const launch = async () => {
  app = await _electron.launch({
    executablePath: process.env.SKYDIVE_TEST_EXECUTABLE || createRequire(import.meta.url)('electron'),
    args: ['--no-sandbox', '--disable-gpu', '--user-data-dir=' + profile, ...(process.env.SKYDIVE_TEST_EXECUTABLE ? [] : ['.'])], env,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (error) => errors.push(error.message))
}
const errors = []
try {
  browser = await chromium.launch({
    executablePath: browserPath, headless: false,
    args: ['--no-sandbox', '--app=data:text/html,<title>x</title>', '--window-position=0,0', `--window-size=${screen[0]},${screen[1]}`, '--force-device-scale-factor=1'],
  })
  const form = browser.contexts()[0]?.pages()[0] ?? (await (await browser.newContext({ viewport: null })).newPage())
  await form.setContent(html)
  await launch()
  await openPractice(page)
  await page.locator('#computer').click()
  await page.locator('#tabModels').click()
  await page.locator('#mode').selectOption('chat')
  await page.locator('#tabGeneral').click()
  if (await page.locator('#consent').isVisible()) await page.locator('#consent').check()
  await page.locator('#apply').click()
  await page.waitForFunction(() => document.body.dataset.shellMode === 'capsule', null, { timeout: 8000 })
  await page.waitForTimeout(600)
  const place = await page.evaluate(() => ({ x: screenX, y: screenY, width: innerWidth }))
  assert.equal(place.y, 0)
  assert.ok(Math.abs(place.x + place.width / 2 - screen[0] / 2) <= 1, 'the island is centred')
  console.log('PASS  Starting control leaves only the island, at the top centre')

  const press = async (selector) => {
    const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).getContentBounds())
    const box = await page.locator(selector).boundingBox()
    // "--sync" never returns when the pointer is already there.
    xdo('mousemove', Math.round(bounds.x + box.x + box.width / 2), Math.round(bounds.y + box.y + box.height / 2))
    await page.waitForTimeout(80)
    xdo('click', 1)
    await page.waitForTimeout(120)
  }
  const at = async (selector) => {
    const box = await form.locator(selector).boundingBox()
    const chrome = await form.evaluate(() => ({ x: screenX, y: screenY + (outerHeight - innerHeight) }))
    return { x: Math.round(((chrome.x + box.x + box.width / 2) * 1000) / screen[0]), y: Math.round(((chrome.y + box.y + box.height / 2) * 1000) / screen[1]) }
  }
  const type = async (text) => {
    if (!(await page.locator('.islandField').isVisible())) {
      await press('.islandMain')
      await page.waitForTimeout(450)
    }
    await page.locator('.islandField').fill(text)
    await page.locator('.islandField').press('Enter')
  }
  const allow = '.islandActions .islandAction.solid:visible'
  const deny = '.islandActions .islandAction:not(.solid):visible'
  const say = async (text) => {
    xdo('mousemove', 120, screen[1] - 60)
    await page.waitForTimeout(60)
    xdo('click', 1)
    await page.waitForTimeout(200)
    await type(text)
  }
  const shot = (name) => shots && execFileSync('import', ['-window', 'root', join(shots, name + '.png')])
  const rows = () => page.locator('#taskQueue .taskRow').evaluateAll((list) => list.map((row) => row.dataset.status))
  const phase = () => page.locator('#feedback').getAttribute('data-phase')
  // Approve what the smart policy asks about until every task has settled.
  const settle = async (want, limit = 14) => {
    for (const start = Date.now(); Date.now() - start < limit * 1000;) {
      const now = await rows()
      if (JSON.stringify(now) === JSON.stringify(want)) return
      if ((await phase()) === 'review') {
        await page.waitForTimeout(300)
        await press(allow)
        if ((await phase()) === 'review') shot('still-review')
      }
      await page.waitForTimeout(100)
    }
    shot('stuck')
    throw Error(`Expected ${want}, got ${await rows()} / ${await phase()} / ${await page.locator('#feedback').textContent()} / ${calls().join(' | ')}`)
  }
  const name = await at('#name')
  const city = await at('#city')
  const fill = (field, text) => ({ completedActions = [] }) =>
    completedActions.some((a) => a.name === 'type') ? [{ name: 'done', text: 'كتبت ' + text, outcome: 'success' }]
      : completedActions.length ? [{ name: 'type', text }] : [{ name: 'click', ...field }]

  // 1. Computer commands need no model.
  await say('علّي الصوت')
  await page.waitForFunction(() => document.querySelector('#feedback').dataset.phase === 'done', null, { timeout: 5000 })
  await say('خلي الصوت على تلاتين')
  await page.waitForFunction(() => document.querySelector('.islandTitle').textContent.includes('30%'), null, { timeout: 5000 })
  assert.deepEqual(calls(), ['pactl set-sink-volume @DEFAULT_SINK@ +10%', 'pactl set-sink-volume @DEFAULT_SINK@ 30%'])
  assert.equal(seen.length, 0)
  console.log('PASS  Sound commands ran at once with no model call')

  // 2. Three tasks in one sentence, the second only if the first one found something.
  answer = (request) => {
    if (request.currentRequest.includes('سماعة'))
      return request.completedActions?.length ? [{ name: 'done', text: 'لقيت سماعة سوني بـ 900 جنيه', outcome: 'success' }] : [{ name: 'openUrl', url: 'https://www.google.com/search?q=headset' }]
    return fill(name, 'سوني 900')(request)
  }
  await say('افتحي جوجل ودوري على سماعة بلوتوث، وبعد ما تخلصي ولو لقيتي الحاجة دي اكتبي اسمها وسعرها في خانة الاسم، وبعد كده اكتمي الصوت')
  await page.waitForSelector('#taskQueue .taskRow[data-status=running]', { state: 'attached' })
  await page.waitForTimeout(250)
  shot('tasks')
  await settle(['done', 'done', 'done'])
  shot('tasks-done')
  assert.equal(await form.locator('#name').inputValue(), 'سوني 900')
  assert.deepEqual(calls().slice(2), ['xdg-open https://www.google.com/search?q=headset', 'pactl set-sink-mute @DEFAULT_SINK@ 1'])
  assert.equal(seen[0].currentRequest, 'افتحي جوجل ودوري على سماعة بلوتوث')
  assert.equal(seen[0].taskList.reportOutcome, true)
  const second = seen.find((request) => request.currentRequest.startsWith('اكتبي'))
  assert.equal(second.taskList.tasks[0].result, 'لقيت سماعة سوني بـ 900 جنيه')
  console.log('PASS  Three tasks ran in order, and the second one knew what the first one found')

  // 3. Not found: skip the "if found" task and run the "if not" task.
  answer = (request) => (request.currentRequest.includes('نادرة') ? [{ name: 'done', text: 'ملقتهاش', outcome: 'not_found' }] : fill(city, 'مفيش')(request))
  await say('دوري على سماعة نادرة ولو لقيتيها اكتبي موجودة في خانة الاسم ولو ملقتيش اكتبي مفيش في خانة المدينة')
  await settle(['missing', 'skipped', 'done'])
  assert.equal(await form.locator('#name').inputValue(), 'سوني 900')
  assert.equal(await form.locator('#city').inputValue(), 'مفيش')
  console.log('PASS  "لو لقيتيها" was skipped and "لو ملقتيش" ran')

  // 4. Adding a task while another one runs does not disturb it.
  let hold = true
  answer = () => (hold ? [{ name: 'wait', ms: 700 }] : [{ name: 'done', text: 'خلصت', outcome: 'success' }])
  await say('راقبي الصفحة لحد ما تخلص')
  await page.waitForFunction(() => document.querySelector('#feedback').dataset.phase === 'running')
  await type('لما تخلصي افتحي يوتيوب')
  await page.waitForFunction(() => document.querySelectorAll('#taskQueue .taskRow').length === 2)
  assert.deepEqual(await rows(), ['running', 'waiting'])
  hold = false
  await settle(['done', 'done'])
  assert.equal(calls().at(-1), 'xdg-open https://www.youtube.com/')
  console.log('PASS  "لما تخلصي ..." waited for the running task')

  // 5. Shutting down counts down first, and refusing it leaves the computer on.
  await say('اقفلي الجهاز')
  await page.waitForFunction(() => document.querySelector('#feedback').dataset.phase === 'review')
  await page.waitForTimeout(300)
  shot('shutdown')
  assert.match(await page.locator('.islandText').textContent(), /قفل الجهاز/)
  assert.match(await page.locator('.islandTitle').textContent(), /هنفّذ بعد \d+/)
  await press(deny)
  await page.waitForTimeout(400)
  assert.equal(calls().some((line) => /poweroff/.test(line)), false)
  console.log('PASS  Shutdown showed a countdown and Cancel stopped it')

  // 6. A model that asks for a shutdown never gets the countdown.
  answer = () => [{ name: 'system', op: 'shutdown' }]
  await say('شوفي الجهاز ده محتاج إيه')
  await page.waitForFunction(() => document.querySelector('#feedback').dataset.phase === 'review')
  await page.waitForTimeout(1200)
  assert.equal(/\d/.test(await page.locator('.islandTitle').textContent()), false)
  await press(deny)
  console.log('PASS  A shutdown the model asked for waits for approval')

  // 7. Restart in the middle of a list: the rest is saved, and Natta opens once afterwards.
  await say('اعملي ريستارت وبعدين اكتبي رجعت في خانة المدينة')
  await page.waitForFunction(() => document.querySelector('#feedback').dataset.phase === 'review')
  await page.waitForTimeout(300)
  await press(allow)
  for (let i = 0; i < 30 && !calls().includes('systemctl reboot'); i++) await page.waitForTimeout(100)
  assert.equal(calls().at(-1), 'systemctl reboot')
  const saved = JSON.parse(readFileSync(join(profile, 'continue-after-restart.json'), 'utf8'))
  assert.deepEqual(saved.tasks.map((task) => task.goal), ['اكتبي رجعت في خانة المدينة'])
  // An installed Natta already opens with the computer. From source it opens just this once.
  const entry = process.env.SKYDIVE_TEST_EXECUTABLE ? 'natta.desktop' : 'natta-continue.desktop'
  assert.ok(existsSync(join(home, '.config/autostart', entry)))
  console.log('PASS  Restart ran, and the remaining task was saved for afterwards')
  await app.close()

  // 8. Open again as if the computer had just started.
  answer = fill(city, 'رجعت')
  saved.savedAt = Date.now() - Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * 1000 - 5000
  if (Date.now() - saved.savedAt < 29 * 60_000) {
    writeFileSync(join(profile, 'continue-after-restart.json'), JSON.stringify(saved))
    await form.locator('#city').fill('')
    await launch()
    await page.waitForSelector('#taskQueue .taskRow', { state: 'attached', timeout: 12000 })
    await settle(['done'])
    assert.equal(await form.locator('#city').inputValue(), 'رجعت')
    assert.equal(existsSync(join(profile, 'continue-after-restart.json')), false)
    console.log('PASS  After the restart Natta opened the desktop and finished the list')
  } else console.log('SKIP  This machine has been up too long to imitate a restart')
  assert.deepEqual(errors, [])
} finally {
  await app?.close().catch(() => {})
  await browser?.close().catch(() => {})
  server.close()
  wm.kill()
  compositor.kill()
  await rm(root, { recursive: true, force: true })
}
