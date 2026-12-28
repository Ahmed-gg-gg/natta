// "خلي كلود يعمل لعبة لحد ما تخلص", and the small answers of public services.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFacts } from '../desktop/facts.mjs'
import { regionOf } from '../desktop/region.mjs'
import { chatNamed, createWatcher, readWatch } from '../desktop/watcher.mjs'

const region = regionOf({ zone: 'Africa/Cairo' })
/** A chat window on a screen, a model with a script, and a clock that only moves when somebody waits. */
function desk(script, { windows, still = () => true, idle = () => 99, busy = () => false } = {}) {
  let time = 1_000_000
  let frame = 0
  const did = []
  const asked = []
  const states = []
  const list = windows ?? [{ id: 1, title: 'Notes', process: 'notepad' }, { id: 7, title: 'New chat - Claude - Google Chrome', process: 'chrome' }]
  const brain = { ask: async (question) => {
    asked.push(JSON.parse(question.text))
    const next = script.shift()
    if (next === undefined) throw Error('nobody expected this question')
    if (next instanceof Error) throw next
    return { value: question.accept(JSON.stringify(typeof next === 'function' ? next() : next)) }
  } }
  const wants = []
  const watcher = createWatcher({
    brain, now: () => time, onState: (state) => states.push(state), onAsk: (it) => wants.push(it),
    pause: async (ms, signal) => {
      signal?.throwIfAborted()
      time += ms
      await null
    },
    tools: {
      windows: () => list, small: async () => (still() ? [1, 2, 3] : [frame++ * 40 % 250, 90, 200, 5, 6].map((n, i) => (n * (i + 1) * frame) % 255)), screen: async () => 'picture', idle, busy,
      toFront: (id) => did.push('front ' + id), clickAt: async (x, y) => did.push(`click ${x},${y}`), write: async (text) => did.push('write ' + text), enter: async () => did.push('enter'),
    },
  })
  return { watcher, did, asked, states, wants, time: () => time, list }
}
const send = (text) => ({ state: 'answered', progress: 'العربية بتتحرك', do: { kind: 'send', x: 500, y: 930, text } })

test('keeps the project going: writes, waits, presses continue, passes on wishes and finishes', async () => {
  const world = desk([
    send('اعمل لعبة عربيات'), { state: 'working', do: { kind: 'wait' } }, { state: 'stopped', do: { kind: 'press', x: 400, y: 800, label: 'Continue' } },
    () => (world.watcher.add('زود أصوات'), { state: 'working', do: { kind: 'wait' } }), send('زود أصوات للعبة'), { state: 'finished', do: { kind: 'finish', say: 'اللعبة خلصت ومتجربة.' } },
  ])
  const end = await world.watcher.start({ chat: 'claude', brief: 'لعبة عربيات' })
  assert.deepEqual(end, { say: 'اللعبة خلصت ومتجربة.', done: true })
  assert.deepEqual(world.did.filter((it) => !it.startsWith('front')), ['click 500,930', 'write اعمل لعبة عربيات', 'enter', 'click 400,800', 'click 500,930', 'write زود أصوات للعبة', 'enter'])
  assert.deepEqual(world.asked.map(({ added }) => added), [[], [], [], [], ['زود أصوات'], ['زود أصوات']])
  assert.deepEqual(world.asked.at(-1).sent, ['اعمل لعبة عربيات', 'زود أصوات للعبة'])
  // The window the person had in front comes back every time.
  assert.equal(world.did.filter((it) => it === 'front 1').length, world.did.filter((it) => it === 'front 7').length)
  assert.equal(world.watcher.active(), false)
})

test('money, passwords and deleting are for the person, whatever the model thinks', async () => {
  const world = desk([{ state: 'limit', do: { kind: 'press', x: 1, y: 1, label: 'Upgrade to Pro and pay' } }, send('كمّل من غير ترقية'), { do: { kind: 'finish', say: 'خلص' } }])
  const pending = world.watcher.start({ chat: 'claude', brief: 'لعبة' })
  for (let i = 0; i < 400 && !world.wants.length; i++) await null
  assert.match(world.wants[0].why, /Upgrade/)
  assert.deepEqual(world.did.filter((it) => it.startsWith('click')), [])
  const { why } = world.watcher.status()
  assert.match(why, /Upgrade/)
  const asked = world.asked.length
  for (let i = 0; i < 400; i++) await null
  assert.equal(world.asked.length, asked, 'nobody is asked while she waits for the person')
  world.watcher.add('لا، كمّل ببلاش')
  assert.equal((await pending).done, true)
})

test('a limit is sat out, a window that moves is left alone, and a person at the computer comes first', async () => {
  let moving = 6
  let typing = 5
  const world = desk([{ state: 'limit', do: { kind: 'wait', minutes: 45 } }, { do: { kind: 'finish', say: 'x' } }], { still: () => --moving < 0, idle: () => (--typing > 0 ? 0 : 60) })
  const from = world.time()
  await world.watcher.start({ chat: 'claude', brief: 'x' })
  assert.ok(world.time() - from >= 45 * 60_000)
  assert.equal(world.asked.length, 2)
})

test('it ends when the chat is closed, when nobody answers any more, and at once when told to', async () => {
  const closed = desk([send('x')])
  const one = closed.watcher.start({ chat: 'claude', brief: 'x' })
  for (let i = 0; i < 400 && !closed.did.includes('enter'); i++) await null
  closed.list.pop()
  assert.match((await one).say, /اتقفلت/)
  const silent = desk(Array(9).fill(Error('busy')))
  assert.equal((await silent.watcher.start({ chat: 'claude', brief: 'x' })).done, false)
  const stopped = desk([], { still: () => false })
  const two = stopped.watcher.start({ chat: 'claude', brief: 'x' })
  assert.equal(stopped.watcher.stop(), true)
  assert.equal(await two, null)
  assert.equal(stopped.watcher.stop(), false)
})

test('a chat that takes the name of its conversation is still the same chat, and the person gets their window back while a model thinks', async () => {
  const world = desk([send('ابدأ'), () => (world.did.push('thinking'), { do: { kind: 'finish', say: 'x' } })], { windows: [{ id: 1, title: 'Notes', process: 'notepad' }, { id: 7, title: 'ChatGPT - Google Chrome', process: 'chrome' }] })
  const pending = world.watcher.start({ chat: 'chatgpt', brief: 'x' })
  for (let i = 0; i < 400 && !world.did.includes('enter'); i++) await null
  world.list[1].title = 'Racing game - Google Chrome'
  assert.equal((await pending).done, true)
  assert.deepEqual(world.did.slice(world.did.indexOf('thinking') - 2, world.did.indexOf('thinking')), ['front 7', 'front 1'])
})

test('a terminal is never taken for a chat, and nonsense is never carried out', () => {
  const world = desk([], { windows: [{ id: 3, title: 'claude', process: 'WindowsTerminal' }, { id: 4, title: 'claude', process: 'pwsh' }] })
  assert.equal(world.watcher.find('claude'), undefined)
  assert.throws(() => readWatch({ do: { kind: 'press', x: 5000, y: 2 } }), { code: 'invalid' })
  assert.throws(() => readWatch({ do: { kind: 'send', x: 5, y: 2, text: ' ' } }), { code: 'invalid' })
  assert.throws(() => readWatch({ do: { kind: 'run', text: 'x' } }), { code: 'invalid' })
  assert.deepEqual(readWatch({ do: { kind: 'wait', minutes: 9999 } }).do, { kind: 'wait', minutes: 360 })
  assert.deepEqual(['كلود', 'شات جي بي تي', 'Gemini', 'أحمد'].map(chatNamed), ['claude', 'chatgpt', 'gemini', ''])
})

// ---- public services ------------------------------------------------------------------------------
const now = new Date('2026-12-28T20:30:00+02:00')
const match = (home, a, b, away, at, more = {}) => ({ idEvent: home + at, strHomeTeam: home, strAwayTeam: away, intHomeScore: a, intAwayScore: b, strTimestamp: at, strLeague: 'Egyptian Premier League', ...more })
const facts = (answers) => createFacts({ region, getJson: async (url) => {
  const key = Object.keys(answers).find((part) => url.includes(part))
  if (!key) throw Error('unexpected ' + url)
  return answers[key]
} })

test('football: the right club, the last result and the next match, by their Arabic names', async () => {
  const { football } = facts({
    'searchteams.php?t=Al%20Ahly': { teams: [{ idTeam: 9, strTeam: 'Al Ahly Women', strCountry: 'Egypt', strSport: 'Soccer' }, { idTeam: 2, strTeam: 'Al Ahly', strCountry: 'Egypt', strSport: 'Soccer' }] },
    'eventslast.php?id=2': { results: [match('Al Ahly', '3', '1', 'Raja Casablanca', '2026-12-20T16:00:00')] },
    'eventsnext.php?id=2': { events: [match('Al Ahly', '2', '0', 'Zamalek', '2026-12-28T14:00:00', { strStatus: 'Match Finished' }), match('Pyramids', null, null, 'Al Ahly', '2027-01-02T15:00:00')] },
    'lookuptable.php?l=4829&s=2026-2027': { table: [{ intRank: '1', strTeam: 'Pyramids', intPoints: '37', intPlayed: '13' }] },
    'eventsday.php': { events: null },
  })
  const { ok, text, points } = await football({ team: 'Al Ahly' }, { now })
  assert.equal(ok, true)
  assert.match(text, /^آخر ماتش النهارده: الأهلي 2 - 0 الزمالك\.$/)
  assert.match(points.join(), /الدوري المصري,الماتش الجاي: بيراميدز × الأهلي/)
  assert.match((await football({ what: 'table' }, { now })).text, /بيراميدز أول الدوري المصري بـ 37 نقطة/)
  assert.match((await football({ what: 'today', league: 'Egyptian Premier League' }, { now })).text, /مفيش ماتشات/)
})

test('money of the net, holidays, free games, a verse and a radio station', async () => {
  const all = facts({
    'simple/price?ids=bitcoin': { bitcoin: { usd: 48696, egp: 2622969, usd_24h_change: -3.04 } },
    NextPublicHolidays: [{ date: '2026-12-01', localName: 'x', name: 'x' }, { date: '2027-01-07', localName: 'عيد الميلاد المجيد', name: 'Christmas Day (Orthodox)' }, { date: '2027-05-03', localName: 'Sham El-Nessim', name: 'Easter Monday' }],
    giveaways: [{ title: 'Last Room (Steam) Key Giveaway', worth: '$29.99', open_giveaway_url: 'https://www.gamerpower.com/open/last-room', platforms: 'PC, Steam', end_date: 'N/A' }, { title: 'Evil', open_giveaway_url: 'https://evil.example/x', worth: 'N/A' }],
    'ayah/2:255': { data: [{ text: 'ٱللَّهُ لَآ إِلَٰهَ', numberInSurah: 255, surah: { name: 'سورة البقرة' } }, { text: 'معناها' }] },
    'stations/search?name=Quran': [{ name: 'HLS', url: 'https://a/x.m3u8', hls: 1 }, { name: ' إذاعة  القرآن ', url: 'https://b/live', url_resolved: 'https://b/live?pass=1', hls: 0 }],
  })
  assert.equal((await all.crypto({ coin: 'Bitcoin' })).text, 'البيتكوين دلوقتي بـ 48,696 دولار، يعني 2,622,969 جنيه. نازل 3.0% في آخر يوم.')
  const free = await all.holidays({}, { now })
  assert.match(free.text, /^الإجازة الجاية عيد الميلاد المجيد/)
  assert.match(free.points[0], /^شم النسيم/)
  const { others } = await all.games({})
  assert.deepEqual(others.map(({ name, price, site }) => [name, price, site]), [['Last Room', 'ببلاش بدل $29.99', 'Steam']])
  const verse = await all.quran({ ayah: '2:255' })
  assert.deepEqual([verse.text, verse.points[0]], ['﴿ٱللَّهُ لَآ إِلَٰهَ﴾', 'سورة البقرة · آية 255'])
  assert.deepEqual(await all.stations({ english: 'Quran' }), [{ name: 'إذاعة القرآن', url: 'https://b/live' }])
})
