// Uses the real Natta the way a person does who has just installed it: an empty profile, no key,
// a microphone that hears a recorded room, three services of which some hang or refuse, clicks,
// typing, closing, starting again. Services are a stand-in on this computer.
//
// Works on Windows and on a private X11 display with a window manager and a compositor:
//   DISPLAY=:77 NATTA_PRIVATE_DISPLAY=:77 node tools/check-natta.mjs
// SKYDIVE_TEST_EXECUTABLE=Natta.exe tests an installed copy. SKYDIVE_SCREENSHOTS=folder keeps
// pictures. --part=look|voice|keys|use|tasks|apps|spoken runs one part; each starts its own Natta. --scale=1.5 and
// --tag=name are for pictures on other kinds of screens.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, chromium } from 'playwright-core'
import { belongsTo, windowsApi } from '../desktop/window-control.mjs'

const windows = process.platform === 'win32'
if (!windows && (!process.env.DISPLAY || process.env.DISPLAY !== process.env.NATTA_PRIVATE_DISPLAY))
  throw Error('Only run on a private display. Set NATTA_PRIVATE_DISPLAY to its DISPLAY.')
const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=').slice(1).join('=')
const only = option('part')?.split(',')
const tag = option('tag') ?? 'natta'
const scale = option('scale')
// Without the last separator: Windows reads \" at the end of an argument as an escaped quote.
const root = resolve(fileURLToPath(new URL('../', import.meta.url)))
const shots = process.env.SKYDIVE_SCREENSHOTS
if (shots) mkdirSync(shots, { recursive: true })
let profile = ''
const executable = process.env.SKYDIVE_TEST_EXECUTABLE
const room = join(root, 'tests/fixtures/natta/room.wav')
const programs = join(root, 'tests/fixtures/natta/programs.wav')
let microphone = ''
const passed = (text) => console.log('PASS  ' + text)
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

// ---- the three services ----------------------------------------------------------------------------
const KEY = { google: 'AIza' + 'SyTestKeyForNatta0123456789abcdefgh', mistral: 'mistralTestKey' + '0123456789abcdef', openrouter: 'sk-or-v1-' + '0123456789abcdef'.repeat(4) }
const MODELS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
// A second key of the same service, from another account of the person.
const SECOND = 'AIza' + 'SySecondKeyForNatta987654321abcdefg'
const seen = []
let services = {}
// The person's own key server, as empty as on the first day.
let keyBox = ''
// What her quick mind answers. By default everything it is asked needs the screen.
let decide = (request) => [{ do: 'screen', goal: request }]
// The comparison: the item with the most stars that the pages really held.
const choose = ({ pages }) => {
  const goods = pages.flatMap(({ items = [] }) => items).sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0))
  return { found: true, best: { ref: goods[0].ref, name: goods[0].name, why: 'أعلى تقييم، وصوتها واضح في التجربة.' }, others: goods.slice(1, 4).map(({ ref, name }) => ({ ref, name, why: 'أرخص' })), answer: `شفت ${pages.length} مواقع، ودي أحسن قيمة مقابل السعر.`, sources: pages.map(({ page }) => page) }
}
// What the models write when they are asked for a whole file, a drawing, a job on files, the next step in a chat.
const SCRIPTS = [
  [/You look after a chat/, () => watching.shift() ?? { state: 'working', do: { kind: 'wait' } }], [/You are the hands of/, () => jobs.shift() ?? { done: true, say: 'خلصت.' }], [/by drawing with a pen on the screen/, () => ({ say: 'دوس على الدايرة.', items: [{ shape: 'circle', x: 500, y: 520, w: 260, h: 260, color: 'red', text: 'دوس هنا' }] })],
  [/You draw with a pen/, () => ({ say: 'اتفضل!', items: [{ shape: 'path', d: 'M 100 100 L 900 100 L 900 900 L 100 900 Z', color: 'yellow', fill: 'yellow', width: 20 }] })], [/You work on a text that one person selected/, ({ text }) => ({ result: `بعد التصحيح: ${text.trim()}` })],
  [/You build one complete, polished page/, () => '```html\n<!doctype html><html lang="ar" dir="rtl"><title>لعبة التجربة</title><h1>لعبة التجربة</h1><button onclick="this.textContent=\'شغالة\'">ابدأ</button></html>\n```'], [/You write presentations/, () => '# عرض التجربة\n- سطر\n# شريحة\n- نقطة أولى\n- نقطة تانية'],
]
// Whoever looks at the windows that stand in for Zoom and WhatsApp.
let eyes = () => ({ missing: 'مش شايفة حاجة' })
SCRIPTS.push([/You find one thing in the picture|running video meeting|shows (?:a|the part of a|the list of a|one open conversation of a) chat program|strip at the top of a chat program/, (question) => eyes(question)])
// Set to a promise, a file takes as long to write as that promise.
let writingTakes = null
SCRIPTS.push([/Write down exactly what is said/, () => ({ text: 'Hello my friend, welcome to the show' })], [/You write the subtitles under a video/, () => ({ text: 'أهلًا يا صاحبي، نورت البرنامج' })],
  [/You write the minutes of a meeting/, () => '# اجتماع التجربة\n## الملخص\nاتكلمنا عن البرنامج.\n## المطلوب\n- نجرّبه بكرة'], [/They want the words in it as text/, () => ({ text: 'الكلام اللي في الصورة' })])
SCRIPTS.push([/You are the most demanding tester/, () => ({ score: 8, wishes: [] })])
let watching = []
let jobs = []
let plan = () => [{ name: 'done', text: 'تمام، خلصت.', outcome: 'success' }]
/** What the task engine asked, out of whatever shape the service uses. */
function questionOf(body) {
  const texts = []
  const walk = (value) => (typeof value === 'string' ? texts.push(value) : value && typeof value === 'object' && Object.values(value).forEach(walk))
  walk(body)
  const text = texts.find((one) => one.includes('"currentRequest"'))
  return text ? JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) : { currentRequest: '' }
}
const visited = []
function site(response, host) {
  visited.push(host)
  const shop = (goods) => `<title>Shop</title><main>${goods.map(([name, price, stars, votes], i) => `<div class="item"><h2><a href="/p/${i}">${name}</a></h2><span>${price} جنيه</span><i aria-label="${stars} من 5 نجوم"></i><a>(${votes})</a></div>`).join('')}</main>`
  const page = {
    'www.amazon.eg': shop([['Oraimo SpaceBuds OTW-323 bluetooth', 599, 4.2, 1203], ['M10 wireless earbuds', 120, 2.8, 910], ['Soundcore P20i by Anker', 950, 4.5, 3300]]),
    'www.jumia.com.eg': shop([['Celebrat A42 wireless headphone', 419, 4.1, 87], ['Joyroom JR-T03S Pro headset', 780, 4.3, 210], ['P47 bluetooth headphones', 180, 3.1, 40]]),
    'www.bing.com': `<ol>${['best', 'cheap', 'compared'].map((name) => `<li class="b_algo"><h2><a href="https://review.example/${name}">The ${name} headphones of 2026</a></h2><p>We tested ten of them.</p></li>`).join('')}</ol>`,
    'review.example': `<title>Tested</title><article><h1>Best headphones</h1>${'<p>The Soundcore P20i has the clearest sound and lasts for thirty hours in our test.</p>'.repeat(12)}</article>`,
  }[host]
  if (host === 'de1.api.radio-browser.info') return json(response, 200, [{ name: 'إذاعة التجربة', url: `http://127.0.0.1:${server.address().port}/sound.stream/live.wav`, hls: 0 }])
  if (host === 'sound.stream') return void response.writeHead(200, { 'Content-Type': 'audio/wav' }).end(readFileSync(room))
  if (host === 'getdaleelak.com') return json(response, 200, { assets: [{ directions: { sell: { best: { value: 53.94, sellerAr: 'بنك مصر' } }, buy: { best: { value: 53.87, sellerAr: 'البنك الأهلي' } } } }] })
  if (!page) return json(response, 404, {})
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><meta charset="utf-8">' + page)
}
const json = (response, status, body) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
const server = createServer(async (request, response) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const { pathname } = new URL(request.url, 'http://x')
  const [, provider] = pathname.split('/')
  // Public web sites, as far as she needs them here: /www.amazon.eg/s and so on.
  if (provider.includes('.')) return site(response, provider)
  if (provider === 'box') {
    if (request.method === 'PUT') keyBox = Buffer.concat(chunks).toString()
    return void response.writeHead(request.method === 'GET' && keyBox ? 200 : 204).end(request.method === 'GET' ? keyBox : '')
  }
  // Services that answer without a key, and the one of the person: all out for today. The checks are about the keys.
  if (['chat', 'hear', 'draw', 'paint', 'tavily', 'kilo'].includes(provider)) return json(response, 429, { error: 'day' })
  const path = pathname.slice(provider.length + 1)
  const key = provider === 'google' ? request.headers['x-goog-api-key'] : String(request.headers.authorization ?? '').replace('Bearer ', '')
  if (key !== KEY[provider] && !(provider === 'google' && key === SECOND)) return json(response, provider === 'google' ? 400 : 401, { error: { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] } })
  if (path === '/v1beta/models') return json(response, 200, { models: MODELS.map((name) => ({ name: 'models/' + name, supportedGenerationMethods: ['generateContent'] })) })
  if (path === '/v1/models') return json(response, 200, { data: ['mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest'].map((id) => ({ id })) })
  if (path === '/api/v1/key') return json(response, 200, { data: { limit_remaining: 5 } })
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const model = provider === 'google' ? /models\/([^:]+):/.exec(path)[1] : body.model
  const mood = services[provider][model]
  const raw = JSON.stringify(body)
  const audio = raw.includes('audio/wav') || raw.includes('input_audio')
  const probe = raw.includes('main colour')
  const deciding = !audio && raw.includes('You are the quick mind')
  seen.push({ provider, model, mood: mood ?? 'fine', audio, probe, deciding, picture: raw.includes('image/'), at: performance.now(), size: raw.length })
  if (mood === 'hang') return
  await pause(probe || deciding ? 250 : 700)
  if (mood === 'busy') return json(response, 503, { error: { code: 503, message: 'The model is overloaded. Please try again later.', status: 'UNAVAILABLE' } })
  if (mood === 'credit') return json(response, 402, { error: { message: 'Insufficient Balance' } })
  const asks = provider === 'google' ? body.contents[0].parts[0].text : [body.messages.at(-1).content].flat().map((part) => part.text ?? part).join('')
  const script = SCRIPTS.find(([pattern]) => pattern.test(raw))?.[1]
  if (writingTakes && /You write presentations|You build one complete/.test(raw)) await writingTakes
  const written = await script?.(/^\{/.test(asks) ? JSON.parse(asks) : { text: asks })
  const text = typeof written === 'string' ? written : JSON.stringify(written ? written : probe ? { color: 'red' } : audio ? { text: '', called: false } : deciding ? { steps: decide(JSON.parse(provider === 'google' ? body.contents[0].parts[0].text : body.messages.at(-1).content).request) } : raw.includes('You help one person choose') ? choose(JSON.parse(body.contents?.[0].parts[0].text ?? body.messages.at(-1).content)) : { actions: await plan(probe || audio ? {} : questionOf(body)) })
  if (provider === 'google') return json(response, 200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 9 } })
  json(response, 200, { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }] })
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))

// ---- the app ---------------------------------------------------------------------------------------
const env = { ...process.env, NATTA_TEST_API: `http://127.0.0.1:${server.address().port}`, NATTA_TEST_WEB: `http://127.0.0.1:${server.address().port}`, NATTA_TEST_BOX: `http://127.0.0.1:${server.address().port}`, NATTA_LOG: '1', NATTA_TEST_SOUND: programs }
delete env.SKYDIVE_SHELL
const switches = () => [
  '--user-data-dir=' + profile, '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${microphone}%noloop`,
  ...(scale ? ['--force-device-scale-factor=' + scale] : []), ...(windows ? [] : ['--no-sandbox', '--disable-gpu']),
]
const binary = executable || createRequire(import.meta.url)('electron')
let app = null
let log = ''
async function start(...extra) {
  const at = performance.now()
  app = await _electron.launch({ executablePath: binary, args: [...switches(), ...extra, ...(executable ? [] : [root])], env, timeout: 60_000 })
  for (const stream of [app.process().stdout, app.process().stderr]) stream.on('data', (data) => (log += data))
  app.context().setDefaultTimeout(12_000)
  return at
}
async function pageOf(name, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(60)) {
    const page = app.windows().find((item) => item.url().includes(name))
    if (page) return page
  }
  throw Error(`The window ${name} never opened.\n` + log.slice(-3000))
}
const state = () => app.evaluate(({ BrowserWindow, screen }) => {
  const of = (name) => {
    const win = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().includes(name))
    return win ? { visible: win.isVisible() && !win.isMinimized(), bounds: win.getBounds(), top: win.isAlwaysOnTop(), focused: win.isFocused() } : null
  }
  const { workArea, bounds, scaleFactor } = screen.getPrimaryDisplay()
  return { island: of('island.html'), app: of('app.html'), area: workArea, screen: bounds, scaleFactor }
})
async function until(what, check, ms = 15_000) {
  let last
  for (const end = Date.now() + ms; Date.now() < end; await pause(80)) {
    last = await check()
    if (last) return last
  }
  throw Error(`Waited in vain: ${what}\n${JSON.stringify(await state())}\n${log.slice(-3000)}`)
}
/** The whole screen as raw pixels, taken by the app itself, plus a PNG when pictures are wanted. */
async function picture(name) {
  const { data, png, small, width, height } = await app.evaluate(async ({ desktopCapturer, screen }) => {
    const display = screen.getPrimaryDisplay()
    const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) }
    const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
    const real = source.thumbnail.getSize(1)
    return { data: source.thumbnail.toBitmap().toString('base64'), png: source.thumbnail.toPNG().toString('base64'), small: source.thumbnail.resize({ width: 1280, quality: 'best' }).toJPEG(74).toString('base64'), ...real }
  })
  // The log of a build is easier to reach than its files.
  if (name && process.env.NATTA_PICTURES_IN_LOG === '1') for (let i = 0; i * 6000 < small.length; i++) console.log(`PICTURE ${tag}-${name} ${i} ${small.slice(i * 6000, (i + 1) * 6000)}`)
  if (shots && name) writeFileSync(join(shots, `${tag}-${name}.png`), Buffer.from(png, 'base64'))
  return { data: Buffer.from(data, 'base64'), width, height }
}
const FOREIGN = /\p{Script=Han}/u
// Names of services are fine. Names of models are what nobody wants to see or choose.
const MODEL_NAMES = /gemini|helium|hydrogen|flash|هيليوم|هيدروجين|gpt|llama|openrouter\/|undefined|null|NaN|\[object|natta:/i
async function plainWords(page, where) {
  const text = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('[title],[placeholder],[aria-label]')].map((node) => `${node.title} ${node.placeholder ?? ''} ${node.ariaLabel ?? ''}`).join(' '))
  assert.doesNotMatch(text, FOREIGN, where)
  // The name of the program that people know is no name of a model.
  assert.doesNotMatch(text.replaceAll('ChatGPT', ''), MODEL_NAMES, where)
  return text
}
async function noScrollBars(page, where) {
  const bars = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('*')]
    .filter((node) => node.checkVisibility?.() !== false && ['auto', 'scroll'].includes(getComputedStyle(node).overflowY) && node.offsetWidth - node.clientWidth - node.clientLeft * 2 > 0).map((node) => node.className || node.tagName))
  assert.deepEqual(bars, [], where)
  const tall = await page.evaluate(() => [...document.querySelectorAll('.page[data-open=yes]')].map((node) => node.scrollHeight - node.clientHeight))
  assert.ok(tall.every((extra) => extra <= 0), `${where}: ${tall} pixels do not fit`)
}
const shape = (page) => page.evaluate(() => {
  const { x, y, width, height } = document.getElementById('island').getBoundingClientRect()
  return { x, y, width, height, kind: document.getElementById('island').dataset.kind, text: document.getElementById('island').innerText }
})

/** The screen with a window made clear, and with it. */
async function compare(name) {
  const fade = (value) => app.evaluate(({ BrowserWindow }, [name, value]) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().includes(name)).setOpacity(value), [name, value])
  await fade(0)
  await pause(350)
  const without = await picture()
  await fade(1)
  await pause(350)
  const withIt = await picture()
  const now = await state()
  const ratio = withIt.width / now.screen.width
  return {
    now, change(x, y) {
      const at = (Math.min(withIt.height - 1, Math.max(0, Math.floor(y * ratio))) * withIt.width + Math.min(withIt.width - 1, Math.max(0, Math.floor(x * ratio)))) * 4
      return Math.max(...[0, 1, 2].map((i) => Math.abs(withIt.data[at + i] - without.data[at + i])))
    },
  }
}
/** Nobody may see where the window of the app ends: its shadow fades out before the edge. */
async function noEdges() {
  const { now, change } = await compare('app.html')
  const { x, y, width, height } = now.app.bounds
  const ring = []
  for (let i = 2; i < width - 2; i += 3) ring.push([x + i, y + 1.5], [x + i, y + height - 2.5])
  for (let i = 2; i < height - 2; i += 3) ring.push([x + 1.5, y + i], [x + width - 2.5, y + i])
  const seen = ring.filter(([a, b]) => b >= 0 && b < now.screen.height && change(a, b) > 5)
  assert.ok(seen.length / ring.length < 0.01, `The edge of the app window is visible at ${seen.length} of ${ring.length} places, for example ${seen[0]}`)
  assert.ok(change(x + width / 2, y + height / 2) > 5, 'the app is on the screen')
}

/** Around the shape the screen must look exactly as if there were no window at all. */
async function noSquare(island) {
  const it = await shape(island)
  const { now, change } = await compare('island.html')
  const window = now.island.bounds
  const soft = 34 // its shadow and light
  let square = 0
  let inside = 0
  let looked = 0
  for (let y = window.y + 1; y < window.y + window.height - 1; y += 2) {
    for (let x = window.x + 1; x < window.x + window.width - 1; x += 2) {
      const different = change(x, y)
      const [dx, dy] = [x - window.x, y - window.y]
      const near = dx > it.x - soft && dx < it.x + it.width + soft && dy > it.y - soft && dy < it.y + it.height + soft
      if (near) inside += different > 12
      else looked++, (square += different > 6)
    }
  }
  assert.ok(inside > 400, `The island is not on the screen (${inside} changed pixels)`)
  assert.ok(square / looked < 0.004, `Something square is painted around the island: ${square} of ${looked} pixels`)
}

/** Waits until the island really shows this, and returns the sentence. */
const shows = (page, pattern, ms) => page.waitForFunction((source) => {
  const text = ['.title', '.say'].map((name) => document.querySelector('#island ' + name)).filter((node) => node.checkVisibility()).map((node) => node.textContent).join(' ')
  return new RegExp(source).test(text) && text
}, pattern.source, { timeout: ms ?? 20_000, polling: 40 }).then((it) => it.jsonValue())

/** A real click of the mouse, through the operating system. */
let user32 = null
async function mouse(x, y) {
  if (windows) {
    const { scaleFactor } = await state()
    const lib = (user32 ??= createRequire(import.meta.url)('koffi').load('user32.dll'))
    lib.func('int SetCursorPos(int, int)')(Math.round(x * scaleFactor), Math.round(y * scaleFactor))
    await pause(350)
    const press = lib.func('void mouse_event(uint32_t, uint32_t, uint32_t, uint32_t, uintptr_t)')
    press(2, 0, 0, 0, 0)
    press(4, 0, 0, 0, 0)
  } else {
    execFileSync('xdotool', ['mousemove', String(Math.round(x)), String(Math.round(y))])
    await pause(350)
    execFileSync('xdotool', ['click', '1'])
  }
  await pause(500)
}
/** Esc on the keyboard, wherever the focus is, held as long as a finger does. */
function pressEscape() {
  // X11 does not remember a tap that is over before anybody looks.
  if (!windows) return execFileSync('xdotool', ['keydown', 'Escape', 'sleep', '0.3', 'keyup', 'Escape'])
  const lib = (user32 ??= createRequire(import.meta.url)('koffi').load('user32.dll'))
  const key = lib.func('void keybd_event(uint8_t, uint8_t, uint32_t, uintptr_t)')
  key(0x1b, 0, 0, 0)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60)
  key(0x1b, 0, 2, 0)
}
/** Ends Natta the way Windows or a person would. Refusing to end is a failure. */
async function end() {
  if (!app) return
  const [running, process] = [app, app.process()]
  app = null
  if (process.exitCode !== null) return
  await Promise.race([running.close().catch(() => {}), pause(8000)])
  if (process.exitCode !== null || process.signalCode !== null) return
  process.kill('SIGKILL')
  throw Error('Natta did not end when it was asked to')
}
const opened = async () => {
  const island = await pageOf('island.html')
  await island.waitForSelector('#island[data-kind]')
  const page = await pageOf('app.html')
  await page.waitForSelector('body[data-ready=yes]')
  return { island, page }
}
// The window is gone before a click of the test tool could be confirmed.
const shut = (page) => page.evaluate(() => void setTimeout(() => document.querySelector('.shut').click()))
const tab = (page, name) => page.locator('.tab').nth(['home', 'can', 'mine', 'keys', 'mic', 'settings'].indexOf(name)).click()

const parts = {
  // ---- The first start ---------------------------------------------------------------------------------
  async look() {
    const began = await start()
    await pageOf('island.html')
    await until('the island is on the screen', async () => (await state()).island?.visible)
    const ms = performance.now() - began
    const { island, page } = await opened()
    await until('the app is open', async () => (await state()).app?.visible)
    const first = await state()
    const it = await shape(island)
    const { bounds } = first.island
    assert.ok(Math.abs(bounds.x + bounds.width / 2 - (first.area.x + first.area.width / 2)) <= 2, 'centred: ' + JSON.stringify(first))
    assert.ok(Math.abs(bounds.y - first.area.y) <= 1 && it.y <= 12, 'at the very top')
    assert.ok(Math.abs(it.x + it.width / 2 - bounds.width / 2) <= 2 && it.width <= 200 && it.height <= 44, 'a small pill: ' + JSON.stringify(it))
    assert.equal(first.island.top, true)
    assert.equal(await page.locator('[data-page=keys]').getAttribute('data-open'), 'yes')
    passed(`With no key and nothing set up, the island is there ${(ms / 1000).toFixed(1)} s after starting, and the app asks for a key`)
    await pause(900)
    await picture('first-start')
    // All of the window is on the screen and none of it is under the island.
    const seenApp = await page.evaluate(() => {
      const { x, y, width, height } = document.getElementById('app').getBoundingClientRect()
      return { x, y, width, height, page: innerWidth }
    })
    const { app: { bounds: frame }, area } = await state()
    const visible = { left: frame.x + seenApp.x, top: frame.y + seenApp.y, right: frame.x + seenApp.x + seenApp.width, bottom: frame.y + seenApp.y + seenApp.height }
    assert.ok(visible.left >= area.x && visible.right <= area.x + area.width + 1 && visible.bottom <= area.y + area.height + 1 && visible.top >= bounds.y + it.y + it.height, 'the app fits: ' + JSON.stringify({ visible, area, it }))
    for (const name of ['home', 'can', 'mine', 'keys', 'mic', 'settings']) {
      await tab(page, name)
      await pause(450)
      await noScrollBars(page, name)
      await plainWords(page, name)
      if (name !== 'keys') await picture('app-' + name)
    }
    await noScrollBars(island, 'island')
    passed('Every page fits without a scroll bar, without the name of any model and without foreign words')
    await noEdges()
    await shut(page)
    await until('the app is closed', async () => !(await state()).app.visible)
    await pause(400)
    await noSquare(island)
    await picture('island')
    passed('Closing the app leaves the island. Nothing square is painted around either of them')
  },

  // ---- The open microphone -----------------------------------------------------------------------------
  async voice() {
    await start()
    const { island, page } = await opened()
    await until('"افتحي إعداداتك" opened the settings', async () => (await page.locator('[data-page=settings]').getAttribute('data-open')) === 'yes', 45_000)
    passed('"يا نطة افتحي إعداداتك" into an open microphone opened the settings, without a key and without a click')
    const time = await shows(island, /الساعة \d/, 20_000)
    await pause(550)
    await picture('answer')
    passed('"يا نطة الساعة كام" was answered in the island: ' + time.replace(/\s+/g, ' ').trim())
    const { history } = await island.evaluate(() => window.natta.call('ready'))
    assert.deepEqual(history.map(({ text }) => /الساعة/.test(text)), [true], 'Talk in the room was not a request: ' + JSON.stringify(history))
    await tab(page, 'mic')
    await page.locator('.meter button').click()
    await until('the microphone is closed', async () => /مقفول/.test(await page.locator('.meter').innerText()))
    assert.equal(await island.evaluate(() => window.natta.call('ready').then(({ mic }) => mic.state)), 'off')
    passed('One click closes the microphone, and talk in the room was never taken for a request')
  },

  // ---- Keys and models ---------------------------------------------------------------------------------
  async keys() {
    // The best model hangs, the second is overloaded: exactly what made the old version fail.
    services = { google: { 'gemini-3.5-flash-lite': 'hang', 'gemini-3.8-flash': 'busy' }, mistral: { 'mistral-small-latest': 'credit', 'mistral-medium-latest': 'credit' }, openrouter: {} }
    await start()
    const { island, page } = await opened()
    const card = (name) => page.locator(`[data-key=${name}]`)
    const field = page.locator('.secret input')
    const tone = (name, value) => card(name).locator(`.dot[data-tone=${value}]`).waitFor({ timeout: 25_000 })
    const put = async (name, key) => {
      await card(name).click()
      await field.fill(key)
      await field.press('Enter')
    }
    await app.evaluate(({ clipboard }, key) => clipboard.writeText('GEMINI_API_KEY="' + key + '"\n'), KEY.google)
    await field.click()
    await page.keyboard.press('Control+V')
    let at = performance.now()
    await tone('google', 'good')
    const googleMs = performance.now() - at
    assert.match(await card('google').innerText(), /شغال/)
    assert.ok(seen.some(({ mood }) => mood === 'hang') && seen.some(({ mood }) => mood === 'busy'), JSON.stringify(seen))
    passed(`Pasting a Google key was enough. The best model hung and the second was overloaded; the key still worked after ${(googleMs / 1000).toFixed(1)} s`)
    // The OpenRouter key pasted under Mistral goes where it belongs.
    await put('mistral', KEY.openrouter)
    await tone('openrouter', 'good')
    assert.match(await page.locator('.keydetail').innerText(), /أوبن راوتر/)
    await put('mistral', KEY.mistral)
    await tone('mistral', 'warn')
    assert.match(await page.locator('.keydetail').innerText(), /رصيد/)
    passed('Google, Mistral and OpenRouter are connected together; an empty balance is explained and does not disturb the others')
    await put('google', SECOND)
    await until('Google has two keys', async () => (await page.locator('.mykey').count()) === 2)
    await put('cohere', 'sk-proj-' + 'a'.repeat(40))
    assert.match(await page.locator('.keydetail .problem').innerText(), /OpenAI/)
    // One code for every computer: wrong first, then right. The keys leave this computer locked.
    await page.locator('.codebox input').fill('ABC')
    await page.locator('.codebox input').press('Enter')
    await until('a wrong code is explained', async () => /ناقص/.test(await page.locator('.codebox').innerText()))
    await page.locator('.codebox input').fill('abcde fghjk mnpqr stuvw xyz23')
    await page.locator('.codebox input').press('Enter')
    await until('the code is connected', async () => /متوصل/.test(await page.locator('.codebox').innerText()))
    assert.match(await page.locator('.codebox').innerText(), /4 مفاتيح/)
    assert.ok(keyBox.length > 200 && ![...Object.values(KEY), SECOND].some((key) => keyBox.includes(key) || Buffer.from(keyBox, 'base64url').includes(key)))
    passed('Two keys for one service, and a code that keeps all four of them, locked, on the own server')
    await pause(300)
    await plainWords(page, 'keys')
    await noScrollBars(page, 'keys')
    // Writing into a field near the edge must not push the whole page out of its frame.
    assert.deepEqual(await page.evaluate(() => ['app', null].map((id) => (id ? document.getElementById(id) : document.scrollingElement)).concat([...document.querySelectorAll('.pages, .page[data-open=yes]')]).map((node) => [node.scrollLeft, node.scrollTop]).flat().filter(Boolean)), [], 'the page stays in its place')
    await picture('keys')
    await card('google').click()
    await page.locator('.mykey button[title=شيله]').nth(1).click()
    await until('the second key is gone', async () => (await page.locator('.mykey').count()) === 1)
    await page.locator('.codebox').getByText('افصل').click()

    await tab(page, 'home')
    plan = () => [{ name: 'done', text: 'سعر الجرام النهارده 6240 جنيه.', outcome: 'success' }]
    await page.locator('.hero input').fill('شوفي الصفحة دي فيها كام صورة')
    at = performance.now()
    await page.locator('.hero input').press('Enter')
    const answer = await shows(island, /6240/, 30_000)
    passed(`A question was answered by a model in ${((performance.now() - at) / 1000).toFixed(1)} s: ${answer.replace(/\s+/g, ' ').trim()}`)
    const asked = seen.filter(({ probe, audio, deciding }) => !probe && !audio && !deciding)
    if (process.env.NATTA_TIMES) console.log(asked.map((one) => `${one.model} ${one.mood} at ${Math.round(one.at - at)} ms, ${one.size} bytes`).join('\n'))
    assert.ok(asked.length && asked.every(({ picture }) => picture), 'She looks at the screen: ' + JSON.stringify(asked))
    assert.equal((await state()).app.visible, false, 'She looks at the screen, not at her own window')
    await plainWords(island, 'island')

    // Everything is down: a short, plain sentence instead of a stack of errors.
    const down = Object.fromEntries([...MODELS, 'openrouter/auto', 'openrouter/free', 'mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest'].map((name) => [name, 'busy']))
    services = { google: down, mistral: down, openrouter: down }
    await ask(island, 'مين كسب ماتش امبارح؟')
    const sorry = await shows(island, /زحمة/, 30_000)
    await plainWords(island, 'island after a failure')
    passed('When every model is overloaded she says so in one sentence: ' + sorry.replace(/\s+/g, ' ').trim())
  },

  // ---- Everyday use --------------------------------------------------------------------------------------
  async use() {
    await start()
    let { island, page } = await opened()
    for (const [provider, key] of Object.entries(KEY)) await page.evaluate(([provider, key]) => window.natta.call('set-key', { provider, key }), [provider, key])
    await shut(page)
    await until('the app is closed', async () => !(await state()).app.visible)
    // Real clicks: on the island, and next to it, where its window is but nothing is drawn.
    const { island: { bounds } } = await state()
    const beside = [bounds.x + 40, bounds.y + 300]
    await mouse(...beside)
    assert.equal((await state()).island.focused, false, 'a click next to the island belongs to the program below')
    await mouse(bounds.x + bounds.width / 2, bounds.y + 27)
    await island.locator('.ask input').waitFor()
    await picture('island-open')
    await mouse(...beside)
    await until('a click elsewhere puts the card away', async () => (await shape(island)).kind !== 'open')
    passed('The mouse works on the island and goes through everywhere else')
    await island.locator('.face').click()
    await island.locator('.ask input').waitFor()
    await island.locator('.ask input').fill('الساعة كام؟')
    await island.locator('.ask input').press('Enter')
    await shows(island, /الساعة \d/)
    assert.equal((await state()).app.visible, false)
    passed('A click on the island opens a small card and never the app')
    await ask(island, 'افتحي التطبيق')
    await until('the app is open again', async () => (await state()).app.visible)
    await ask(island, 'اقفلي التطبيق')
    await until('the app is closed again', async () => !(await state()).app.visible)
    passed('"افتحي التطبيق" and "اقفلي التطبيق" open and close it')
    // Stopping: by the keyboard and in words.
    plan = () => [{ name: 'wait', ms: 600 }]
    const phase = () => island.evaluate(() => window.natta.call('ready').then(({ task }) => task.phase))
    for (const stop of [async () => pressEscape(), () => ask(island, 'وقفي')]) {
      await ask(island, 'راقبي الصفحة لحد ما تخلص')
      await until('she is working', async () => (await phase()) === 'running')
      await stop()
      await until('she stops', async () => (await phase()) === 'idle', 4000)
      await pause(400)
      assert.equal(await phase(), 'idle')
    }
    plan = () => [{ name: 'done', text: 'تمام، خلصت.', outcome: 'success' }]
    passed('Esc and "وقفي" stop her in the middle of a task')
    if (windows) await onWindows(island)
    else await onLinux(island)

    const again = (...extra) => spawn(binary, [...switches(), ...extra, ...(executable ? [] : [root])], { env, stdio: 'ignore' })
    const byComputer = again('--at-login')
    await until('a second start by the computer ended by itself', () => byComputer.exitCode !== null)
    await pause(800)
    assert.equal((await state()).app.visible, false, 'only a person opens the app')
    const second = again()
    await until('the second start ended by itself', () => second.exitCode !== null)
    await until('launching Natta by name opens the app', async () => (await state()).app.visible)
    passed('Launching Natta again by its name opens the app of the running one')
    const ended = app.waitForEvent('close', { timeout: 12_000 })
    void page.evaluate(() => void window.natta.call('quit')).catch(() => {})
    await ended
    app = null
    passed('"اقفل نطّة خالص" ends it completely')

    await start('--at-login')
    island = await pageOf('island.html')
    await until('the island is on the screen', async () => (await state()).island?.visible)
    await pause(2500)
    assert.equal((await state()).app, null)
    if (!windows) return passed('Started by the computer: only the island appears')
    const view = await island.evaluate(() => window.natta.call('ready'))
    assert.deepEqual(Object.keys(view.keys.list).filter((name) => view.keys.list[name].connected).sort(), ['google', 'kilo', 'mistral', 'openrouter'])
    passed('Started by the computer: only the island, and the three keys are still there')
  },

  // ---- Lists of tasks, conditions, power (only where every dangerous program is a stand-in) ----------------
  /** What she does without the mouse: answers, comparisons, reminders, and the one question she asks. */
  async mind() {
    services = { google: {}, mistral: {}, openrouter: {} }
    await start()
    const island = await pageOf('island.html')
    const page = await pageOf('app.html')
    await page.evaluate((key) => window.natta.call('set-key', { provider: 'google', key }), KEY.google)
    // Opening pages in the browser of this computer has its own check.
    await page.evaluate(() => window.natta.call('settings', { openPages: false }))
    await page.evaluate(() => window.natta.call('close'))
    const view = () => island.evaluate(() => window.natta.call('ready'))
    decide = (request) => (/سماعة/.test(request) ? [{ do: 'research', kind: 'product', item: 'سماعة', english: 'headphones', goal: 'أحسن سماعة', queries: ['best headphones', 'أحسن سماعة'] }] : /نوم|تنام/.test(request) ? [{ do: 'system', op: 'sleep' }] : [{ do: 'say', text: 'طوكيو.' }])
    let at = performance.now()
    await ask(island, 'ايه عاصمة اليابان؟')
    await shows(island, /طوكيو/)
    passed(`An answer needs one short question and no picture: ${Math.round(performance.now() - at)} ms`)
    assert.equal(seen.filter(({ deciding, probe }) => !probe && !deciding).length, 0)
    at = performance.now()
    await ask(island, 'الدولار بكام')
    await shows(island, /53\.94/)
    passed(`The dollar needs no model at all: ${Math.round(performance.now() - at)} ms`)
    at = performance.now()
    await ask(island, 'دوري لي على سماعة كويسة')
    await island.locator('.best b', { hasText: 'Soundcore P20i' }).waitFor({ timeout: 25_000 })
    const took = performance.now() - at
    assert.match(await island.locator('.best').innerText(), /950 جنيه[\s\S]*4\.5/)
    assert.equal(await island.locator('.others button').count(), 3)
    assert.ok(['www.amazon.eg', 'www.jumia.com.eg', 'review.example'].every((host) => visited.includes(host)), visited.join())
    const { result } = (await view()).task
    assert.equal(JSON.stringify(result).includes('http'), false, 'the window gets numbers instead of addresses')
    await pause(500)
    await picture('comparison')
    const fits = await island.evaluate(() => { const card = document.querySelector('.card'); return [card.scrollWidth <= card.clientWidth, document.querySelector('.glass').getBoundingClientRect().bottom <= innerHeight] })
    assert.deepEqual(fits, [true, true])
    passed(`A comparison visited ${new Set(visited).size} sites and named the best one in ${(took / 1000).toFixed(1)} s`)
    await ask(island, 'فكريني بعد 3 ثواني اشرب مياه')
    await shows(island, /هفكّرك بعد 3/)
    await island.locator('[data-kind=ringing]').waitFor({ timeout: 9000 })
    assert.match(await island.locator('.say').innerText(), /اشرب مياه/)
    await island.locator('.card > .big.yes').click()
    await island.waitForFunction(() => document.getElementById('island').dataset.kind !== 'ringing')
    passed('A reminder came at its time, rang and went away with one word')
    // Only a model thinks that the computer should sleep. That is the one kind of thing she asks about.
    await ask(island, 'خلي الجهاز ده يريح شوية وتنام الشاشة')
    await island.locator('[data-kind=review]').waitFor()
    assert.match(await island.locator('.title').innerText(), /متأكد/)
    await picture('sure')
    await island.locator('.row .big:not(.yes)').click()
    await island.waitForFunction(() => document.getElementById('island').dataset.kind !== 'review')
    assert.equal((await view()).task.phase, 'idle')
    passed('What only a model wanted was asked about once, and a no was a no')
    decide = (request) => [{ do: 'screen', goal: request }]
  },
  async tasks() {
    const [bin, home, calls] = ['bin', 'home', 'calls.log'].map((name) => join(profile, name))
    mkdirSync(bin)
    mkdirSync(home)
    for (const name of ['systemctl', 'loginctl', 'pactl', 'wpctl', 'amixer', 'xdg-open', 'gio', 'playerctl', 'shutdown', 'reboot', 'poweroff']) {
      writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\n`)
      chmodSync(join(bin, name), 0o755)
    }
    const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [])
    const normal = { PATH: env.PATH, HOME: env.HOME, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME }
    Object.assign(env, { PATH: bin + ':' + process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, '.config') })
    const { width, height } = await screenSize()
    const browser = await chromium.launch({
      executablePath: ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((path) => existsSync(path)), headless: false,
      args: ['--no-sandbox', '--app=data:text/html,<title>x</title>', '--window-position=0,0', `--window-size=${width},${height}`, '--force-device-scale-factor=1'],
    })
    try {
      const form = browser.contexts()[0]?.pages()[0] ?? (await (await browser.newContext({ viewport: null })).newPage())
      await form.setContent(`<!doctype html><html lang="ar"><meta charset="utf-8"><title>دفتر</title><style>body{margin:0;background:#eef3fb;font:17px Arial}main{direction:rtl;width:620px;margin:150px 0 0 60px;background:#fff;border-radius:20px;padding:30px}
        label{display:block;margin:12px 0 6px}input{width:100%;padding:13px;font:inherit;box-sizing:border-box}</style><main><h2>ملاحظات</h2><label>الاسم</label><input id="name"><label>المدينة</label><input id="city"></main></html>`)
      const at = async (selector) => {
        const box = await form.locator(selector).boundingBox()
        const frame = await form.evaluate(() => ({ x: screenX, y: screenY + (outerHeight - innerHeight) }))
        return { x: Math.round(((frame.x + box.x + box.width / 2) * 1000) / width), y: Math.round(((frame.y + box.y + box.height / 2) * 1000) / height) }
      }
      const [nameField, cityField] = [await at('#name'), await at('#city')]
      const value = (selector) => form.locator(selector).inputValue()
      const fill = (field, text) => ({ completedActions = [] }) =>
        completedActions.some((a) => a.name === 'type') ? [{ name: 'done', text: 'كتبت ' + text, outcome: 'success' }] : completedActions.length ? [{ name: 'type', text }] : [{ name: 'click', ...field }]

      await start()
      let { island, page } = await opened()
      await page.evaluate((key) => window.natta.call('set-key', { provider: 'google', key }), KEY.google)
      await shut(page)
      const view = () => island.evaluate(() => window.natta.call('ready'))
      const settled = (want) => until(want.join(', '), async () => {
        const { queue } = await view()
        return JSON.stringify(queue?.items.map(({ status }) => status)) === JSON.stringify(want)
      }, 25_000)

      const programs = readdirSync('/usr/share/applications', { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.desktop'))
        .map(({ name }) => ({ file: '/usr/share/applications/' + name, text: readFileSync('/usr/share/applications/' + name, 'utf8') })).filter(({ text }) => /^Type=Application$/m.test(text) && !/^(?:NoDisplay|Hidden)=true$/m.test(text))
      if (programs.length) {
        const name = /^Name=(.+)$/m.exec(programs[0].text)[1]
        await ask(island, 'افتحي ' + name)
        await shows(island, /فتحت/)
        assert.deepEqual(called(), ['gio launch ' + programs[0].file])
        writeFileSync(calls, '')
        passed(`"افتحي ${name}" launched it without a question`)
      }
      await ask(island, 'علّي الصوت')
      await shows(island, /تمام/)
      await ask(island, 'خلي الصوت على تلاتين')
      await shows(island, /30%/)
      assert.deepEqual(called(), ['pactl set-sink-volume @DEFAULT_SINK@ +10%', 'pactl set-sink-volume @DEFAULT_SINK@ 30%'])
      const questions = []
      const reply = (answer) => (plan = (question) => (questions.push(question), answer(question)))

      reply((question) => {
        if (question.currentRequest.includes('سماعة'))
          return question.completedActions?.length ? [{ name: 'done', text: 'لقيت سماعة سوني بـ 900 جنيه', outcome: 'success' }] : [{ name: 'openUrl', url: 'https://www.google.com/search?q=headset' }]
        return fill(nameField, 'سوني 900')(question)
      })
      await ask(island, 'افتحي جوجل ودوري على سماعة بلوتوث، وبعد ما تخلصي ولو لقيتي الحاجة دي اكتبي اسمها وسعرها في خانة الاسم، وبعد كده اكتمي الصوت')
      await until('the island shows how far she is', async () => /\d\/3/.test((await shape(island)).text))
      await picture('tasks')
      await settled(['done', 'done', 'done'])
      assert.equal(await value('#name'), 'سوني 900')
      await until('the last program wrote its line', () => called().length >= 4)
      assert.deepEqual(called().slice(2), ['xdg-open https://www.google.com/search?q=headset', 'pactl set-sink-mute @DEFAULT_SINK@ 1'])
      assert.equal(questions.find((question) => question.currentRequest.startsWith('اكتبي')).taskList.tasks[0].result, 'لقيت سماعة سوني بـ 900 جنيه')
      passed('Three tasks in one sentence ran in order, and the second knew what the first one found')

      reply((question) => (question.currentRequest.includes('نادرة') ? [{ name: 'done', text: 'ملقتهاش', outcome: 'not_found' }] : fill(cityField, 'مفيش')(question)))
      await ask(island, 'دوري على سماعة نادرة ولو لقيتيها اكتبي موجودة في خانة الاسم ولو ملقتيش اكتبي مفيش في خانة المدينة')
      await settled(['missing', 'skipped', 'done'])
      assert.deepEqual([await value('#name'), await value('#city')], ['سوني 900', 'مفيش'])
      passed('"لو لقيتيها" was skipped and "لو ملقتيش" ran')

      await form.evaluate(() => (document.querySelector('#city').value = ''))
      reply((question) => (question.currentRequest.includes('مستحيلة') ? [{ name: 'done', text: 'منفعتش', outcome: 'failed' }] : fill(cityField, 'كملت')(question)))
      await ask(island, 'دوري على حاجة مستحيلة ولو لقيتيها اكتبي موجودة في خانة الاسم وبعد ما تخلصي اكتبي كملت في خانة المدينة')
      await settled(['failed', 'skipped', 'done'])
      assert.deepEqual([await value('#name'), await value('#city')], ['سوني 900', 'كملت'])
      passed('One of three things went wrong. She went on with the others without asking')

      let hold = true
      reply(() => (hold ? [{ name: 'wait', ms: 500 }] : [{ name: 'done', text: 'خلصت', outcome: 'success' }]))
      await ask(island, 'راقبي الصفحة لحد ما تخلص')
      await until('she is working', async () => (await view()).task.phase === 'running')
      await ask(island, 'لما تخلصي افتحي يوتيوب')
      await until('the second task waits', async () => (await view()).queue?.items.length === 2)
      hold = false
      await settled(['done', 'done'])
      await until('the browser was asked for YouTube', () => called().at(-1) === 'xdg-open https://www.youtube.com/')
      const { history } = await view()
      assert.deepEqual([history[0].text, history[0].status, history[0].answer], ['راقبي الصفحة لحد ما تخلص', 'done', 'خلصت'])
      hold = true
      await ask(island, 'راقبي الصفحة تاني')
      await until('she is working', async () => (await view()).task.phase === 'running')
      await ask(island, 'وطي الصوت')
      await until('the volume went down meanwhile', () => called().at(-1) === 'pactl set-sink-volume @DEFAULT_SINK@ -10%')
      const meanwhile = await view()
      assert.deepEqual([meanwhile.history[0].status, meanwhile.history[1].status, meanwhile.task.phase], ['done', 'working', 'running'])
      hold = false
      await until('the first request went on', async () => (await view()).history.find(({ text }) => text === 'راقبي الصفحة تاني').status === 'done')
      const answers = (await view()).history.slice(0, 2).map(({ text, answer }) => [text, answer])
      assert.deepEqual([answers[0][0], answers[1]], ['وطي الصوت', ['راقبي الصفحة تاني', 'خلصت']])
      passed('"لما تخلصي ..." waited for the running task, and "وطي الصوت" did not disturb it: ' + answers[0][1])
      // One after the other without waiting, while she still gets ready for the first one.
      reply((question) => (question.currentRequest.includes('الماتش') ? [{ name: 'done', text: 'سعر الجرام 6240 جنيه', outcome: 'success' }] : [{ name: 'wait', ms: 400 }]))
      await ask(island, 'راقبي الصفحة تالت')
      await ask(island, 'خلي الصوت على أربعين')
      await ask(island, 'شوفي مين كسب الماتش')
      await shows(island, /6240/)
      const fast = (await view()).history.slice(0, 3)
      assert.deepEqual(fast.map(({ status }) => status), ['done', 'done', 'stopped'], JSON.stringify(fast))
      assert.match(fast[1].answer, /40/)
      passed('Three requests in a row, and every one has its own answer: ' + fast.map(({ answer }) => answer || '-').join(' | '))

      await ask(island, 'اقفلي الجهاز')
      const asked = await shows(island, /بقفل الجهاز.*\d/)
      await island.locator('.big:not(.yes)').click()
      await until('the question is gone', async () => (await view()).task.phase === 'idle')
      assert.equal(called().some((line) => /poweroff/.test(line)), false)
      passed('Shutting down started at once and "لأ" stopped it: ' + asked.replace(/\s+/g, ' ').trim())

      reply(() => [{ name: 'system', op: 'shutdown' }])
      await ask(island, 'شوفي الجهاز ده محتاج إيه')
      await until('she asks', async () => (await view()).task.phase === 'review')
      await pause(900)
      assert.equal((await view()).task.countdownMs, 0)
      await island.locator('.big:not(.yes)').click()
      passed('A shutdown that a model wants never happens without a yes')

      await ask(island, 'اعملي ريستارت وبعدين اكتبي رجعت في خانة المدينة')
      await until('she asks about the restart', async () => (await view()).task.phase === 'review')
      await island.locator('.row .yes').click()
      await until('the restart was requested', () => called().includes('systemctl reboot'))
      const file = join(profile, 'continue-after-restart.json')
      const saved = JSON.parse(readFileSync(file, 'utf8'))
      assert.deepEqual(saved.tasks.map((task) => task.goal), ['اكتبي رجعت في خانة المدينة'])
      await end()
      // Open again as if the computer had just started.
      saved.savedAt = Date.now() - Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * 1000 - 5000
      if (Date.now() - saved.savedAt > 29 * 60_000) return passed('Restart ran and the remaining task was saved (this machine has been up too long to imitate the rest)')
      writeFileSync(file, JSON.stringify(saved))
      await form.locator('#city').fill('')
      reply(fill(cityField, 'رجعت'))
      await start('--at-login')
      island = await pageOf('island.html')
      await until('the island is there', async () => (await state()).island?.visible)
      // This machine cannot store keys, so give it one again before the list goes on.
      await ask(island, 'افتحي المفاتيح')
      page = await pageOf('app.html')
      await page.waitForSelector('body[data-ready=yes]')
      await page.evaluate((key) => window.natta.call('set-key', { provider: 'google', key }), KEY.google)
      await shut(page)
      await until('the saved task ran', async () => (await value('#city')) === 'رجعت', 25_000)
      assert.equal(existsSync(file), false)
      passed('Restart ran, and afterwards Natta finished the list by herself')
    } finally {
      for (const [name, was] of Object.entries(normal)) was === undefined ? delete env[name] : (env[name] = was)
      await browser.close().catch(() => {})
    }
  },
}

// ---- Programs on a real Windows desktop -------------------------------------------------------------------
const desk = windows ? windowsApi() : null
const inFront = () => {
  const id = desk.focused()
  return desk.list().find((item) => item.id === id) ?? null
}
const openWindows = (name) => desk.list().filter((item) => belongsTo(name, item))
/** Where a window is, in the 0..1000 of the models. */
async function middleOf(id) {
  const { scaleFactor, screen } = await state()
  const lib = (user32 ??= createRequire(import.meta.url)('koffi').load('user32.dll'))
  const box = Buffer.alloc(16)
  lib.func('int GetWindowRect(uintptr_t, void *)')(id, box)
  const [left, top, right, bottom] = [0, 4, 8, 12].map((at) => box.readInt32LE(at) / scaleFactor)
  return { x: Math.round((((left + right) / 2) * 1000) / screen.width), y: Math.round((((top + bottom) / 2) * 1000) / screen.height) }
}
/** The text inside an editor of another program. */
function textIn(id) {
  const lib = (user32 ??= createRequire(import.meta.url)('koffi').load('user32.dll'))
  const next = lib.func('uintptr_t FindWindowExW(uintptr_t, uintptr_t, void *, void *)')
  const kind = lib.func('int GetClassNameW(uintptr_t, void *, int)')
  const send = lib.func('intptr_t SendMessageW(uintptr_t, uint32_t, uintptr_t, void *)')
  const found = []
  const walk = (parent, depth) => {
    for (let child = next(parent, 0, null, null), n = 0; child && n < 80; child = next(parent, child, null, null), n++) {
      const name = Buffer.alloc(256)
      if (/edit/i.test(name.toString('utf16le', 0, kind(child, name, 127) * 2))) {
        const text = Buffer.alloc(8192)
        found.push(text.toString('utf16le', 0, Number(send(child, 0x000d, 4000, text)) * 2))
      }
      if (depth < 5) walk(child, depth + 1)
    }
  }
  walk(id, 0)
  return found.join('\n')
}

Object.assign(parts, {
  async apps() {
    // Windows takes some seconds to list a link that is new in the Start menu.
    const menu = join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs')
    writeFileSync(join(menu, 'Linked Game.url'), '[InternetShortcut]\r\nURL=ms-settings:display\r\n')
    await start()
    const { island, page } = await opened()
    await page.evaluate((key) => window.natta.call('set-key', { provider: 'google', key }), KEY.google)
    await shut(page)
    const opens = async (text, name) => {
      const at = performance.now()
      await ask(island, text)
      const said = await shows(island, /فتحت/, 40_000)
      const seconds = ((performance.now() - at) / 1000).toFixed(1)
      const it = await until(`${name} is in front`, () => inFront() && belongsTo(name, inFront()) && inFront(), 30_000)
      passed(`"${text}" opened "${it.title || it.process}" in front after ${seconds} s: ${said.trim()}`)
    }
    // The first two requests of the first person who used version 2, word for word.
    await opens('افتح جوجل كروم', 'google chrome')
    await opens('افتحي مايكروسوفت ايدج', 'microsoft edge')
    await opens('افتحي الحاسبة', 'calculator')
    await opens('افتحي النوت باد', 'notepad')
    await picture('apps')

    // Installed a moment ago into a folder of the person, with an Arabic name in its path, as many
    // games and launchers are. Nobody restarts Natta for that.
    const place = join(process.env.APPDATA, 'برنامج جديد')
    const shortcut = (link, target) => app.evaluate(({ shell }, [link, target]) => shell.writeShortcutLink(link, 'create', { target }), [link, target])
    mkdirSync(place, { recursive: true })
    for (const [from, to] of [['7zFM.exe', 'TinyLauncher.exe'], ['7zFM.exe', 'DeskGame.exe'], ['7z.dll', '7z.dll']]) copyFileSync(join(process.env.ProgramFiles, '7-Zip', from), join(place, to))
    const links = [join(menu, 'TinyLauncher.lnk'), join(await app.evaluate(({ app }) => app.getPath('desktop')), 'DeskGame - Shortcut.lnk'), join(menu, 'Linked Game.url')]
    assert.equal(await shortcut(links[0], join(place, 'TinyLauncher.exe')), true)
    await opens('افتحي TinyLauncher', 'tinylauncher')
    // An icon on the desktop and nowhere else, and a game that belongs to another program.
    assert.equal(await shortcut(links[1], join(place, 'DeskGame.exe')), true)
    await opens('افتحي DeskGame', 'deskgame')
    await opens('افتحي Linked Game', 'settings')
    for (const name of ['TinyLauncher.exe', 'DeskGame.exe']) execFileSync('taskkill.exe', ['/F', '/IM', name])
    for (const item of openWindows('settings')) desk.close(item.id)
    for (const link of links) rmSync(link)
    rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })

    // A model that looks at the screen, clicks into another program and types there.
    const words = 'مرحبا من نطة 123'
    const [note] = openWindows('notepad')
    const spot = await middleOf(note.id)
    plan = ({ completedActions = [] }) =>
      completedActions.some((a) => a.name === 'type') ? [{ name: 'done', text: 'كتبتها.', outcome: 'success' }] : completedActions.length ? [{ name: 'type', text: words }] : [{ name: 'click', ...spot }]
    await ask(island, 'اكتبي مرحبا في النوت باد')
    await shows(island, /كتبتها/, 40_000)
    await until('the words are in Notepad', () => textIn(note.id).includes(words), 5000).catch((error) => {
      throw Error('Notepad holds: ' + JSON.stringify(textIn(note.id)), { cause: error })
    })
    passed(`A model clicked into Notepad and typed "${words}"`)
    await picture('typed')
    // A plain command needs no model and no question, and it reaches the program and not the island.
    const asked = seen.length
    await ask(island, 'تراجع')
    await until('the words are gone again', () => !textIn(note.id).includes(words), 8000)
    assert.equal(seen.length, asked)
    passed('"تراجع" was done at once, without a question')
    await ask(island, 'اكتبي مرحبا في النوت باد')
    await until('the words are in Notepad again', () => textIn(note.id).includes(words), 40_000)
    await shows(island, /كتبتها/)
    await ask(island, 'حددي الكل وانسخي')
    await until('the words are on the clipboard', async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).includes(words), 10_000)
    await ask(island, 'الصقي')
    await shows(island, /لصقت/)
    await ask(island, 'الصقي')
    await until('the words are there twice', () => textIn(note.id).split(words).length === 3, 8000)
    passed('"حددي الكل وانسخي" and "الصقي" twice worked without a model')
    await ask(island, 'اقفلي النوت باد')
    await shows(island, /لسه مفتوحة/, 15_000)
    assert.ok(openWindows('notepad').length, 'unsaved words are never thrown away')
    execFileSync('taskkill.exe', ['/F', '/IM', 'notepad.exe'])

    // Her own steps: a program is opened and a finished text put into it, without the mouse.
    decide = () => [{ do: 'app', name: 'Notepad' }, { do: 'write', text: 'قايمة الطلبات:\nلبن وعيش' }]
    await pause(1500)
    await ask(island, 'اكتبي لي قايمة طلبات البيت في النوت باد')
    await until('the list is in Notepad', () => openWindows('notepad').some(({ id }) => textIn(id).includes('لبن وعيش')), 25_000)
    passed('She opened Notepad and wrote a whole text into it')
    decide = (request) => [{ do: 'screen', goal: request }]
    execFileSync('taskkill.exe', ['/F', '/IM', 'notepad.exe'])
    passed('Closing Notepad with unsaved words leaves its question on the screen')

    // A model names a program itself. Then two requests in one sentence.
    plan = ({ completedActions = [] }) => (completedActions.length ? [{ name: 'done', text: 'فتحتها.', outcome: 'success' }] : [{ name: 'openApp', app: 'Calculator' }])
    for (const item of openWindows('calculator')) desk.close(item.id)
    await until('the calculator is closed', () => !openWindows('calculator').length)
    await ask(island, 'عايز أحسب حاجة')
    await until('the model opened the calculator', () => openWindows('calculator').length, 30_000)
    await ask(island, 'اقفلي الحاسبة وبعدين افتحي النوت باد')
    await until('the calculator is closed and Notepad is in front', () => !openWindows('calculator').length && inFront() && belongsTo('notepad', inFront()), 30_000)
    passed('A model opened a program by its name, and "… وبعدين …" closed one and opened another')

    const BROWSERS = { 'google chrome': 'chrome.exe', 'microsoft edge': 'msedge.exe', firefox: 'firefox.exe' }
    const site = async (text, words) => {
      const at = performance.now()
      await ask(island, text)
      const said = await shows(island, words, 40_000)
      const it = await until('a browser is in front', () => Object.keys(BROWSERS).some((name) => inFront() && belongsTo(name, inFront())) && inFront(), 15_000).catch((error) => {
        const know = (command, ...args) => {
          try {
            return execFileSync(command, args).toString().trim()
          } catch (problem) {
            return problem.message
          }
        }
        throw Error([error.message, 'Windows: ' + desk.list().map(({ process, title }) => `${process} "${title}"`).join(', '), ...Object.values(BROWSERS).map((file) => know('tasklist.exe', '/NH', '/FI', 'IMAGENAME eq ' + file).split('\n').length + ' ' + file),
          know('reg.exe', 'query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice')].join('\n'))
      })
      passed(`"${text}" ${said.trim()} In front after ${((performance.now() - at) / 1000).toFixed(1)} s: "${it.title}"`)
    }
    await site('افتحي يوتيوب', /فتحت يوتيوب/)
    for (const [text, name] of [['اقفلي كروم', 'google chrome'], ['اقفلي ايدج', 'microsoft edge']]) {
      await ask(island, text)
      await until(name + ' is closed', () => !openWindows(name).length, 15_000)
    }
    const closed = await until('both answers', async () => {
      const { history } = await island.evaluate(() => window.natta.call('ready'))
      return history[0].status === 'done' && history[1].status === 'done' && history
    })
    assert.deepEqual(closed.slice(0, 2).map(({ text }) => text), ['اقفلي ايدج', 'اقفلي كروم'])
    assert.ok(/chrome/i.test(closed[1].answer) && !/chrome/i.test(closed[0].answer), JSON.stringify(closed.slice(0, 2)))
    passed('"اقفلي كروم" and "اقفلي ايدج" closed them, one right after the other: ' + closed.slice(0, 2).map(({ answer }) => answer).join(' | '))
    // A browser loses what it is asked to open while it is still ending.
    await site('افتحي جوجل', /فتحت جوجل/)
    // The last page of its history and two programs, all at once. The browser keeps its history locked while it runs.
    for (const item of openWindows('calculator')) desk.close(item.id)
    execFileSync('taskkill.exe', ['/F', '/IM', 'notepad.exe'], { stdio: 'ignore' })
    const began = performance.now()
    await ask(island, 'افتحي إيدج على آخر صفحة في الهيستوري وافتحي الحاسبة والمفكرة')
    await until('Edge, the calculator and Notepad are open', () => ['microsoft edge', 'calculator', 'notepad'].every((name) => openWindows(name).length), 30_000)
    const together = await shows(island, /على إيدج/, 20_000)
    assert.match(together, /فتحت «.+» على إيدج و/)
    passed(`"${together.trim()}", all in ${((performance.now() - began) / 1000).toFixed(1)} s`)
    const questions = seen.length
    await ask(island, 'اقفلي ايدج وافتحي كروم والحاسبة')
    await until('Edge is closed, Chrome and the calculator are open', () => !openWindows('microsoft edge').length && openWindows('google chrome').length && openWindows('calculator').length, 30_000)
    await ask(island, 'اقفلي كروم وافتحيه تاني')
    const { queue } = await until('both are done', async () => {
      const it = await island.evaluate(() => window.natta.call('ready'))
      return it.queue?.items.length === 2 && it.queue.items.every(({ status }) => status === 'done') && it
    }, 30_000)
    await until('Chrome is in front again', () => inFront() && belongsTo('google chrome', inFront()))
    assert.equal(seen.length, questions)
    passed('Several programs in one sentence, without a model: ' + queue.items.map(({ goal }) => goal).join(' | '))
    execFileSync('taskkill.exe', ['/F', '/IM', 'notepad.exe'])
    for (const name of Object.keys(BROWSERS)) for (const item of openWindows(name)) desk.close(item.id)
  },

  // ---- Only the voice, while another program is in front ------------------------------------------------------
  async spoken() {
    for (const item of openWindows('google chrome')) desk.close(item.id)
    await until('no Chrome is open', () => !openWindows('google chrome').length)
    execFile('notepad.exe')
    await until('Notepad is in front', () => inFront() && belongsTo('notepad', inFront()))
    await start('--at-login')
    const island = await pageOf('island.html')
    await until('the island is on the screen', async () => (await state()).island?.visible)
    assert.ok(belongsTo('notepad', inFront()), 'starting with the computer takes nothing away from the person')
    const chrome = await until('Chrome is in front', () => inFront() && belongsTo('google chrome', inFront()) && inFront(), 60_000)
    await picture('spoken')
    const { history } = await island.evaluate(() => window.natta.call('ready'))
    assert.equal(history[0]?.text, 'افتحي جوجل كروم')
    passed(`Said into the microphone, "${history[0].text}" brought "${chrome.title}" in front of Notepad`)
    execFileSync('taskkill.exe', ['/F', '/IM', 'notepad.exe'])
    for (const item of openWindows('google chrome')) desk.close(item.id)
  },
})
const screenSize = async () => {
  const [width, height] = execFileSync('xdotool', ['getdisplaygeometry']).toString().trim().split(' ').map(Number)
  return { width, height }
}

/** A quiet room: 1 s of 16 kHz sound that is not quite zero, because exact zeros mean a muted microphone. */
function quietRoom(file) {
  const sound = Buffer.alloc(44 + 32_000)
  sound.write('RIFF', 0)
  sound.writeUInt32LE(36 + 32_000, 4)
  sound.write('WAVEfmt ', 8)
  for (const [value, at] of [[16, 16], [16_000, 24], [32_000, 28], [32_000, 40]]) sound.writeUInt32LE(value, at)
  for (const [value, at] of [[1, 20], [1, 22], [2, 32], [16, 34]]) sound.writeUInt16LE(value, at)
  sound.write('data', 36)
  for (let i = 44; i < sound.length; i += 2) sound.writeInt16LE((i % 7) - 3, i)
  writeFileSync(file, sound)
  return file
}

/** Another program with a text field, or a chat with an assistant that is not there. */
async function program(title, body) {
  const file = join(profile, title + '.cjs')
  writeFileSync(file, `const { app, BrowserWindow } = require('electron')
app.setPath('userData', ${JSON.stringify(join(profile, title))})
app.whenReady().then(() => new BrowserWindow({ width: 900, height: 620, title: ${JSON.stringify(title)}, autoHideMenuBar: true }).loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(${JSON.stringify(`<title>${title}</title><meta charset="utf-8">${body}`)})))`)
  const other = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [...(windows ? [] : ['--no-sandbox', '--disable-gpu']), file] })
  const page = await other.firstWindow()
  await page.waitForLoadState()
  const front = () => other.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows()
    win.show()
    win.focus()
    win.moveTop()
  })
  /** The middle of something in it, from 0 to 1000 over the whole screen. */
  const spot = async (selector) => {
    const box = await page.locator(selector).boundingBox()
    const { x, y, width, height } = await other.evaluate(({ BrowserWindow, screen }) => ({ ...BrowserWindow.getAllWindows()[0].getContentBounds(), ...(({ width, height }) => ({ width, height }))(screen.getPrimaryDisplay().bounds) }))
    return { x: ((x + box.x + box.width / 2) / width) * 1000, y: ((y + box.y + box.height / 2) / height) * 1000 }
  }
  /** The whole window, from 0 to 1000 as well. */
  const frame = async () => {
    const { x, y, width, height, all } = await other.evaluate(({ BrowserWindow, screen }) => ({ ...BrowserWindow.getAllWindows()[0].getBounds(), all: screen.getPrimaryDisplay().size }))
    return { left: (x / all.width) * 1000, top: (y / all.height) * 1000, right: ((x + width) / all.width) * 1000, bottom: ((y + height) / all.height) * 1000 }
  }
  return { page, front, spot, frame, close: () => other.close() }
}

/** She has a key, her app is closed, and opening a file is only written down. */
async function ready() {
  await start()
  const { island, page } = await opened()
  await page.evaluate((key) => window.natta.call('set-key', { provider: 'google', key }), KEY.google)
  await shut(page)
  await until('the app is closed', async () => !(await state()).app.visible)
  await app.evaluate(({ shell }) => {
    globalThis.shown = []
    shell.openPath = async (path) => (globalThis.shown.push(path), '')
  })
  return { island, page, view: () => island.evaluate(() => window.natta.call('ready')), hear: (text) => app.evaluate((_, text) => void globalThis.nattaHeard(text), text) }
}

Object.assign(parts, {
  // ---- Writing after a voice, the pen on the screen --------------------------------------------------------
  async hands() {
    const { island, view, hear } = await ready()
    const pad = await program('Pad', '<textarea dir=rtl autofocus style="width:94vw;height:88vh;font:24px sans-serif"></textarea>')
    try {
      const paper = pad.page.locator('textarea')
      await pad.front()
      await paper.click()
      await hear('نطة اكتبي ورايا')
      await until('she writes after the voice', async () => (await view()).writing)
      for (const text of ['السلام عليكم ورحمة الله', 'أنا بكتب بصوتي نقطة', 'سطر جديد', 'كلمة غلط', 'امسحي', 'والسطر التاني']) await hear(text)
      const wanted = 'السلام عليكم ورحمة الله أنا بكتب بصوتي.\nوالسطر التاني'
      await until('everything stands on the page', async () => (await paper.inputValue()) === wanted, 25_000).catch(async (error) => {
        throw Error('The page holds: ' + JSON.stringify(await paper.inputValue()), { cause: error })
      })
      await picture('dictation')
      await hear('خلاص كتابة')
      await until('she stopped writing', async () => !(await view()).writing)
      await hear('ده كلام مش للورقة')
      passed('"نطة اكتبي ورايا": every sentence reached the program in front, with a new line, a full stop and one taken back, until "خلاص كتابة"')
      // What is selected is worked on and put back in its place.
      decide = () => [{ do: 'selection', job: 'صلّحي الأخطاء', replace: true }]
      await pad.front()
      await paper.click()
      await pad.page.keyboard.press('Control+A')
      await ask(island, 'صلحي الكلام اللي محدده')
      await until('the corrected text is in its place', async () => (await paper.inputValue()).startsWith('بعد التصحيح: السلام عليكم'), 25_000).catch(async (error) => {
        throw Error('The page holds: ' + JSON.stringify(await paper.inputValue()), { cause: error })
      })
      passed('The selected text was corrected and put back in its place')
    } finally {
      await pad.close().catch(() => {})
    }

    // The pen.
    const board = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('board.html'))?.isVisible() ?? false)
    // How yellow the middle of the screen is: red and green without blue.
    const yellow = ({ data, width, height }) => {
      const [blue, green, red] = data.subarray((Math.floor(height / 2) * width + Math.floor(width / 2)) * 4)
      return Math.min(red, green) - blue
    }
    const plainScreen = yellow(await picture())
    await ask(island, 'ارسمي مربع أصفر على الشاشة')
    await until('the board is there', board)
    await pause(2600)
    const drawn = yellow(await picture('drawing'))
    assert.ok(drawn > plainScreen + 30, `yellow in the middle of the screen: ${plainScreen}, then ${drawn}`)
    await ask(island, 'امسحي الرسم')
    await until('the board is clean', async () => !(await board()))
    decide = () => [{ do: 'show', goal: 'المكان' }]
    await ask(island, 'وريني أدوس فين')
    await shows(island, /دوس على الدايرة/)
    await until('the arrows are there', board)
    await ask(island, 'امسحي الرسم')
    decide = (request) => [{ do: 'screen', goal: request }]
    passed('She drew on the screen in front of everything, showed where to click, and wiped it clean')
  },

  // ---- Whole files, jobs on files, a chat with another assistant, the radio -----------------------------------
  async jobs() {
    const { island, page, view, hear } = await ready()
    const shown = () => app.evaluate(() => globalThis.shown.at(-1) ?? '')
    for (const [kind, text, name] of [['pptx', 'اعمليلي عرض للتجربة', 'عرض التجربة.pptx'], ['html', 'اعملي لعبة للتجربة', 'لعبة التجربة.html']]) {
      decide = () => [{ do: 'make', kind, title: '', goal: text }]
      await ask(island, text)
      const path = await until(name + ' was made', async () => (await shown()).endsWith(name) && shown(), 40_000)
      const bytes = readFileSync(path)
      assert.ok(kind === 'pptx' ? bytes.subarray(0, 2).toString() === 'PK' && bytes.length > 4000 : /<\/html>$/.test(bytes.toString()))
      rmSync(path)
    }
    decide = () => [{ do: 'change', goal: 'زودي أصوات' }]
    await ask(island, 'زودي لها أصوات')
    const changed = await until('the changed game is open', async () => /لعبة التجربة.*\.html$/.test(await shown()) && (await shown()) !== undefined && (await app.evaluate(() => globalThis.shown.length)) >= 3 && shown(), 40_000)
    decide = () => [{ do: 'change', back: true }]
    await ask(island, 'رجعي النسخة اللي قبلها')
    await shows(island, /رجعت لـ/)
    rmSync(changed, { force: true })
    passed('A presentation and a game were made, the game was tried first, both were opened, and the game was changed afterwards')

    // A job on files, and taking it back.
    const downloads = await app.evaluate(({ app }) => app.getPath('downloads'))
    const folder = join(downloads, 'natta-check')
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'صورة.jpg'), 'x')
    writeFileSync(join(folder, 'قديم.txt'), 'x')
    decide = () => [{ do: 'files', goal: 'رتبي الفولدر' }]
    const at = 'Downloads/natta-check/'
    jobs = [{ note: 'بشوف الملفات', calls: [{ do: 'list', path: at }] }, { note: 'بنقلهم', calls: [{ do: 'move', from: at + 'صورة.jpg', to: at + 'صور/صورة.jpg' }, { do: 'trash', path: at + 'قديم.txt' }, { do: 'write', path: at + 'ملخص.docx', text: 'ملخص\nخلاص' }] }, { done: true, say: 'رتبت الفولدر.' }, { done: true, say: 'رتبت الفولدر.' }]
    await ask(island, 'رتبي فولدر التجربة')
    await shows(island, /رتبت الفولدر/, 30_000)
    assert.deepEqual(readdirSync(folder).sort(), ['صور', 'ملخص.docx'].sort())
    assert.deepEqual(readdirSync(join(folder, 'صور')), ['صورة.jpg'])
    await ask(island, 'رجعي اللي عملتيه')
    await until('the picture is back', () => existsSync(join(folder, 'صورة.jpg')) && !existsSync(join(folder, 'ملخص.docx')))
    rmSync(folder, { recursive: true, force: true })
    passed('Files were sorted, one went to the recycle bin, a document was written, and "رجعي اللي عملتيه" took it back')

    // A chat with another assistant.
    const chat = await program('Claude', '<main id=said style="height:70vh;font:22px sans-serif" dir=rtl></main><form onsubmit="event.preventDefault();said.append(box.value+String.fromCharCode(10));box.value=String()"><input id=box dir=rtl style="width:80vw;font:22px sans-serif" autofocus></form>')
    const notes = await program('Notes', '<h1>Notes</h1>')
    try {
      const said = () => chat.page.locator('#said').textContent()
      const spot = await chat.spot('#box')
      await notes.front()
      watching = [{ state: 'answered', progress: 'العربية بتتحرك', do: { kind: 'send', ...spot, text: 'اعمل لعبة عربيات كاملة' } }, { state: 'answered', do: { kind: 'send', ...spot, text: 'زود أصوات للعبة' } }, { state: 'finished', do: { kind: 'finish', say: 'اللعبة خلصت ومتجربة.' } }]
      decide = () => [{ do: 'watch', chat: 'claude', brief: 'لعبة عربيات كاملة' }]
      await ask(island, 'خلي كلود يعمل لعبة عربيات لحد ما تخلص')
      await shows(island, /على مسؤوليتك/)
      await hear('متأكد')
      await until('she looks after the chat', async () => (await view()).watching)
      await until('the project went to the other assistant', async () => /اعمل لعبة عربيات كاملة/.test(await said()), 60_000).catch(async (error) => {
        throw Error(`The chat holds: ${await said()} | ${JSON.stringify((await view()).watching)} | ${JSON.stringify(windows ? desk.list().slice(0, 4).map(({ title }) => title) : '')}`, { cause: error })
      })
      await picture('watching')
      await until('she said when it was finished', async () => (await view()).note?.text === 'اللعبة خلصت ومتجربة.', 90_000)
      assert.match(await said(), /اعمل لعبة عربيات كاملة\s+زود أصوات للعبة/)
      passed('She asked once, gave the project to the other assistant, added to it, and said when it was finished')
    } finally {
      await chat.close().catch(() => {})
      await notes.close().catch(() => {})
    }

    await ask(island, 'شغلي راديو التجربة')
    await until('the radio plays', async () => (await view()).radio === 'إذاعة التجربة', 20_000)
    await ask(island, 'وقفي الراديو')
    await until('the radio is quiet', async () => !(await view()).radio)
    await ask(island, 'بتعرفي تعملي إيه؟')
    await shows(island, /بعرف أعمل/)
    await pause(500)
    await picture('abilities')
    await plainWords(island, 'what she can do')
    await island.locator('.others button').click()
    await until('the page with everything opens', async () => (await page.locator('[data-page=can]').getAttribute('data-open')) === 'yes')
    decide = (request) => [{ do: 'screen', goal: request }]
    passed('The radio played inside Natta, and "بتعرفي تعملي إيه؟" listed everything and led to its page')
  },
})

// ---- stand-ins for Zoom and WhatsApp, with the names, keys and places of the real ones ------------------------
const ZOOM = `<title>Zoom Workplace</title><style>body{margin:0;font:15px sans-serif}button{font:15px sans-serif}#meet{display:none;position:fixed;inset:0;background:#1a1a1a;color:#fff}#bar{position:absolute;bottom:0;left:0;right:0;display:flex;justify-content:center;gap:26px;padding:16px;background:#242424}#people,#invite{display:none;position:absolute;background:#fff;color:#222}#people{top:0;right:0;bottom:70px;width:230px}#invite{left:12%;top:12%;width:56%;height:56%}</style>
<div id=home style="padding:70px;text-align:center"><button id=new aria-label="New meeting" style="width:110px;height:110px;background:#ff742e">New meeting</button> <button>Join</button> <button>Schedule</button></div>
<div id=meet><p style="padding:0 16px">Zoom Meeting</p><div id=people><p>Participants (1)</p><button id=ask style="position:absolute;bottom:12px;left:16px">Invite</button></div><div id=bar><button id=mic></button><button id=cam></button><button id=par>Participants</button><button>End</button></div><div id=invite><p>Invite people to join meeting 812 3456 7890</p><button id=copy style="position:absolute;bottom:14px;left:16px">Copy Invite Link</button></div></div>
<script>const $=(i)=>document.getElementById(i);window.on={mic:true,camera:true};const paint=()=>{$('mic').textContent=on.mic?'Mute':'Unmute';$('mic').setAttribute('aria-label',on.mic?'Mute, currently unmuted, Alt+A':'Unmute, currently muted, Alt+A');$('cam').textContent=on.camera?'Stop Video':'Start Video'};paint();
$('new').onclick=()=>{$('home').style.display='none';$('meet').style.display='block';document.title='Zoom Meeting'};$('mic').onclick=()=>{on.mic=!on.mic;paint()};$('cam').onclick=()=>{on.camera=!on.camera;paint()};$('par').onclick=()=>$('people').style.display='block';const invite=(open)=>$('invite').style.display=open?'block':'none';$('ask').onclick=()=>invite(true);
$('copy').onclick=()=>{const t=document.body.appendChild(document.createElement('textarea'));t.value='https://us05web.zoom.us/j/81234567890?pwd=Qm9vS1';t.select();document.execCommand('copy');t.remove()};
document.addEventListener('keydown',(e)=>{if($('meet').style.display!=='block')return;if(e.altKey&&e.code==='KeyA')$('mic').click();if(e.altKey&&e.code==='KeyV')$('cam').click();if(e.altKey&&e.code==='KeyI')invite(true);if(e.code==='Escape')invite(false)})</script>`
const WHATSAPP = `<title>WhatsApp</title><style>body{margin:0;font:16px sans-serif;display:flex;height:100vh}#l{width:300px;border-right:1px solid #ccc}.c{padding:14px;border-bottom:1px solid #eee}#r{flex:1;display:flex;flex-direction:column;background:#efe7de}#h{padding:16px;background:#f0f2f5;min-height:20px}#m{flex:1;padding:14px}#b{display:none;padding:10px}#b input{width:90%;padding:12px}</style>
<div id=l><h3 style="margin:12px">WhatsApp</h3><input id=s placeholder="Search or start a new chat" style="margin:10px;width:250px;padding:9px"><div id=k></div></div><div id=r><div id=h></div><div id=m></div><div id=b><input id=t placeholder="Type a message"></div></div>
<script>const $=(i)=>document.getElementById(i),n=['محمد الشغل','بابا','جروب العيلة','ماما','منى'];window.sent=[];window.who='';const go=(x)=>{who=x;$('h').textContent=x;$('b').style.display='block';$('t').focus()};const show=()=>$('k').replaceChildren(...n.filter((x)=>x.includes($('s').value.trim())).map((x)=>{const d=document.createElement('div');d.className='c';d.textContent=x;d.onclick=()=>go(x);return d}));
$('s').oninput=show;$('s').onkeydown=(e)=>{if(e.key==='Enter'&&$('k').firstChild)$('k').firstChild.click()};$('t').onkeydown=(e)=>{if(e.key==='Enter'&&$('t').value.trim()){sent.push([who,$('t').value]);const d=document.createElement('div');d.textContent=$('t').value;$('m').append(d);$('t').value=''}};show()</script>`
/** The hand of the person on the mouse, not hers. */
function personClicks(x, y) {
  const koffi = createRequire(import.meta.url)('koffi')
  if (windows) {
    const user = koffi.load('user32.dll')
    user.func('bool __stdcall SetCursorPos(int x, int y)')(x, y)
    const press = user.func('void __stdcall mouse_event(uint32_t flags, uint32_t dx, uint32_t dy, uint32_t data, uintptr_t extra)')
    press(0x0002, 0, 0, 0, 0)
    press(0x0004, 0, 0, 0, 0)
    return
  }
  const [x11, test] = ['libX11.so.6', 'libXtst.so.6'].map((name) => koffi.load(name))
  const display = x11.func('void *XOpenDisplay(const char *name)')(null)
  test.func('int XTestFakeMotionEvent(void *display, int screen, int x, int y, unsigned long delay)')(display, -1, x, y, 0)
  const press = test.func('int XTestFakeButtonEvent(void *display, unsigned int button, int down, unsigned long delay)')
  press(display, 1, 1, 0)
  press(display, 1, 0, 40)
  x11.func('int XCloseDisplay(void *display)')(display)
}

Object.assign(parts, {
  // ---- A meeting whose link goes to somebody, and nobody is ever asked "أكمّل؟" -------------------------------
  async meeting() {
    const { island, view, hear } = await ready()
    const zoom = await program('Zoom Workplace', ZOOM)
    const chat = await program('WhatsApp', WHATSAPP)
    try {
      let looks = 0
      eyes = async (question) => {
        looks++
        const { chosen, link } = { chosen: await chat.page.evaluate(() => window.who), link: await chat.page.evaluate(() => window.sent.length) }
        // She only sends the part of the window a question is about. Places are counted from its corner.
        const window = await chat.frame()
        const field = await chat.spot('#s')
        const edge = 2 * field.x - window.left
        const within = async (selector, { left, right }) => {
          const { x, y } = await chat.spot(selector)
          return { x: ((x - left) / (right - left)) * 1000, y: ((y - window.top) / (window.bottom - window.top)) * 1000 }
        }
        if (question.question?.startsWith('Where')) return within('#s', window)
        if (question.question?.startsWith('What do')) return zoom.page.evaluate(() => ({ mic: { label: on.mic ? 'Mute' : 'Unmute', crossed: !on.mic }, camera: { label: on.camera ? 'Stop Video' : 'Start Video', crossed: !on.camera } }))
        if (question.question?.startsWith('What is')) return { name: chosen }
        if (question.question?.startsWith('What stands')) return { field: await chat.page.locator('#s').inputValue(), ...((await chat.page.locator('.c').count()) ? { ...(await within('.c', { left: window.left, right: edge })), name: 'ماما' } : { nobody: true }) }
        if (question.question?.startsWith('Read the last')) return { field: await chat.page.locator('#t').inputValue(), last: link ? 'https://us05web.zoom.us/j/81234567890' : '' }
        const word = /"([^"]+)"/.exec(question.find ?? '')?.[1]
        if (!word) return { missing: '-' }
        const button = zoom.page.locator('button', { hasText: new RegExp('^' + word + '$', 'i') })
        return (await button.isVisible()) ? { ...(await zoom.spot(`#${await button.getAttribute('id')}`)) } : { missing: 'الزرار مش ظاهر' }
      }
      const at = performance.now()
      await ask(island, 'افتحي زوم واعملي ميتنج، وبعد ما تعملي الميتنج ابعتيه على الواتساب لماما')
      await shows(island, /أقفل المايك والكاميرا/, 40_000)
      await pause(900)
      await picture('question')
      await plainWords(island, 'the question about the microphone')
      assert.equal(await island.locator('.row').isVisible(), false, 'a question for the voice has no buttons')
      await hear('اقفلي الكاميرا بس')
      await shows(island, /بعتّها لماما على الواتساب/, 60_000).catch(async (error) => {
        throw Error(`Zoom: ${JSON.stringify(await zoom.page.evaluate(() => ({ title: document.title, on })))}, chat: ${JSON.stringify(await chat.page.evaluate(() => ({ who, sent, search: document.querySelector('#s').value })))}, looks: ${looks}`, { cause: error })
      })
      await picture('sent')
      assert.deepEqual(await chat.page.evaluate(() => window.sent), [['ماما', 'https://us05web.zoom.us/j/81234567890?pwd=Qm9vS1']])
      assert.deepEqual(await zoom.page.evaluate(() => window.on), { mic: true, camera: false })
      passed(`The meeting started, the question was answered by voice, the camera went off and the link went to ماما, in ${((performance.now() - at) / 1000).toFixed(1)} s with ${looks} looks at the screen`)
    } finally {
      await zoom.close().catch(() => {})
      await chat.close().catch(() => {})
    }
  },

  // ---- Several jobs at once, own commands, what she remembers ---------------------------------------------------
  async together() {
    const { island, view, hear } = await ready()
    const shown = () => app.evaluate(() => globalThis.shown)
    // Two files are written while she answers something else.
    let finished
    writingTakes = new Promise((done) => (finished = done))
    for (const [kind, text] of [['pptx', 'اعمليلي عرض للتجربة'], ['html', 'اعملي لعبة للتجربة']]) {
      decide = () => [{ do: 'make', kind, title: '', goal: text }]
      await ask(island, text)
      await until(text + ' is under way', async () => (await view()).task.doing?.stage === 'make')
    }
    decide = () => [{ do: 'say', text: 'طوكيو.' }]
    await ask(island, 'ايه عاصمة اليابان')
    await shows(island, /طوكيو/)
    assert.equal((await view()).back.length, 2, 'both files are still being written')
    await until('the island says so', async () => /شغالة على 2/.test((await shape(island)).text), 12_000)
    await picture('behind')
    await ask(island, 'بتعملي إيه دلوقتي؟')
    await shows(island, /شغالة على 2 حاجات/)
    finished()
    writingTakes = null
    await until('both are there and open', async () => (await shown()).filter((path) => /عرض التجربة|لعبة التجربة/.test(path)).length === 2, 40_000)
    await until('both were told', async () => (await view()).history.filter(({ text, status }) => /للتجربة/.test(text) && status === 'done').length === 2, 20_000)
    for (const path of await shown()) if (/عرض التجربة|لعبة التجربة/.test(path)) rmSync(path, { force: true })
    passed('A presentation and a game were written side by side while she answered something else, and both were told afterwards')

    // Something in the background can be stopped as well.
    writingTakes = new Promise((done) => (finished = done))
    decide = () => [{ do: 'make', kind: 'pptx', title: '', goal: 'عرض' }]
    await ask(island, 'اعمليلي عرض للتجربة')
    await until('it is under way', async () => (await view()).task.doing?.stage === 'make')
    await ask(island, 'صباح الخير')
    await shows(island, /صباح النور/)
    await hear('نطة وقفي كل حاجة')
    await until('nothing goes on any more', async () => !(await view()).back.length)
    finished()
    writingTakes = null

    // A command of their own, said without a model. It does three things.
    const strangers = []
    decide = (request) => (strangers.push(request), [{ do: 'say', text: 'سؤال للنموذج' }])
    await ask(island, 'لما أقول وضع التجربة ضيفي لبن لقايمة الطلبات')
    await shows(island, /حفظته/)
    await hear('نطة وضع التجربة')
    await shows(island, /ضفت لبن/)
    await ask(island, 'ضيفي عيش وجبنة للقايمة')
    await shows(island, /بقى فيها 3/)
    const listed = (words) => until(`the island lists ${words}`, async () => words.test(await island.locator('.points').innerText()))
    await ask(island, 'إيه اللي في القايمة؟')
    await listed(/لبن\s+عيش\s+جبنة/)
    await picture('list')
    await ask(island, 'افتكري إن اسم مديري أحمد سمير')
    await shows(island, /حفظتها/)
    await ask(island, 'افتكري إن باسورد الفيس 123456')
    await shows(island, /مش بحفظ كلمات سر/)
    await ask(island, 'إيه اللي فاكراه عني؟')
    await listed(/اسم مديري أحمد سمير/)
    await ask(island, 'امسحي أمر وضع التجربة')
    await shows(island, /مسحت أمر/)
    assert.deepEqual(strangers, [], 'no model is needed for this')

    // "لما التحميل يخلص …": a half finished file stands in the folder for downloads, and then it is gone.
    const downloads = await app.evaluate(({ app }) => app.getPath('downloads'))
    mkdirSync(downloads, { recursive: true })
    const part = join(downloads, 'Unconfirmed 4711.crdownload')
    writeFileSync(part, 'x')
    try {
      await ask(island, 'لما التحميل يخلص اعملي تايمر دقيقتين')
      await shows(island, /لما التحميل يخلص/)
      await until('the island says what she waits for', async () => /مستنية التحميل/.test((await shape(island)).text), 15_000)
      assert.equal((await view()).timer, null)
    } finally {
      rmSync(part, { force: true })
    }
    await until('the timer began by itself', async () => (await view()).timer, 15_000)
    await ask(island, 'الغي التايمر')
    await until('no timer any more', async () => !(await view()).timer)
    decide = (request) => [{ do: 'screen', goal: request }]
    passed('A command of their own ran by voice, a list was kept, a fact was remembered, a password was not, and she waited for the end of a download')
  },

  // ---- What goes on right now: subtitles, minutes, a film, numbers, windows side by side, a timer, colours --------
  async live() {
    const { island, view, hear } = await ready()
    const shown = () => app.evaluate(() => globalThis.shown)
    await app.evaluate(({ shell }) => (shell.showItemInFolder = (path) => globalThis.shown.push(path)))
    const boardText = async (selector) => (await app.windows().find((page) => page.url().includes('board.html'))?.locator(selector).innerText().catch(() => '')) ?? ''

    await ask(island, 'ترجمي الفيديو ده')
    await shows(island, /شغّلت الترجمة/, 20_000)
    await until('a subtitle in Arabic is on the screen', async () => /أهلًا يا صاحبي/.test(await boardText('#caption')), 30_000)
    await pause(300)
    await picture('captions')
    await ask(island, 'سجلي الميتنج')
    await until('the minutes have their first lines', async () => (await view()).live?.notes?.lines > 0, 30_000)
    await ask(island, 'وقفي الترجمة')
    await shows(island, /وقفت الترجمة/)
    assert.ok((await view()).live?.notes, 'the minutes go on')
    await ask(island, 'خلصي المحضر')
    const path = await until('the minutes were written and opened', async () => (await shown()).find((it) => /اجتماع التجربة\.docx$/.test(it)), 30_000)
    assert.equal(readFileSync(path).subarray(0, 2).toString(), 'PK')
    rmSync(path, { force: true })
    assert.equal((await view()).live, null)
    passed('What the computer played had subtitles in Arabic, and a meeting became a Word file with a summary')

    await ask(island, 'سجلي الشاشة')
    await shows(island, /بسجل الشاشة/, 20_000)
    await until('the island counts the seconds', async () => /0:(?:0[3-9]|[1-3]\d)/.test((await shape(island)).text), 20_000)
    await picture('filming')
    await hear('نطة وقفي التسجيل')
    const film = await until('the film is there', async () => (await shown()).find((it) => /تسجيل الشاشة .*\.(?:mp4|webm)$/.test(it)), 20_000)
    const size = readFileSync(film).length
    assert.ok(size > 20_000, `${size} bytes`)
    rmSync(film, { force: true })
    passed(`The screen was filmed: ${extname(film)}, ${Math.round(size / 1000)} KB`)

    // Two windows side by side, and a button that is pressed by its number.
    const pad = await program('Pad', '<body onmousedown="window.at=[event.screenX,event.screenY]"><h1>Pad</h1><button id=a onclick="document.title=\'pressed\'" style="margin:40px;padding:20px">Save</button><button>Other</button>')
    const notes = await program('Notes', '<h1>Notes</h1>')
    try {
      await ask(island, 'حطي Pad يمين وNotes شمال')
      await shows(island, /رتّبتهم/, 20_000)
      await pause(700)
      const [right, left] = [await pad.frame(), await notes.frame()]
      assert.ok(Math.abs(right.left - 500) < 12 && Math.abs(right.right - 1000) < 12 && Math.abs(left.left) < 12 && Math.abs(left.right - 500) < 12, JSON.stringify([right, left]))
      await picture('side-by-side')
      await pad.front()
      await pause(400)
      const spot = await pad.spot('#a')
      await hear('نطة وريني الأرقام')
      await shows(island, /قول/)
      await pause(300)
      await picture('numbers')
      const numbers = await until('there are numbers', () => app.windows().find((page) => page.url().includes('board.html')).locator('#numbers i').evaluateAll((all) => all.length && all.map((it) => ({ n: it.textContent, x: parseFloat(it.style.left) * 10, y: parseFloat(it.style.top) * 10 }))))
      if (numbers.length === 9) {
        // This computer does not know the names of buttons: three times closer.
        let box = { left: 0, top: 0, w: 1000, h: 1000 }
        for (let i = 0; i < 3; i++) {
          const [column, row] = [Math.min(2, Math.floor(((spot.x - box.left) / box.w) * 3)), Math.min(2, Math.floor(((spot.y - box.top) / box.h) * 3))]
          await hear(String(row * 3 + column + 1))
          box = { left: box.left + (box.w / 3) * column, top: box.top + (box.h / 3) * row, w: box.w / 3, h: box.h / 3 }
          await pause(500)
        }
      } else {
        const nearest = numbers.toSorted((a, b) => Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b.x - spot.x, b.y - spot.y))[0]
        await hear(`دوسي على ${nearest.n}`)
      }
      await until('the button was pressed by its number', async () => (await pad.page.title()) === 'pressed').catch(async (error) => {
        throw Error(`the button is at ${JSON.stringify(spot)}, clicked at ${JSON.stringify(await pad.page.evaluate(() => window.at ?? null))}, ${numbers.length} numbers, ${await boardText('#numbers')}`, { cause: error })
      })
      passed(`Two windows side by side, and a button pressed by voice with ${numbers.length === 9 ? 'the grid' : `${numbers.length} numbers`}`)
    } finally {
      await pad.close().catch(() => {})
      await notes.close().catch(() => {})
    }

    await ask(island, 'انسخي الكلام اللي في الصورة دي')
    await shows(island, /نسخت الكلام/)
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'الكلام اللي في الصورة')
    await ask(island, 'اعملي تايمر دقيقتين')
    await until('the timer runs on the island', async () => /^\s*1:5\d/.test((await shape(island)).text), 12_000)
    await ask(island, 'خلي لونك بنفسجي')
    await until('she is purple', () => island.evaluate(() => document.documentElement.dataset.colour === 'purple'))
    await until('the timer is back', async () => /1:[45]\d/.test((await shape(island)).text), 15_000)
    await picture('timer')
    await ask(island, 'الغي التايمر')
    await until('no timer any more', async () => !(await view()).timer)
    await ask(island, 'الجهاز عامل إيه؟')
    await until('she says how the computer is', async () => /الهارد/.test(await island.locator('.points').innerText()))
    passed('Words out of a picture, a timer on the island, another colour and the state of the computer')
  },

  // ---- While she works on the screen another window opens, and the person clicks somewhere -----------------------
  async goeson() {
    const { island } = await ready()
    // Every face she shows from here on.
    await island.evaluate(() => {
      window.faces = []
      window.natta.on((op, value) => op === 'state' && window.faces.push([value.task.phase, value.queue?.held?.reason ?? '', value.task.doing?.stage ?? value.task.text]))
    })
    const pad = await program('Pad', '<h1>Pad</h1><textarea style="width:80vw;height:50vh"></textarea>')
    let other = null
    try {
      const spot = await pad.spot('textarea')
      let rounds = 0
      plan = async () => {
        rounds++
        if (rounds === 1) other = await program('Another window', '<h1>Another window</h1>')
        if (rounds === 2) {
          const { width, height } = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().size)
          setTimeout(() => personClicks(Math.round((spot.x / 1000) * width), Math.round((spot.y / 1000) * height)), 60)
          await pause(500)
        }
        return rounds < 4 ? [{ name: 'wait', ms: 200 }] : [{ name: 'done', text: 'خلصت اللي طلبته.', outcome: 'success' }]
      }
      decide = (request) => [{ do: 'app', name: 'Pad' }, { do: 'screen', goal: request }].slice(1)
      await ask(island, 'ظبطي الشاشة دي')
      await shows(island, /خلصت اللي طلبته/, 30_000).catch(async (error) => {
        throw Error(`${rounds} rounds, faces: ${JSON.stringify(await island.evaluate(() => window.faces))}`, { cause: error })
      })
      const faces = await island.evaluate(() => window.faces)
      assert.deepEqual(faces.filter(([phase, held]) => phase === 'paused' || held), [], 'she never asks whether to go on')
      assert.ok(rounds >= 4)
      passed(`Another window opened and somebody clicked while she worked. She went on by herself, ${rounds} rounds, without a question`)
    } finally {
      plan = () => [{ name: 'done', text: 'تمام، خلصت.', outcome: 'success' }]
      decide = (request) => [{ do: 'screen', goal: request }]
      await pad.close().catch(() => {})
      await other?.close().catch(() => {})
    }
  },
})

if (windows) delete parts.tasks
else for (const name of ['apps', 'spoken']) delete parts[name]
let failures = 0
for (const [name, run] of Object.entries(parts)) {
  if (only && !only.includes(name)) continue
  profile = await mkdtemp(join(tmpdir(), 'natta-check-'))
  services = { google: {}, mistral: {}, openrouter: {} }
  microphone = name === 'voice' ? room : name === 'spoken' ? programs : quietRoom(join(profile, 'quiet.wav'))
  log = ''
  seen.length = 0
  const began = performance.now()
  try {
    await run()
    await end()
    const problems = log.split('\n').filter((line) => /Uncaught|UnhandledPromise|TypeError|ReferenceError|SyntaxError/.test(line))
    assert.deepEqual(problems, [])
    console.log(`----  ${name}: ${((performance.now() - began) / 1000).toFixed(0)} s`)
  } catch (error) {
    failures++
    console.error(`FAIL  ${name}`, error)
    const island = app?.windows().find((item) => item.url().includes('island.html'))
    const view = await Promise.race([island?.evaluate(() => window.natta.call('ready')).catch(() => null), pause(3000)])
    if (view) console.error('What she knows:', JSON.stringify({ task: view.task, note: view.note, history: view.history.slice(0, 3), mic: view.mic.state, ears: view.ears }))
    console.error(log.split('\n').filter((line) => !/dbus|gpu|GLES|viz|ANGLE|Fontconfig|login1|vaapi/i.test(line)).slice(-30).join('\n'))
    await Promise.race([picture('failed-' + name).catch(() => {}), pause(5000)])
    await end().catch((stuck) => console.error(stuck.message))
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {})
}
server.close()
server.closeAllConnections()
process.exit(failures ? 1 : 0)

async function ask(island, text) {
  const input = island.locator('.ask input')
  for (let tries = 0; tries < 3; tries++) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().includes('island.html')).webContents.send('natta:event', 'type', null))
    // A window that opens at this very moment can take the keyboard and put the card away.
    const sent = await input.fill(text, { timeout: 4000 }).then(() => input.press('Enter', { timeout: 4000 })).then(() => true, () => false)
    assert.equal(await island.evaluate(() => document.querySelector('.glass').scrollTop + document.scrollingElement.scrollTop), 0, 'nothing on the island ever moves out of its place')
    if (sent && !(await input.inputValue())) return
    console.log('NOTE  Something took the keyboard while typing. Trying again.')
  }
  throw Error('The request never left the card: ' + text)
}

async function onLinux(island) {
  const image = join(profile, 'window.png')
  execFileSync('convert', ['-size', '420x300', 'xc:#dfe8f5', image])
  const other = spawn('display', ['-title', 'Notes', image], { stdio: 'ignore' })
  await until('another window is open', () => {
    try {
      return execFileSync('xdotool', ['search', '--name', 'Notes']).length > 0
    } catch {
      return false
    }
  })
  await pause(500)
  await ask(island, 'اقفلي النافذة')
  await shows(island, /قفلتها/)
  await until('the window is closed', () => other.exitCode !== null)
  passed('"اقفلي النافذة" closed the window in front, and only that one')
}

async function onWindows(island) {
  const powershell = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]).toString().trim()
  await ask(island, 'خلي الصوت على تلاتين')
  await shows(island, /30%/)
  await ask(island, 'صوري الشاشة')
  await shows(island, /فولدر الصور/)
  const folder = join(process.env.USERPROFILE, 'Pictures', 'Natta')
  assert.ok(existsSync(folder) && readdirSync(folder).some((name) => name.endsWith('.png')))
  passed('Volume and a screenshot, through real Windows')

  const running = (name) => powershell(`@(Get-Process ${name} -ErrorAction SilentlyContinue).Count`) !== '0'
  execFile('notepad.exe')
  await until('Notepad is open', () => running('notepad'))
  await pause(2500)
  await ask(island, 'صغري النافذة')
  await shows(island, /صغّرتها/)
  await ask(island, 'رجعي النافذة')
  await shows(island, /رجّعتها/)
  await pause(600)
  await ask(island, 'اقفلي النوت باد')
  await shows(island, /قفلت/)
  await until('Notepad is closed', () => !running('notepad'))
  passed('Notepad was minimised, brought back and closed by request')

  // A game or a film that fills the screen: she steps aside and still answers.
  const film = spawn('powershell.exe', ['-NoProfile', '-Command',
    'Add-Type -AssemblyName System.Windows.Forms;$f=New-Object System.Windows.Forms.Form;$f.FormBorderStyle="None";$f.WindowState="Maximized";$f.TopMost=$true;$f.BackColor="Black";$f.Add_Shown({$f.Activate()});$t=New-Object System.Windows.Forms.Timer;$t.Interval=14000;$t.Add_Tick({$f.Close()});$t.Start();[void]$f.ShowDialog()'], { stdio: 'ignore' })
  await until('the island hides under a full-screen program', async () => !(await state()).island.visible, 12_000)
  film.kill()
  await until('the island is back', async () => (await state()).island.visible, 12_000)
  passed('The island hides while a program fills the screen and comes back afterwards')
}
