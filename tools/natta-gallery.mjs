// Pictures of every state of the island and of every page of the app, without starting Natta.
// Usage: node tools/natta-gallery.mjs <folder> [island|app]. Uses a stand-in for the main process.
import { createReadStream, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../', import.meta.url))
const out = process.argv[2] ?? join(root, 'out/gallery')
const only = process.argv[3] ?? ''
mkdirSync(out, { recursive: true })
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' }
const server = createServer((request, response) => {
  const file = join(root, normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)))
  if (request.url === '/favicon.ico') return response.writeHead(204).end()
  if (!file.startsWith(root) || !existsSync(file)) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(response)
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const base = `http://127.0.0.1:${server.address().port}/`

const now = Date.now()
export const STATE = {
  version: '2.0.0', platform: 'win32',
  settings: { mic: true, device: '', needName: true, cloud: true, policy: 'turbo', atLogin: true, hideInFullscreen: true, welcomed: true },
  keys: { stored: true, unreadable: false, canPersist: true, list: {
    google: { connected: true, state: 'ok', ms: 1240, hint: '•••• 8kQ2' }, deepseek: { connected: false, state: 'none', hint: '' }, openrouter: { connected: true, state: 'ok', ms: 2100, hint: '•••• f03a' } } },
  mic: { on: true, state: 'on', label: 'Microphone Array (Realtek(R) Audio)', device: 'a', devices: [{ id: 'a', label: 'Microphone Array (Realtek(R) Audio)' }, { id: 'b', label: 'Headset (HyperX Cloud II)' }], locked: false },
  ears: 'ready', voice: 'idle', speaking: false, task: { phase: 'idle', text: '' }, queue: null, note: null, update: null,
  history: [
    { id: 1, text: 'افتحي يوتيوب ودوري على أغاني عمرو دياب', spoken: true, at: now - 90_000, status: 'done', answer: 'تمام، فتحت نتايج البحث.' },
    { id: 2, text: 'وطي الصوت للنص', spoken: true, at: now - 6 * 60_000, status: 'done', answer: 'Volume set to 50%.' },
    { id: 3, text: 'ابعتي لمحمد على الواتساب إني هتأخر ربع ساعة', spoken: true, at: now - 22 * 60_000, status: 'stopped', answer: '' },
    { id: 4, text: 'الساعة كام؟', spoken: false, at: now - 3 * 3_600_000, status: 'done', answer: 'The time is 5:41.' },
  ],
}
const at = () => Date.now()
// Built again for every picture, because finished sentences leave by themselves.
export const islandStates = () => ({
  idle: {},
  speaking: { $speaking: true, $level: 0.13 },
  awake: { voice: 'awake', $level: 0.2 },
  understanding: { voice: 'understanding' },
  working: { task: { phase: 'running', text: 'Open · يوتيوب' }, queue: { active: true, items: [{ goal: 'افتحي يوتيوب', status: 'running' }, { goal: 'دوري على عمرو دياب', status: 'waiting' }] } },
  thinking: { task: { phase: 'thinking', text: '' } },
  done: { task: { phase: 'done', text: 'Opened · يوتيوب', at: at() } },
  answer: { task: { phase: 'done', text: 'سعر جرام الدهب عيار 21 النهارده حوالي 6,240 جنيه، وعيار 24 حوالي 7,130 جنيه. السعر نازل شوية عن امبارح.', fromModel: true, at: at() } },
  error: { task: { phase: 'error', text: 'natta:busy', at: at() } },
  shutdown: { task: { phase: 'review', id: 3, text: 'Shut down the computer', countdownMs: 10_000, until: at() + 6500 } },
  message: { task: { phase: 'review', id: 4, text: '', message: { recipient: 'محمد', text: 'هتأخر ربع ساعة، ابدأوا من غيري' } } },
  paused: { task: { phase: 'paused', text: '已由你接管' } },
  open: { $open: true },
  muted: { mic: { ...STATE.mic, on: false, state: 'off' } },
  lost: { note: { id: 1, at: at(), code: 'lost' } },
  'need-key': { note: { id: 2, at: at(), code: 'need-key' } },
})

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })
const mock = (initial, extra = {}) => {
  let listener = () => {}
  window.natta = {
    call: async (op) => (op === 'ready' ? { ...initial, ...extra } : null),
    sound() {},
    on: (callback) => ((listener = callback), () => {}),
  }
  window.tellNatta = (op, value) => listener(op, value)
  navigator.mediaDevices.getUserMedia = async () => Promise.reject(Object.assign(new Error('none'), { name: 'NotFoundError' }))
}
const problems = []
const watch = (page, name) => {
  page.on('pageerror', (error) => problems.push(name + ': ' + error.message))
  page.on('console', (message) => message.type() === 'error' && problems.push(name + ': ' + message.text()))
}

if (only !== 'app') {
  const page = await browser.newPage({ viewport: { width: 480, height: 420 }, deviceScaleFactor: 2, colorScheme: 'light' })
  watch(page, 'island')
  await page.addInitScript(mock, STATE)
  await page.goto(base + 'ui/natta/island.html?lang=ar')
  await page.waitForFunction(() => document.getElementById('island').dataset.kind)
  await page.addStyleTag({ content: `body::before{content:'';position:fixed;inset:0;z-index:-1;background:linear-gradient(180deg,#dfe7f3 0 34px,#ffffff 34px 74px,#f3f6fb 74px)} body::after{content:'';position:fixed;inset:0 50% 0 0;z-index:-1;background:linear-gradient(180deg,#1f2024 0 34px,#3a3b40 34px 74px,#2b2c30 74px)}` })
  for (const name of Object.keys(islandStates())) {
    const patch = islandStates()[name]
    const { $speaking = false, $level = 0, $open = false, ...rest } = patch
    await page.evaluate(({ state, speaking, open }) => {
      window.dispatchEvent(new Event('blur'))
      window.tellNatta('state', state)
      window.tellNatta('speaking', speaking)
      if (open) window.tellNatta('type')
    }, { state: { ...STATE, ...rest }, speaking: $speaking, open: $open })
    // The voice is simulated straight on the page, the way the microphone would drive it.
    for (let i = 0; i < 16; i++) {
      if ($level) await page.evaluate((value) => document.querySelectorAll('.wave i').forEach((bar, k) => bar.style.setProperty('--h', Math.min(1, value * 4 * [0.5, 0.9, 1, 0.75, 0.45][k]))), $level)
      await page.waitForTimeout(55)
    }
    await page.screenshot({ path: join(out, `island-${name}.png`) })
  }
  await page.close()
}

if (only !== 'island' && existsSync(join(root, 'ui/natta/app.html'))) {
  const page = await browser.newPage({ viewport: { width: 1040, height: 712 }, deviceScaleFactor: 2, colorScheme: 'light' })
  watch(page, 'app')
  await page.addInitScript(mock, STATE)
  await page.goto(base + 'ui/natta/app.html?lang=ar')
  await page.waitForFunction(() => document.body.dataset.ready === 'yes')
  await page.addStyleTag({ content: 'html{background:linear-gradient(135deg,#2d6cdf,#7fb4f5 40%,#f2c4a0 75%,#c86f8a)!important}' })
  const shots = {
    home: ['home', {}],
    'home-new': ['home', { history: [], keys: { ...STATE.keys, list: { google: { connected: false, state: 'none', hint: '' }, deepseek: { connected: false, state: 'none', hint: '' }, openrouter: { connected: false, state: 'none', hint: '' } } } }],
    keys: ['keys', { keys: { ...STATE.keys, list: { ...STATE.keys.list, deepseek: { connected: true, state: 'credit', hint: '•••• 91bc' }, openrouter: { connected: true, checking: true, hint: '•••• f03a' } } } }],
    'keys-new': ['keys', { keys: { ...STATE.keys, list: { google: { connected: false, state: 'none', hint: '' }, deepseek: { connected: false, state: 'none', hint: '' }, openrouter: { connected: false, state: 'none', hint: '' } } } }],
    mic: ['mic', {}],
    settings: ['settings', {}],
    update: ['settings', { update: { phase: 'available', latestVersion: '3.0.0', progress: null } }],
  }
  for (const [name, [tab, patch]] of Object.entries(shots)) {
    await page.evaluate(({ state, tab }) => {
      window.tellNatta('state', state)
      window.tellNatta('open', { page: tab, glass: null, bounds: { x: 0, y: 0, width: 1040, height: 712 } })
    }, { state: { ...STATE, ...patch }, tab })
    await page.waitForTimeout(700)
    await page.screenshot({ path: join(out, `app-${name}.png`) })
  }
  await page.close()
}
await browser.close()
server.close()
if (problems.length) {
  console.error([...new Set(problems)].join('\n'))
  process.exitCode = 1
} else console.log('Pictures in ' + out)
