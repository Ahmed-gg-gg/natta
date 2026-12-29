// "نطة اكتبي ورايا", the pen on the screen and the name without "يا".
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readDrawing } from '../desktop/board.mjs'
import { createHearing } from '../desktop/hearing.mjs'
import { createScribe } from '../desktop/scribe.mjs'
import { createListener } from '../src/listener.mjs'
import { quickIntent } from '../src/quick-intents.mjs'
import { findName } from '../src/wake.mjs'
import { startsWriting, stopsWriting, writes } from '../src/writing.mjs'

test('the sentences that begin and end dictation, and those that only look like them', () => {
  for (const text of ['نطة اكتبي ورايا', 'اكتبي ورايا', 'اكتبي اللي هقوله', 'اكتبي كل حاجة هقولها', 'ابدئي كتابة', 'هملي عليكي', 'عايز أملي عليكي']) assert.deepEqual(startsWriting(text), { app: '' }, text)
  assert.deepEqual(startsWriting('افتحي وورد واكتبي ورايا'), { app: 'word' })
  assert.deepEqual(startsWriting('افتحي الوورد عشان أملي عليكي'), { app: 'word' })
  assert.deepEqual(startsWriting('اكتبي ورايا في الباوربوينت'), { app: 'powerpoint' })
  assert.deepEqual(startsWriting('افتحي النوت باد واكتبي ورايا'), { app: 'notepad' })
  for (const text of ['اكتبي رسالة لمديري', 'افتحي الوورد واكتبي طلب إجازة', 'اكتبي مرحبا', 'افتحي وورد', 'املي', 'ورايا']) assert.equal(startsWriting(text), null, text)
  for (const text of ['خلاص كتابة', 'وقفي الكتابة', 'نطة خلاص', 'كفاية كتابة', 'بطلي كتابة']) assert.equal(stopsWriting(text), true, text)
  for (const text of ['خلاص', 'خلاص أنا مشيت', 'وقفي', 'الكتابة حلوة']) assert.equal(stopsWriting(text), false, text)
})

test('what is said is written, and what is said about the text is done', () => {
  assert.deepEqual(writes('السلام عليكم', { before: '' }), { text: 'السلام عليكم' })
  assert.deepEqual(writes('ورحمة الله', { before: 'م' }), { text: ' ورحمة الله' })
  assert.deepEqual(writes('نقطة', { before: 'م' }), { text: '.' })
  assert.deepEqual(writes('أنا رايح الشغل نقطة', { before: 'م' }), { text: ' أنا رايح الشغل.' })
  assert.deepEqual(writes('نطة', { before: 'م' }), { text: '.' })
  assert.deepEqual(writes('إزيك علامة استفهام'), { text: 'إزيك؟' })
  assert.deepEqual(writes('سطر جديد'), { text: '\n' })
  assert.deepEqual(writes('امسحي آخر جملة'), { undo: 'last' })
  assert.equal(writes('شريحة جديدة').slide, true)
  assert.equal(writes('احفظي').say, 'حفظت الملف')
  // The same words inside a sentence are part of it.
  for (const text of ['هو كبر الخط بتاعه', 'المدير قال احفظي الملف عندك', 'دي أهم نقطة في الموضوع كله']) assert.equal(writes(text).text, text)
})

/** A page that behaves like a text field. */
function paper({ hear = async () => null, front = () => 'WINWORD', blocked } = {}) {
  let text = ''
  const pressed = []
  const ended = []
  const states = []
  const scribe = createScribe({
    hear, front, blocked,
    type: async (words) => void (text += words),
    async strike(codes, held = []) {
      for (const code of codes) {
        if (code === 0x08 && !held.length) text = text.slice(0, -1)
        else if (code === 0x0d && !held.length) text += '\n'
        else pressed.push([...held, code])
      }
    },
    onState: (state) => states.push(state), onEnd: (end) => ended.push(end), timers: { set: () => 0, clear() {} },
  })
  return { scribe, pressed, ended, states, text: () => text }
}
const say = (scribe, ...sentences) => {
  for (const text of sentences) void scribe.heard({ text, samples: new Float32Array(8) })
  return scribe.idle()
}

test('sentences reach the page in the order they were said, however long it takes to understand each', async () => {
  const waits = { أولا: 60, ثانيا: 5, ثالثا: 25 }
  let at = 0
  const { scribe, text, ended } = paper({ hear: () => new Promise((done) => {
    const word = Object.keys(waits)[at++]
    setTimeout(() => done(word), waits[word])
  }) })
  scribe.start()
  await say(scribe, 'اولن', 'سانين', 'سطر جديد', 'سالسن')
  assert.equal(text(), 'أولا ثانيا\nثالثا')
  await say(scribe, 'خلاص كتابة', 'ده مش للورقة')
  assert.equal(text(), 'أولا ثانيا\nثالثا')
  assert.deepEqual(ended, [{ reason: 'asked', count: 4 }])
  assert.equal(scribe.active(), false)
})

test('dictation is heard by whoever writes speech down, and by a model that can listen when nobody does', async () => {
  const asked = []
  const world = (writer) => createHearing({
    hears: () => true, writes: () => Boolean(writer), transcribe: async (_wav, { use, hint }) => (asked.push([use, hint]), writer),
    ask: async (question) => (asked.push(['model', /quick mind/.test(question.system)]), { value: question.accept('{"text":"كلام للورقة","called":false}') }),
  }, { use: 'dictation' })
  assert.equal((await world('من الخدمة').hear(new Float32Array(9))).text, 'من الخدمة')
  assert.equal((await world(null).hear(new Float32Array(9), { guess: 'كلان' })).text, 'كلام للورقة')
  assert.deepEqual(asked, [['dictation', ''], ['model', false]], 'nobody expects her name or decides anything')
})

test('a pause is no full stop, and what the small recognizer could not read is listened to again', async () => {
  const words = ['إلى السيد المدير.', 'تحية طيبة وبعد،', 'إزيك؟', 'خلصت نقطة.']
  const { scribe, text } = paper({ hear: async () => words.shift() })
  scribe.start()
  await say(scribe, 'الي السيد', '', 'ازيك', 'خلصت')
  assert.equal(text(), 'إلى السيد المدير تحية طيبة وبعد إزيك؟ خلصت.')
})

test('taking back, saving, and a new slide', async () => {
  const { scribe, text, pressed } = paper({ front: () => 'POWERPNT PowerPoint' })
  scribe.start({ app: 'powerpoint' })
  await say(scribe, 'العنوان الكبير', 'كلام غلط', 'امسحي', 'احفظي', 'تحت العنوان', 'أول نقطة عندنا', 'شريحة جديدة', 'عنوان تاني')
  assert.equal(text(), 'العنوان الكبيرأول نقطة عندناعنوان تاني')
  assert.deepEqual(pressed, [[0x11, 0x53], [0x11, 0x0d], [0x11, 0x4d], [0x11, 0x0d]])
})

test('what is said while Word still opens is written as soon as it is there', async () => {
  let open
  const { scribe, text, states, pressed, ended } = paper({ front: () => 'POWERPNT' })
  scribe.start({ app: 'powerpoint', after: new Promise((done) => (open = done)) })
  const later = say(scribe, 'أول جملة', 'تاني جملة')
  await new Promise((done) => setTimeout(done, 20))
  assert.deepEqual([text(), states[0].opening], ['', true])
  open()
  await later
  assert.equal(text(), 'أول جملة تاني جملة')
  assert.deepEqual(pressed, [[0x11, 0x0d]], 'into the title of the slide')
  assert.equal(states.at(-1).opening, false)
  scribe.start({ app: 'word', after: Promise.reject(Error('no Word')) })
  await say(scribe, 'x')
  assert.equal(ended.at(-1).reason, 'page')
})

test('nothing is ever written where it could run as a command', async () => {
  const { scribe, text, ended } = paper({ blocked: () => 'terminal' })
  scribe.start()
  await say(scribe, 'امسح كل حاجة')
  assert.equal(text(), '')
  assert.deepEqual(ended, [{ reason: 'terminal', count: 0 }])
})

test('while she writes, only her name leads away from the page', async () => {
  const got = { page: [], asked: [] }
  let dictating = true
  const listener = createListener({
    isKnown: (text) => /يوتيوب/.test(text), context: () => ({ dictating }), onDictation: ({ text }) => got.page.push(text), onRequest: (text) => got.asked.push(text), timers: { set: () => 0, clear() {} },
  })
  for (const text of ['افتحي يوتيوب', 'نطة افتحي يوتيوب', 'القطة نطت و', 'نطة خلاص', 'نطة']) await listener.heard({ text, samples: new Float32Array(9) })
  assert.deepEqual(got, { page: ['افتحي يوتيوب', 'القطة نطت و', 'نطة خلاص', 'نطة'], asked: ['افتحي يوتيوب'] })
  dictating = false
  await listener.heard({ text: 'كلام عادي في الأوضة', samples: new Float32Array(9) })
  assert.equal(got.page.length, 4)
})

test('the name works without "يا", also when a small recognizer writes it in its own way', () => {
  for (const text of ['نطة', 'نقطة', 'نطقه.', 'نطف']) assert.equal(findName(text)?.level, 'sure', text)
  for (const [text, rest] of [['نطة افتحي يوتيوب', 'افتحي يوتيوب'], ['نطه وطي الصوت', 'وطي الصوت']]) assert.deepEqual(findName(text), { level: 'sure', rest })
  for (const text of ['نظف افتحي يوتيوب', 'نقطة علي الصوت', 'نضع وطي الصوت']) assert.equal(findName(text)?.level, 'maybe', text)
  for (const text of ['نقول إيه بس', 'نطلع امتى', 'نقدر نعمل كده', 'نظام الشغل اتغير', 'فيه نقطة مهمة لازم نتكلم فيها', 'القطة نطت من على السور']) assert.equal(findName(text), null, text)
})

test('two listeners that both heard something like her name are enough, one is not', async () => {
  const run = async (cloud) => {
    const asked = []
    const listener = createListener({ isKnown: () => false, hearing: { available: () => true, hear: async () => ({ text: cloud, called: false }) }, onRequest: (text) => asked.push(text), timers: { set: () => 0, clear() {} } })
    await listener.heard({ text: 'نظفت حيوتيوم', samples: new Float32Array(16000) })
    return asked
  }
  assert.deepEqual(await run('نقطة افتحي يوتيوب'), ['افتحي يوتيوب'])
  assert.deepEqual(await run('نظفت الحمام النهارده'), [])
})

test('a drawing holds only shapes inside the screen and harmless words', () => {
  const { items, say: words } = readDrawing({ say: 'اتفضل', items: [
    { shape: 'circle', x: 500, y: 40, w: 60, h: 40, text: '1. دوس هنا', color: 'red' }, { shape: 'arrow', x: 5000, y: -3, x2: 100, y2: 100 }, { shape: 'arrow', x: 1, y: 1 }, { shape: 'text', x: 1, y: 1 },
    { shape: 'path', d: 'M 1 2 L 3 4 Z', fill: 'yellow', color: 'nothing' }, { shape: 'path', d: 'M 1 2" onload="alert(1)' }, { shape: 'script', x: 1, y: 1 }, null,
  ] })
  assert.equal(words, 'اتفضل')
  assert.deepEqual(items.map(({ shape }) => shape), ['circle', 'arrow', 'path'])
  assert.deepEqual([items[1].x, items[1].y], [1, 0])
  assert.deepEqual([items[2].color, items[2].fill], ['blue', 'yellow'])
  assert.throws(() => readDrawing({ items: [] }), { code: 'invalid' })
})

test('things she does by herself need no model to be understood', () => {
  const cases = {
    'بتعرفي تعملي إيه؟': { do: 'abilities' }, 'إيه مميزاتك': { do: 'abilities' }, 'تقدري تعملي ايه': { do: 'abilities' }, 'ارسمي قطة على الشاشة': { do: 'draw', what: 'قطة' }, 'اكتبي على الشاشة أهلًا': { do: 'board', text: 'أهلًا' }, 'امسحي الرسم': { do: 'board-clear' },
    'شغلي إذاعة القرآن الكريم': { do: 'radio', name: 'إذاعة القرآن الكريم', english: 'Quran Cairo' }, 'وقفي الراديو': { do: 'radio-stop' }, 'وقفي المراقبة': { do: 'watch-stop' }, 'وصلتي لفين مع كلود': { do: 'watch-status' }, 'رجعي اللي عملتيه': { do: 'files-undo' }, 'إيه الألعاب اللي ببلاش دلوقتي': { do: 'games' },
  }
  for (const [text, step] of Object.entries(cases)) assert.deepEqual(quickIntent(text), [step], text)
  for (const text of ['بتعرفي تعملي كيكة؟', 'ارسمي لي صورة قطة', 'اكتبي رسالة لماما']) assert.equal(quickIntent(text), null, text)
})

test('said in Arabic and written in English, with orders about the text still in Arabic', async () => {
  assert.deepEqual([startsWriting('اكتبي ورايا بالإنجليزي'), startsWriting('افتحي وورد واكتبي ورايا إنجليزي'), startsWriting('اكتبي ورايا')], [{ app: '', to: 'en' }, { app: 'word', to: 'en' }, { app: '' }])
  assert.equal(startsWriting('اكتبي إيميل بالإنجليزي'), null)
  const typed = []
  const struck = []
  const scribe = createScribe({ hear: async (_, guess) => guess, type: async (text) => void typed.push(text), strike: async (codes) => void struck.push(codes[0]), translate: async (text, to) => (text.includes('غلط') ? Promise.reject(Error('busy')) : `${to}:${text.length}`) })
  scribe.start({ to: 'en' })
  for (const text of ['السلام عليكم', 'سطر جديد', 'أنا تعبان النهارده', 'عنوان', 'جملة غلط', 'نقطة']) scribe.heard({ text, samples: null })
  await scribe.idle()
  assert.deepEqual(typed, ['en:12', 'en:18', '.'])
  assert.deepEqual(struck, [0x0d, 0x31])
  assert.equal(scribe.active(), true)
})
