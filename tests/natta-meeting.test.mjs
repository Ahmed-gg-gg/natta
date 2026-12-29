// "افتحي زوم واعملي ميتنج وابعتيه على الواتساب لماما": the whole sentence, without a screen and without a model.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { BrainError } from '../desktop/brain.mjs'
import { choose, createBrowserHistory, pagesOf } from '../desktop/browser-history.mjs'
import { createDoer, openedText } from '../desktop/doer.mjs'
import { createHands, readPlace } from '../desktop/hands.mjs'
import { createMeetings, readBar } from '../desktop/meeting.mjs'
import { createMessenger, forWhom, sameName } from '../desktop/messenger.mjs'
import { readSteps } from '../desktop/mind.mjs'
import { createListener } from '../src/listener.mjs'
import { meetingSteps, readDevices } from '../src/meeting-words.mjs'
import { openings, quickIntent } from '../src/quick-intents.mjs'
import { splitTasks } from '../src/task-queue.mjs'

const LINK = 'https://us05web.zoom.us/j/81234567890?pwd=Qm9vS1'
const [off, keep] = ['off', 'keep']

test('what people answer to "أقفل المايك والكاميرا ولا أسيبهم؟"', () => {
  const says = {
    'اقفليهم': [off, off], 'آه اقفليهم': [off, off], 'أيوه': [off, off], 'اقفلي الاتنين': [off, off], 'اقفلي المايك والكاميرا': [off, off], 'اقفلي كل حاجة': [off, off],
    'سيبيهم': [keep, keep], 'سيبيهم زي ما هما': [keep, keep], 'زي ما هما': [keep, keep], 'لأ': [keep, keep], 'متقفليش حاجة': [keep, keep], 'خليهم مفتوحين': [keep, keep],
    'اقفلي الكاميرا بس': [keep, off], 'الكاميرا بس': [keep, off], 'اقفلي الكاميرا وسيبي المايك': [keep, off], 'سيبي الكاميرا واقفلي المايك': [off, keep], 'المايك بس': [off, keep], 'نطة اقفلي الميكروفون': [off, keep],
  }
  for (const [said, [mic, camera]] of Object.entries(says)) assert.deepEqual(readDevices(said), { mic, camera }, said)
  for (const said of ['افتحي جوجل', 'الجو عامل ايه', 'اقفلي كروم', 'طيب يا جماعة نبدأ', '']) assert.equal(readDevices(said), null, said)
})

test('the sentence of the person needs no model, and anything unknown in it goes to one', () => {
  const mama = [{ do: 'meeting', app: 'zoom' }, { do: 'message', app: 'whatsapp', to: 'ماما', text: '{link}' }]
  for (const said of [
    'افتحي زوم واعملي ميتنج، وبعد ما تعملي الميتنج ابعتيه على الواتساب لماما', 'افتح زوم واعمل ميتنج وابعت اللينك على الواتساب لماما', 'اعملي ميتنج على زوم وابعتيه لماما واتساب',
    'افتحي زوم واعملي ميتنج وبعدين ابعتي اللينك لماما على الواتساب', 'افتحي زوم واعملي ميتنج وافتحي الواتساب وابعتي اللينك لماما',
  ]) assert.deepEqual(quickIntent(said), mama, said)
  assert.deepEqual(meetingSteps('افتحي زوم واعملي ميتنج وابعتيه لمنى أحمد على الواتساب')[1].to, 'منى أحمد')
  assert.deepEqual(meetingSteps('اعملي ميتنج على جوجل ميت'), [{ do: 'meeting', app: 'meet' }])
  for (const said of ['افتحي زوم', 'اعملي ميتنج بكرة الساعة ٥ على زوم', 'افتح زوم واعمل ميتنج وابعته', 'ابعتي لماما على الواتساب']) assert.equal(meetingSteps(said), null, said)
})

test('several things in one sentence open together, a page out of the history among them', () => {
  const steps = (said) => openings(said, splitTasks)
  assert.deepEqual(steps('افتحي زوم وكروم والواتساب').map(({ name }) => name), ['زوم', 'كروم', 'الواتساب'])
  assert.deepEqual(steps('افتحي إيدج على آخر ملف في الهيستوري وافتحي زوم والواتساب'), [{ do: 'history', browser: 'edge', what: 'file', query: '' }, { do: 'app', name: 'زوم' }, { do: 'app', name: 'الواتساب' }])
  assert.deepEqual(steps('افتحي يوتيوب والتنزيلات والحاسبة مع بعض').map((step) => step.do), ['open', 'place', 'app'])
  for (const said of ['افتحي زوم', 'افتحي زوم واعملي ميتنج', 'اقفلي كروم وافتحي إيدج', 'افتحي جوجل وابحثي عن سماعة', 'افتحي زوم ولو لقيتي ميتنج ادخلي']) assert.equal(steps(said), null, said)
  assert.deepEqual(quickIntent('افتحي مايكروسوفت ايدج على اخر ملف اتفتح عليه في الهيستوري'), [{ do: 'history', browser: 'edge', what: 'file', query: '' }])
  assert.deepEqual(quickIntent('افتحي آخر حاجة في الهيستوري'), [{ do: 'history', browser: '', what: 'page', query: '' }])
  // The last file on the computer is something else.
  assert.equal(quickIntent('افتحي آخر ملف'), null)
})

/** A computer with Zoom and WhatsApp on it. `names`: whether the computer can tell the names of buttons. */
function desk({ names = true, altWorks = true, eyes = {}, installed = ['Zoom', 'WhatsApp'], chats = ['ماما', 'بابا'], signedIn = true, title = '', enterSends = true } = {}) {
  let time = 0
  const did = []
  const looked = []
  const on = { mic: true, camera: true }
  const zoom = { open: false, meeting: false, people: false, invite: false }
  const chat = { open: false, typed: '', who: '', field: '', sent: [] }
  const known = {}
  let front = ''
  let copied = 'something the person copied'
  const windows = () => [...(zoom.open ? [{ id: 1, process: 'Zoom', title: zoom.meeting && !title ? 'Zoom Meeting' : 'Zoom Workplace' }] : []), ...(zoom.meeting && title ? [{ id: 3, process: 'Zoom', title }] : []), ...(chat.open ? [{ id: 2, process: 'WhatsApp', title: 'WhatsApp' }] : [])]
  // Everything that can be pressed now, with its place.
  const things = () => (front === 'zoom'
    ? !zoom.meeting ? (signedIn ? [['New meeting', 'button', 300, 300, () => (zoom.meeting = true)], ['New meeting options', 'button', 340, 330, () => assert.fail('the small arrow')]] : [['Sign in', 'button', 500, 500, () => {}]])
      : [
          [on.mic ? 'Mute, currently unmuted, Alt+A' : 'Unmute, currently muted, Alt+A', 'button', 200, 950, () => (on.mic = !on.mic)], [on.camera ? 'Stop Video' : 'Start Video', 'button', 260, 950, () => (on.camera = !on.camera)],
          ['Participants, 1', 'button', 400, 950, () => (zoom.people = true)], ...(zoom.people ? [['Invite', 'button', 900, 900, () => (zoom.invite = true)]] : []), ...(zoom.invite ? [['Copy Invite Link', 'button', 420, 700, () => (copied = LINK)]] : []),
        ]
    : [['Search or start a new chat', 'textbox', 120, 120, () => {}], ['Type a message', 'textbox', 700, 950, () => {}], ['Voice call', 'button', 900, 60, () => did.push('calling ' + chat.who)], ['Send', 'button', 970, 950, () => chat.field && (chat.sent.push([chat.who, chat.field]), (chat.field = ''))], ...chats.filter((name) => chat.typed && name.includes(chat.typed)).map((name, i) => [name, 'listitem', 120, 200 + i * 60, () => (chat.who = name)])])
  const engine = {
    windows,
    toFront: (id) => (front = id === 2 ? 'whatsapp' : 'zoom'),
    openApp: async (name) => {
      if (!installed.includes(name)) return { missing: true }
      if (name === 'Zoom') zoom.open = true
      else chat.open = true
      front = name === 'Zoom' ? 'zoom' : 'whatsapp'
      return { missing: false }
    },
    openUrl: async (url) => (did.push('open ' + url), (chat.open = true), (front = 'whatsapp')),
    controls: async () => (names ? things().map(([name, role, x, y]) => ({ name, role, x, y })) : []),
    // A part of the picture is its place, so that whoever looks at it can say where things are in it.
    picture: async () => 'picture', hover: async () => {}, frame: async () => ({ left: 0, top: 0, right: 1000, bottom: 1000 }), crop: (_, box) => box,
    async clickAt(x, y) {
      const hit = things().find(([, , a, b]) => Math.abs(a - x) < 15 && Math.abs(b - y) < 15)
      did.push('press ' + (hit?.[0] ?? `${x},${y}`))
      hit?.[4]()
    },
    async strike([code], held = []) {
      const letter = String.fromCharCode(code)
      did.push((held[0] === 0x12 ? 'alt+' : held[0] === 0x11 ? 'ctrl+' : '') + (code === 13 ? 'enter' : code === 27 ? 'escape' : code === 8 ? 'backspace' : letter))
      if (front === 'zoom' && held[0] === 0x12 && altWorks) {
        if (letter === 'A') on.mic = !on.mic
        if (letter === 'V') on.camera = !on.camera
        if (letter === 'I') zoom.invite = true
      }
      if (front === 'whatsapp' && code === 13) {
        if (chat.field) enterSends && (chat.sent.push([chat.who, chat.field]), (chat.field = ''))
        else chat.who = chats.find((name) => name.includes(chat.typed)) ?? chat.who
      }
    },
    write: async (text) => void (did.push('type ' + text), (chat.typed = text)),
    cut: async () => void ((copied = chat.field), (chat.field = '')), paste: async () => ((chat.field = copied), true), copyFile: async (path) => ((copied = 'file:' + path), true),
  }
  const brain = { ask: async (question) => {
    const asked = JSON.parse(question.text)
    looked.push(asked.question ?? asked.find ?? 'the meeting')
    if (asked.question?.startsWith('What is')) assert.ok(!('to' in asked), 'nobody whispers the name to whoever reads it')
    const answer = eyes.answer?.(asked) ?? (asked.question?.startsWith('What is') ? { name: chat.who }
      : asked.question?.startsWith('What stands') ? { field: chat.typed, ...(chats.some((name) => name.includes(chat.typed)) ? { x: 120, y: 200, name: chats.find((name) => name.includes(chat.typed)) } : { nobody: true, try: ['Mama'] }) }
      : asked.question?.startsWith('What do') ? { mic: { label: on.mic ? 'Mute' : 'Unmute', crossed: !on.mic }, camera: { label: 'Video', crossed: !on.camera } }
      : asked.question?.startsWith('Is a file') ? { waiting: chat.field.startsWith('file:') }
      : asked.question?.startsWith('What are the last') ? { messages: [{ mine: false, text: 'هتيجي امتى؟', time: '10:15' }, { mine: true, text: 'كمان ساعة' }, { text: '' }] }
      : asked.question?.startsWith('Which chats') ? { chats: [{ name: 'بابا', text: 'كلمني', count: 2 }] }
      : asked.question?.startsWith('Read the last') ? { field: chat.field || 'Type a message', last: chat.sent.at(-1)?.[1] ?? '' } : asked.question ? { x: 120, y: 120 }
      : asked.find ? (() => {
          const word = /"([^"]+)"/.exec(asked.find)[1].toLowerCase()
          const hit = things().find(([name]) => name.toLowerCase().startsWith(word))
          return hit ? { x: hit[2], y: hit[3] } : { missing: 'سجّل دخول في زوم الأول.' }
        })() : assert.fail('nobody asks this'))
    const { left = 0, right = 1000 } = typeof question.image === 'object' ? question.image : {}
    const placed = Number.isFinite(answer.x) ? { ...answer, x: ((answer.x - left) / (right - left)) * 1000 } : answer
    return { value: question.accept(JSON.stringify(placed)) }
  } }
  const pause = async (ms, signal) => {
    signal?.throwIfAborted()
    time += ms
    await null
  }
  const hands = createHands({ brain, engine, pause, now: () => time })
  const clipboard = { read: async () => copied, write: async (text) => void (copied = text) }
  return { did, looked, on, chat, zoom, clipboard, engine, meeting: createMeetings({ engine, hands, clipboard, pause, screen: async () => assert.fail('no job on the screen') }), message: createMessenger({ engine, hands, clipboard, pause, nameOf: (app, name) => known[name] ?? '', nameIs: (app, name, written) => (known[name] = written) }), known, copied: () => copied }
}
const options = (answer, asked = []) => ({ signal: new AbortController().signal, tell: () => {}, ask: async (question) => (asked.push(question.what), answer) })

test('Zoom by the names of its buttons: starts, turns off only what was asked for, brings the link', async () => {
  const world = desk()
  const asked = []
  assert.deepEqual(await world.meeting({ app: 'zoom' }, options({ mic: 'keep', camera: 'off' }, asked)), { ok: true, text: 'عملت الميتنج على زوم، وقفلت الكاميرا', link: LINK })
  assert.deepEqual(asked, ['devices'])
  assert.deepEqual(world.on, { mic: true, camera: false })
  assert.deepEqual(world.looked, [], 'nobody had to look at the screen')
  assert.equal(world.copied(), 'something the person copied')
  // Said in advance, so there is nothing to ask. What is off already stays off.
  const again = await world.meeting({ app: 'zoom', mic: 'off', camera: 'off' }, { ...options(), ask: () => assert.fail('nothing to ask') })
  assert.deepEqual([again.ok, world.on, world.did.filter((it) => it === 'alt+V').length], [true, { mic: false, camera: false }, 1])
  assert.equal(again.text, 'عملت الميتنج على زوم، وقفلت المايك، والكاميرا كانت مقفولة أصلًا')
})

test('Zoom with the eyes only, and with a key that does nothing', async () => {
  const world = desk({ names: false, altWorks: false })
  assert.deepEqual(await world.meeting({ app: 'zoom' }, options({ mic: 'off', camera: 'off' })), { ok: true, text: 'عملت الميتنج على زوم، وقفلت المايك والكاميرا', link: LINK })
  assert.deepEqual(world.on, { mic: false, camera: false })
  assert.ok(world.did.includes('press Participants, 1') && world.did.includes('press Invite'))
})

test('a meeting under a title nobody here has seen before', async () => {
  const world = desk({ title: 'Reunión de Ahmed' })
  assert.deepEqual(await world.meeting({ app: 'zoom', mic: 'off' }, options()), { ok: true, text: 'عملت الميتنج على زوم، وقفلت المايك', link: LINK })
  assert.equal(world.did.filter((it) => it === 'press New meeting').length, 1)
})

test('she only calls a camera off when it was seen to be off', async () => {
  // Nobody can tell what the buttons say: nothing is pressed, because that could turn them on.
  const blind = desk({ names: false, eyes: { answer: (asked) => (asked.question?.startsWith('What do') ? { mic: null, camera: { label: '' } } : null) } })
  const said = await blind.meeting({ app: 'zoom' }, options({ mic: 'off', camera: 'off' }))
  assert.equal(said.text, 'عملت الميتنج على زوم، بس مش متأكدة إن المايك والكاميرا اتقفلوا، بص عليهم')
  assert.deepEqual(blind.on, { mic: true, camera: true })
  // A camera that stays on whatever is pressed.
  const stuck = desk({ names: false, altWorks: false, eyes: { answer: (asked) => (asked.question?.startsWith('What do') ? { mic: { label: 'Mute' }, camera: { label: 'Video', crossed: false } } : null) } })
  assert.match((await stuck.meeting({ app: 'zoom', camera: 'off' }, options())).text, /مش متأكدة إن الكاميرا اتقفلت، بص عليهم$/)
  const read = (mic, camera) => readBar({ mic, camera })
  assert.deepEqual(read({ label: 'Unmute' }, { label: 'Start Video' }), { mic: 'off', camera: 'off' })
  assert.deepEqual(read({ label: 'Mute' }, { label: 'Stop Video', crossed: true }), { mic: 'on', camera: 'on' })
  assert.deepEqual(read({ label: 'Audio', crossed: true }, { label: 'Video', crossed: false }), { mic: 'off', camera: 'on' })
  assert.deepEqual(read(null, { label: '' }), { mic: 'none', camera: 'none' })
})

test('no Zoom, or nobody signed in: she says what is missing and starts nothing', async () => {
  assert.match((await desk({ installed: [] }).meeting({ app: 'zoom' }, options())).text, /مش متثبّت/)
  const world = desk({ signedIn: false })
  assert.deepEqual(await world.meeting({ app: 'zoom' }, options()), { ok: false, text: 'سجّل دخول في زوم الأول.' })
})

test('WhatsApp: the right chat, the exact words, once', async () => {
  const world = desk()
  assert.deepEqual(await world.message.send({ app: 'whatsapp', to: 'ماما', text: LINK }, options()), { ok: true, text: 'بعتّها لماما على الواتساب' })
  assert.deepEqual(world.chat.sent, [['ماما', LINK]])
  assert.equal(world.copied(), 'something the person copied')
  // Enter makes a new line for this person. The button sends.
  const lines = desk({ enterSends: false })
  assert.equal((await lines.message.send({ app: 'whatsapp', to: 'ماما', text: LINK }, options())).ok, true)
  assert.deepEqual([lines.chat.sent, lines.did.filter((it) => it === 'press Send').length], [[['ماما', LINK]], 1])
  assert.deepEqual([forWhom('ماما'), forWhom('المدير'), forWhom('Ahmed')], ['لماما', 'للمدير', 'لـ Ahmed'])
})

test('WhatsApp: nothing is sent to somebody else', async () => {
  const send = (world, to, text = 'سر') => world.message.send({ app: 'whatsapp', to, text }, options())
  // Enter opens "ماما أحمد", and there is nobody who fits better.
  const wrong = desk({ chats: ['ماما أحمد'] })
  const said = await send(wrong, 'ماما')
  assert.deepEqual([said.ok, wrong.chat.sent], [false, []])
  assert.match(said.text, /«ماما أحمد».*فمبعتش/)
  // Nobody was found, and the chat from before is still open.
  const before = desk({ chats: ['بابا'] })
  before.chat.who = 'بابا'
  assert.equal((await send(before, 'ماما')).ok, false)
  assert.deepEqual(before.chat.sent, [])
  // Nobody was found, the chat from before is still open, and its name was misread once.
  let looks = 0
  const misread = desk({ names: false, chats: ['بابا'], eyes: { answer: (asked) => (asked.question.startsWith('What is') && looks++ === 0 ? { name: 'ماما' } : null) } })
  misread.chat.who = 'بابا'
  assert.equal((await send(misread, 'ماما')).ok, false)
  assert.deepEqual(misread.chat.sent, [])
  // The row that was pressed and the name above the conversation do not agree.
  const slow = desk({ chats: ['أحمد سمير'], eyes: { answer: (asked) => (asked.question.startsWith('What is') ? { name: 'محمد الشغل' } : null) } })
  assert.equal((await send(slow, 'أحمد')).ok, false)
  assert.deepEqual(slow.chat.sent, [])
})

test('WhatsApp: the name itself never goes into the chat that is open', async () => {
  // Whoever looks points at the first chat instead of the search field. A click there opens it, ready for writing.
  const world = desk({ names: false, chats: ['بابا', 'ماما'], eyes: { answer: (asked) => (asked.question.startsWith('Where') ? { x: 120, y: 200 } : asked.question.startsWith('What stands') ? { field: '', x: 120, y: 260, name: 'ماما' } : null) } })
  world.chat.who = 'بابا'
  assert.deepEqual(await world.message.send({ app: 'whatsapp', to: 'ماما', text: 'سر' }, options()), { ok: false, text: 'مش قادرة أكتب في بحث الواتساب، فمبعتش حاجة.' })
  assert.deepEqual([world.chat.sent, world.did.filter((it) => it === 'enter')], [[], []])
  // What was typed by mistake is taken away again, letter by letter.
  assert.equal(world.did.filter((it) => it === 'backspace').length, 8)
})

test('WhatsApp: several people, a file, what somebody wrote, a call', async () => {
  const many = desk({ chats: ['ماما', 'بابا', 'منى'] })
  const said = await many.message.send({ app: 'whatsapp', to: ['ماما', 'خالد', 'بابا'], text: 'كل سنة وانتم طيبين' }, options())
  assert.equal(said.text, 'بعتّها لماما ولبابا على الواتساب. بس ملقتش «خالد» في الواتساب. قول لي الاسم زي ما هو متسجل عندك.')
  assert.deepEqual(many.chat.sent, [['ماما', 'كل سنة وانتم طيبين'], ['بابا', 'كل سنة وانتم طيبين']])
  const file = desk()
  assert.deepEqual(await file.message.send({ app: 'whatsapp', to: 'ماما', text: 'اتفضلي', file: 'C:/عرض.pptx' }, options()), { ok: true, text: 'بعتّ الرسالة والملف لماما على الواتساب' })
  assert.deepEqual(file.chat.sent, [['ماما', 'اتفضلي'], ['ماما', 'file:C:/عرض.pptx']])
  const read = await file.message.read({ app: 'whatsapp', from: 'ماما' }, options())
  assert.deepEqual([read.text, read.points], ['آخر كلام مع ماما:', ['ماما: هتيجي امتى؟ · 10:15', 'انت: كمان ساعة']])
  assert.deepEqual((await file.message.read({ app: 'whatsapp' }, options())).points, ['بابا (2): كلمني'])
  assert.equal(file.chat.sent.length, 2, 'reading sends nothing')
  assert.equal((await file.message.call({ app: 'whatsapp', to: 'بابا' }, options())).text, 'بتصل ببابا على الواتساب')
  assert.ok(file.did.includes('calling بابا'))
  assert.match((await file.message.call({ app: 'whatsapp', to: 'خالد' }, options())).text, /ملقتش «خالد»/)
})

test('WhatsApp: a person under another spelling, or with a longer name', async () => {
  const mama = desk({ chats: ['بابا', 'Mama ❤️'] })
  mama.chat.who = 'بابا'
  assert.equal((await mama.message.send({ app: 'whatsapp', to: 'ماما', text: 'أنا وصلت' }, options())).ok, true)
  assert.deepEqual(mama.chat.sent, [['Mama ❤️', 'أنا وصلت']])
  // The next time she knows who that is.
  assert.equal(mama.known['ماما'], 'Mama ❤️')
  mama.did.length = 0
  await mama.message.send({ app: 'whatsapp', to: 'ماما', text: 'تاني' }, options())
  assert.deepEqual(mama.did.filter((it) => it.startsWith('type')), ['type Mama ❤️'])
  // The model points at the name instead of the field. The field is at the bottom all the same.
  const blurred = desk({ names: false, chats: ['ماما'], eyes: { answer: (asked) => (asked.question.startsWith('What is') && blurred.chat.who ? { name: 'ماما' } : null) } })
  assert.equal((await blurred.message.send({ app: 'whatsapp', to: 'ماما', text: 'أنا وصلت' }, options())).ok, true)
  assert.ok(blurred.did.includes('press 620,968'), blurred.did.join())
  const ahmed = desk({ chats: ['منى', 'أحمد سمير'] })
  assert.equal((await ahmed.message.send({ app: 'whatsapp', to: 'أحمد', text: 'في الطريق' }, options())).ok, true)
  assert.deepEqual(ahmed.chat.sent, [['أحمد سمير', 'في الطريق']])
  const twice = desk({ chats: ['منى علي', 'منى الشغل'], eyes: { answer: (asked) => (asked.question.startsWith('What stands') ? { field: twice.chat.typed, several: ['منى علي', 'منى الشغل'] } : null) } })
  assert.match((await twice.message.send({ app: 'whatsapp', to: 'منى', text: 'أهلًا' }, options())).text, /فيه كذا واحد: منى علي، منى الشغل/)
  assert.deepEqual(twice.chat.sent, [])
  for (const [written, wanted, yes] of [['ماما ❤️', 'ماما', true], ['أمي', 'ماما', true], ['Mom', 'أمي', true], ['ماما أحمد', 'ماما', false], ['Dad', 'ماما', false], ['', 'ماما', false], ['أحمد', 'احمد', true], ['محمود', 'محمد', false]]) assert.equal(sameName(written, wanted), yes, `${written} / ${wanted}`)
})

test('a place on the screen is a place on the screen', () => {
  assert.deepEqual(readPlace({ x: 12, y: 990, label: 'Send' }), { x: 12, y: 990, name: 'Send' })
  assert.deepEqual(readPlace({ missing: 'افتح زوم الأول' }), { missing: 'افتح زوم الأول' })
  for (const wrong of [{}, { x: 1200, y: 10 }, { x: '5', y: 5 }, null]) assert.throws(() => readPlace(wrong), BrainError)
})

test('the link of a meeting goes into the message after it, and into a later one', async () => {
  const sent = []
  const copied = []
  let link = LINK
  let clock = 0
  const doer = createDoer({
    now: () => clock, copy: async (text) => copied.push(text),
    meeting: async () => ({ ok: true, text: 'عملت الميتنج على زوم', link }), chat: { send: async (it) => (sent.push([it.to, it.text]), { ok: true, text: `بعتّها ${forWhom(it.to)} على الواتساب` }) },
  })
  const run = (steps) => doer(steps, { request: 'الطلب' })
  const whole = await run(quickIntent('افتحي زوم واعملي ميتنج وابعتيه على الواتساب لماما'))
  assert.deepEqual([whole.ok, whole.text, sent], [true, 'عملت الميتنج على زوم، بعتّها لماما على الواتساب', [['ماما', LINK]]])
  await run([{ do: 'message', app: 'whatsapp', to: 'بابا', text: 'تعالى على {link}' }])
  assert.deepEqual(sent[1], ['بابا', 'تعالى على ' + LINK])
  assert.equal((await run([{ do: 'meeting', app: 'zoom' }])).message, LINK)
  assert.deepEqual(copied, [LINK])
  // Without a link nothing is sent, and what was done is said.
  link = ''
  assert.match((await run(quickIntent('افتحي زوم واعملي ميتنج وابعتيه على الواتساب لماما'))).text, /^عملت الميتنج على زوم، بس مقدرتش آخد اللينك/)
  // Models that are busy do not hide what was done before.
  const busy = createDoer({ meeting: async () => ({ ok: true, text: 'عملت الميتنج على زوم', link: LINK }), chat: { send: async () => { throw new BrainError('busy') } } })
  const half = await busy(quickIntent('افتحي زوم واعملي ميتنج وابعتيه على الواتساب لماما'), { request: 'الطلب' })
  assert.deepEqual([half.ok, half.text], [false, 'عملت الميتنج على زوم. بس natta:busy'])
  clock = 4 * 3_600_000
  assert.match((await run([{ do: 'message', app: 'whatsapp', to: 'بابا', text: '{link}' }])).text, /مفيش لينك/)
  assert.equal(sent.length, 2)
})

test('things to open start at the same time, and one that is missing does not hold up the others', async () => {
  let running = 0
  let most = 0
  const opened = []
  const slow = async (name) => {
    most = Math.max(most, ++running)
    await new Promise((next) => setTimeout(next, 15))
    running--
    opened.push(name)
  }
  const doer = createDoer({
    openApp: async (name) => (await slow(name), { missing: name === 'اسبوتنيك' }), openUrl: slow, system: async ({ folder }) => slow(folder),
    copy: async () => {}, paste: async () => (opened.push('paste'), true), pause: async () => {},
    openIn: async ({ url }) => slow(url), browserHistory: { pages: async () => [{ title: 'تقرير.pdf', url: 'file:///C:/a.pdf', kind: 'file', at: 9, browser: 'edge' }, { title: 'يوتيوب', url: 'https://www.youtube.com/', kind: 'page', at: 5, browser: 'edge' }], program: () => '' },
  })
  const run = (steps) => doer(steps, { request: 'الطلب' })
  const all = await run(openings('افتحي إيدج على آخر ملف في الهيستوري وافتحي زوم والتنزيلات', splitTasks))
  assert.deepEqual([all.ok, all.text, most], [true, 'فتحت «تقرير.pdf» على إيدج وزوم والتنزيلات', 3])
  assert.equal(all.private, true, 'a page out of the history is not told to a model later')
  assert.deepEqual(all.items.map(({ name }) => name), ['تقرير.pdf', 'يوتيوب'])
  const some = await run([{ do: 'app', name: 'زوم' }, { do: 'app', name: 'اسبوتنيك' }, { do: 'app', name: 'كروم' }])
  assert.deepEqual([some.ok, some.text], [false, 'فتحت زوم وكروم. بس مش لاقية اسبوتنيك على الجهاز. لو عايزه، قول لي أنزّله.'])
  // What needs a window in front gets the last one, after the others.
  opened.length = most = 0
  await run([{ do: 'app', name: 'زوم' }, { do: 'app', name: 'كروم' }, { do: 'app', name: 'المفكرة' }, { do: 'write', text: 'أهلًا' }])
  assert.deepEqual([opened.slice(-2), most], [['المفكرة', 'paste'], 2])
  assert.equal(openedText(['فتحت زوم', 'شغّلت الراديو', 'فتحت كروم']), 'فتحت زوم وكروم، شغّلت الراديو')
})

test('the history of a browser: the last page, the last file, nothing that is gone, and no copy stays behind', async (t) => {
  const { DatabaseSync } = await import('node:sqlite').catch(() => ({}))
  if (!DatabaseSync) return t.skip('this Node has no SQLite')
  const home = mkdtempSync(join(tmpdir(), 'natta-home-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const temp = join(home, 'temp')
  mkdirSync(temp)
  const report = join(home, 'report.pdf')
  writeFileSync(report, 'x')
  const base = process.platform === 'win32' ? ['Microsoft', 'Edge', 'User Data'] : ['.config', 'microsoft-edge']
  const now = Math.floor(Date.now() / 1000)
  const profile = (name, rows) => {
    const folder = join(home, ...base, name)
    mkdirSync(folder, { recursive: true })
    const db = new DatabaseSync(join(folder, 'History'))
    db.exec('CREATE TABLE urls(id INTEGER PRIMARY KEY, url TEXT, title TEXT, hidden INTEGER DEFAULT 0); CREATE TABLE visits(id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER)')
    for (const [i, [url, title, minutes, hidden = 0]] of rows.entries()) {
      db.prepare('INSERT INTO urls VALUES(?,?,?,?)').run(i + 1, url, title, hidden)
      db.prepare('INSERT INTO visits(url, visit_time) VALUES(?,?)').run(i + 1, (BigInt(now - minutes * 60) + 11644473600n) * 1000000n)
    }
    db.close()
  }
  profile('Default', [['https://www.youtube.com/watch?v=abc', 'أغنية - YouTube', 90], [pathToFileURL(report).href, 'تقرير', 30], ['edge://settings', 'Settings', 1], [pathToFileURL(join(home, 'gone.pdf')).href, 'gone', 2], ['https://hidden.example/', 'x', 0, 1]])
  profile('Profile 1', [['https://www.bbc.com/arabic', 'BBC عربي', 5]])
  const history = createBrowserHistory({ home, temp, env: { LOCALAPPDATA: home, HOME: home } })
  const pages = await history.pages('edge')
  assert.deepEqual(pages.map(({ title, kind, profile: where }) => [title, kind, where]), [['BBC عربي', 'page', 'Profile 1'], ['تقرير', 'file', 'Default'], ['أغنية - YouTube', 'video', 'Default']])
  assert.deepEqual([{}, { what: 'file' }, { what: 'video' }, { query: 'bbc' }, { query: 'مفيش' }].map((it) => choose(pages, it)?.title), ['BBC عربي', 'تقرير', 'أغنية - YouTube', 'BBC عربي', undefined])
  assert.deepEqual(await history.pages('chrome'), [])
  assert.equal((await history.pages('')).length, 3)
  assert.deepEqual(readdirSync(temp), [])
  assert.ok(existsSync(join(home, ...base, 'Default', 'History')))
  // Never another computer, never a script, never a password in an address.
  const never = [['file://server/share/a.pdf', 'a'], ['javascript:alert(1)', 'b'], ['https://user:pass@example.com/', 'c'], ['data:text/html,x', 'd']]
  assert.deepEqual(pagesOf(never.map(([url, title]) => ({ url, title, at: 1 })), { exists: () => true, platform: 'win32' }), [])
})

test('an answer in words needs no name, and what is not understood is listened to again', async () => {
  const log = []
  const given = []
  let asking = true
  const listener = createListener({
    isKnown: () => false, onRequest: (text) => log.push(['request', text]), onIgnored: () => log.push('ignored'), onStop: () => log.push('stop'), onAnswer: () => log.push('answer'),
    context: () => ({ asking, working: true, reply: asking ? (text) => Boolean(readDevices(text) && given.push(readDevices(text))) : null }),
    hearing: { available: () => true, hear: async (_samples, { guess }) => ({ text: guess === 'اقفل الكم را بص' ? 'اقفلي الكاميرا بس' : 'كلام تاني خالص', steps: null, called: false }) },
  })
  const say = async (text) => {
    void listener.heard({ text, samples: new Float32Array(16000) })
    await listener.idle()
  }
  await say('اقفليهم')
  await say('اقفل الكم را بص')
  await say('يا جماعة نبدأ')
  await say('وقفي')
  assert.deepEqual(given, [{ mic: 'off', camera: 'off' }, { mic: 'keep', camera: 'off' }])
  assert.deepEqual(log, ['ignored', 'stop'])
  asking = false
  await say('اقفليهم')
  assert.equal(given.length, 2)
})

test('what a model may say about meetings, messages and the history', () => {
  const read = (...steps) => readSteps({ steps })
  assert.deepEqual(read({ do: 'meeting', app: 'zoom', mic: 'off', camera: 'yes' }, { do: 'message', app: 'sms', to: ' ماما ', text: 'أهلًا\nيا ماما' }), [{ do: 'meeting', app: 'zoom', mic: 'off' }, { do: 'message', app: 'whatsapp', to: 'ماما', text: 'أهلًا\nيا ماما' }])
  assert.deepEqual(read({ do: 'history', browser: 'Microsoft Edge', what: 'tab' }), [{ do: 'history', browser: 'edge', what: 'page', query: '' }])
  assert.throws(() => read({ do: 'message', app: 'whatsapp', to: '', text: 'x' }), BrainError)
})
