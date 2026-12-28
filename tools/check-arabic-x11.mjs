// Drives a separate browser window with Arabic commands through the real X11 pointer and keyboard.
// The model is a local stand-in that knows where each control is, so no key or network is used.
// DISPLAY=:77 SKYDIVE_PRIVATE_XVFB=:77 node tools/check-arabic-x11.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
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
const profile = await mkdtemp(join(tmpdir(), 'natta-ar-'))
const shots = process.env.SKYDIVE_SCREENSHOTS
const wm = spawn('openbox', { stdio: 'ignore' })
// The annotation overlay is transparent, which needs a compositor.
const compositor = spawn('xcompmgr', { stdio: 'ignore' }).on('error', () => {})
const screen = xdo('getdisplaygeometry').split(' ').map(Number)

const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>دفتر العملاء</title><style>*{box-sizing:border-box}body{margin:0;background:#eef3fb;font:17px "Noto Sans Arabic",Arial;color:#223}
main{width:620px;margin:52px auto;background:#fff;border-radius:20px;padding:30px;box-shadow:0 12px 44px #33447722}label{display:block;margin:12px 0 6px;color:#667}
input{width:100%;padding:13px;font:inherit;border:2px solid #ccd6ee;border-radius:12px}button{margin:20px 0 0 12px;border:0;border-radius:11px;padding:12px 28px;font:inherit;background:#205de8;color:#fff}#del{background:#c43a31}#out{margin-top:16px;color:#187a4c;min-height:26px}</style>
<main><h2>عميل جديد</h2><label>الاسم</label><input id="name"><label>المدينة</label><input id="city"><button id="save">حفظ</button><button id="del">حذف العميل</button><div id="out"></div></main>
<script>window.log=[];save.onclick=()=>{log.push('save');out.textContent='اتحفظ: '+document.getElementById('name').value};del.onclick=()=>{log.push('delete');out.textContent='اتحذف'}</script></html>`

const seen = []
let answer = () => [{ name: 'done', text: 'تم' }]
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!req.url.endsWith('/chat/completions')) return res.writeHead(404).end()
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const parts = body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]))
  const raw = parts.map((p) => p.text).find((text) => text?.includes('"currentRequest"'))
  const request = raw ? JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) : {}
  seen.push({ request: request.currentRequest, image: parts.some((p) => p.type === 'image_url'), done: request.completedActions?.length ?? 0 })
  const text = JSON.stringify({ actions: answer(request) })
  if (!body.stream)
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }] }))
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] }) + '\n\n')
  res.end('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n')
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))

let app, browser
try {
  browser = await chromium.launch({
    executablePath: browserPath, headless: false,
    args: ['--no-sandbox', '--app=data:text/html,<title>x</title>', '--window-position=0,0', `--window-size=${screen[0]},${screen[1]}`, '--force-device-scale-factor=1'],
  })
  const form = browser.contexts()[0]?.pages()[0] ?? (await (await browser.newContext({ viewport: null })).newPage())
  await form.setContent(html)

  app = await _electron.launch({
    executablePath: process.env.SKYDIVE_TEST_EXECUTABLE || createRequire(import.meta.url)('electron'),
    args: ['--no-sandbox', '--disable-gpu', '--user-data-dir=' + profile, ...(process.env.SKYDIVE_TEST_EXECUTABLE ? [] : ['.'])],
    env: { ...process.env, CHAT_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, CHAT_MODEL: 'stand-in-vision', SKYDIVE_SPEECH_WARMUP: '0', SKYDIVE_SHELL: 'panel' },
  })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openPractice(page)
  assert.equal(await page.evaluate(() => document.documentElement.dir + document.documentElement.lang), 'rtlar-EG')
  const take = async (name) => {
    if (shots) execFileSync('import', ['-window', 'root', join(shots, name + '.png')])
  }

  await page.locator('#computer').click()
  await page.locator('#tabModels').click()
  await page.locator('#mode').selectOption('chat')
  await page.locator('#tabGeneral').click()
  if (await page.locator('#consent').isVisible()) await page.locator('#consent').check()
  await take('settings')
  await page.locator('#apply').click()
  await page.waitForSelector('body.desktop', { timeout: 8000 })
  await page.waitForTimeout(500)

  // Click like a person would: focus moves because of the click, not because a script forced it.
  const press = async (selector) => {
    const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).getContentBounds())
    const box = await page.locator(selector).boundingBox()
    xdo('mousemove', '--sync', Math.round(bounds.x + box.x + box.width / 2), Math.round(bounds.y + box.y + box.height / 2))
    await page.waitForTimeout(60)
    xdo('click', 1)
    await page.waitForTimeout(120)
  }
  const at = async (selector) => {
    const box = await form.locator(selector).boundingBox()
    const chrome = await form.evaluate(() => ({ x: screenX, y: screenY + (outerHeight - innerHeight) }))
    return { x: Math.round(((chrome.x + box.x + box.width / 2) * 1000) / screen[0]), y: Math.round(((chrome.y + box.y + box.height / 2) * 1000) / screen[1]) }
  }
  const phase = () => page.locator('#feedback').getAttribute('data-phase')
  const until = async (...phases) => {
    await page.waitForFunction((wanted) => wanted.includes(document.querySelector('#feedback').dataset.phase), [...phases, 'error'], { timeout: 9000 })
      .catch(async () => { throw Error(`Expected ${phases}, stayed ${await phase()}: ${await page.locator('#status').textContent()} / ${await page.locator('#status').getAttribute('title')} / log ${JSON.stringify(await form.evaluate(() => [window.log, document.activeElement.id, document.getElementById('name').value]))}`) })
    const now = await phase()
    assert.ok(phases.includes(now), now + ': ' + (await page.locator('#status').textContent()))
    return now
  }
  const say = async (text) => {
    xdo('mousemove', '--sync', 120, screen[1] - 60)
    xdo('click', 1)
    await page.waitForTimeout(200)
    await press('#prompt')
    await page.locator('#prompt').fill(text)
    await page.locator('#prompt').press('Enter')
  }
  const approveAll = async () => {
    for (let i = 0; i < 8; i++) {
      if ((await until('review', 'done')) === 'done') return i
      await page.waitForTimeout(350)
      await press('#allow')
      await page.waitForFunction(() => document.querySelector('#feedback').dataset.phase !== 'review', null, { timeout: 5000 })
    }
    throw Error('Too many approvals')
  }

  // 1. The model receives the exact Arabic request and Arabic text lands in another app.
  const name = await at('#name')
  answer = ({ completedActions = [] }) =>
    completedActions.some((a) => a.name === 'type') ? [{ name: 'done', text: 'كتبت الاسم.' }]
      : completedActions.length ? [{ name: 'type', text: 'أحمد محمود' }] : [{ name: 'click', ...name }]
  await say('اكتب أحمد محمود في خانة الاسم')
  await until('review')
  await page.waitForTimeout(400)
  await take('review')
  await approveAll()
  assert.equal(await form.locator('#name').inputValue(), 'أحمد محمود')
  assert.equal(seen[0].request, 'اكتب أحمد محمود في خانة الاسم')
  assert.equal(seen[0].image, true)
  console.log('PASS  Arabic request reached the model and Arabic text was typed into another app')

  // 2. A plain save works and the app reports it in Arabic.
  const save = await at('#save')
  answer = ({ completedActions = [] }) => (completedActions.length ? [{ name: 'done', text: 'اتحفظ العميل.' }] : [{ name: 'click', ...save }])
  await say('دوس على حفظ')
  await approveAll()
  assert.deepEqual(await form.evaluate(() => window.log), ['save'])
  assert.equal(/\p{Script=Han}/u.test(await page.locator('#feedback').textContent()), false)
  await take('done')
  console.log('PASS  Save was clicked and the reply is Arabic')

  // 3. A delete is stopped by the Arabic safety rules, and refusing it leaves the data alone.
  const del = await at('#del')
  answer = () => [{ name: 'click', ...del, note: 'حذف العميل' }]
  await say('امسح العميل ده')
  await until('review')
  await page.waitForTimeout(400)
  const card = await page.locator('#feedback').textContent()
  assert.match(card, /إرسال أو حذف أو دفع/)
  await take('delete-review')
  await press('#deny')
  await page.waitForTimeout(500)
  assert.deepEqual(await form.evaluate(() => window.log), ['save'])
  console.log('PASS  Delete asked in Arabic with the danger reason, and refusing kept the record')

  // 4. An instant command never calls the model. 5. "وقف" stops a running task.
  const calls = seen.length
  await say('انزل تحت شوية')
  await until('done')
  assert.equal(seen.length, calls)
  console.log('PASS  "انزل تحت شوية" ran with no model call')
  answer = () => [{ name: 'wait', ms: 3000 }]
  await say('استنى لحد ما الصفحة تخلص تحميل وبعدين احفظ')
  await until('running')
  await page.locator('#prompt').fill('وقف')
  await page.locator('#prompt').press('Enter')
  await until('idle', 'done')
  assert.deepEqual(await form.evaluate(() => window.log), ['save'])
  console.log('PASS  "وقف" stopped the running task')
  assert.deepEqual(errors, [])
} finally {
  if (process.exitCode || !app) console.error(seen.slice(-3))
  await app?.close().catch(() => {})
  await browser?.close().catch(() => {})
  server.close()
  wm.kill()
  compositor.kill()
  await rm(profile, { recursive: true, force: true })
}
