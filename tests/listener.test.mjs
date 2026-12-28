import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arabicAddress, canonicalCommand } from '../src/arabic.mjs'
import { createListener, AWAKE_MS } from '../src/listener.mjs'
import { likeness, nearest, soundsOf } from '../src/spoken.mjs'
import { parseSystemCommand } from '../src/system-commands.mjs'
import { findName, soundsLikeRequest } from '../src/wake.mjs'

const isKnown = (text) => Boolean(parseSystemCommand(text) || arabicAddress(text) || canonicalCommand(text))
const PHRASES = [
  ...['يوتيوب', 'جوجل', 'فيسبوك', 'واتساب'].map((name) => ({ text: 'افتحي ' + name })),
  { text: 'علي الصوت' }, { text: 'وطي الصوت شوية', means: 'down' }, { text: 'وطي الصوت', means: 'down' }, { text: 'خدي سكرين شوت' }, { text: 'اقفلي الجهاز', careful: true },
]

function room({ hears = null, context = {}, ...options } = {}) {
  let clock = 0
  const alarms = new Map()
  let id = 0
  const log = []
  const state = { ...context }
  const listener = createListener({
    isKnown, phrases: () => PHRASES, context: () => state, now: () => clock,
    hearing: hears && { available: () => true, hear: async (_samples, { guess }) => (log.push('cloud'), hears(guess)) },
    timers: { set: (run, ms) => (alarms.set(++id, { run, at: clock + ms }), id), clear: (key) => alarms.delete(key) },
    onRequest: (text, { source }) => log.push(['request', text, source]), onAwake: (on) => log.push(on ? 'awake' : 'asleep'),
    onAnswer: (yes) => log.push(yes ? 'yes' : 'no'), onStop: () => log.push('stop'), onLost: () => log.push('lost'), onIgnored: () => log.push('ignored'), ...options,
  })
  const pass = async (ms) => {
    clock += ms
    for (const [key, { run, at }] of [...alarms]) if (at <= clock && alarms.delete(key)) run()
    await new Promise(setImmediate)
    await listener.idle()
  }
  const say = async (text) => {
    void listener.heard({ text, samples: new Float32Array(16000) })
    await listener.idle()
    await new Promise(setImmediate)
    return log.splice(0)
  }
  const requests = (events) => events.filter(Array.isArray).map(([, text]) => text)
  return { listener, say, pass, state, log, requests }
}

test('the name is found however a small recognizer spells it', () => {
  for (const heard of ['يا نطة افتحي يوتيوب', 'يا نقطة افتحي يوتيوب', 'يَا نُطْقَةُ افتحي يوتيوب', 'يا نطا افتحي يوتيوب', 'يا نقّة افتحي يوتيوب', 'اسمعي يا نطة. افتحي يوتيوب']) {
    const { level, rest } = findName(heard)
    assert.equal(level, 'sure', heard)
    assert.equal(rest, 'افتحي يوتيوب', heard)
  }
  assert.deepEqual(findName('افتحي يوتيوب يا نطة'), { level: 'sure', rest: 'افتحي يوتيوب' })
  assert.deepEqual(findName('يا نطة'), { level: 'sure', rest: '' })
  assert.deepEqual(findName('نطة، الساعة 7:30 صحيني'), { level: 'sure', rest: 'الساعة 7:30 صحيني' })
  assert.equal(findName('نقطة افتحي يوتيوب').level, 'maybe')
})

test('ordinary talk never contains the name', () => {
  for (const talk of ['فيه نقطة مهمة لازم نتكلم فيها', 'القطة نطت من على السور', 'اشتريت شنطة جديدة امبارح', 'يا نهار أبيض', 'يا ناس اسمعوا', 'يا نور تعالي هنا', 'يا نبيل فين المفاتيح', 'يا لطيف',
    'عندي خطة حلوة للسفر', 'اعمل سلطة خضرا', 'يا نقيب أحمد', 'أنا رايح الشغل دلوقتي', 'يا نادية', 'يا نجم النجوم', 'افتحي الباب يا ماما', 'المحطة الجاية فين']) assert.equal(findName(talk), null, talk)
})

test('sounds decide when the letters are wrong', () => {
  assert.equal(nearest('يا نقفت حي جوجل', PHRASES, { lead: ['يا نطة '], least: 0.62 }).text, 'افتحي جوجل')
  assert.equal(nearest('نطف تحيوتيوب', PHRASES, { lead: ['نطة '], least: 0.62 }).text, 'افتحي يوتيوب')
  assert.equal(nearest('نظف خدي سكرين شوت', PHRASES, { lead: ['نطة '], least: 0.62 }).text, 'خدي سكرين شوت')
  assert.equal(nearest('عايزين ناكل ايه النهارده', PHRASES, { lead: ['', 'يا نطة '], least: 0.6 }), null)
  assert.equal(likeness(soundsOf('وطي الصوت'), soundsOf('وَطِّي الصُّوت')), 1)
})

test('hundreds of sentences in the room pass without anything happening', async () => {
  const { say } = room({ hears: () => assert.fail('nothing may leave the computer') })
  for (const talk of ['إيه رأيك نطلب بيتزا', 'أنا رايح الشغل دلوقتي', 'افتحي الباب يا ماما', 'افتح يوتيوب', 'اقفل الجهاز', 'وقف', 'أيوه', 'الجو النهارده حر جدا']) assert.deepEqual(await say(talk), ['ignored'], talk)
})

test('"يا نطة افتحي يوتيوب" runs at once, without any model', async () => {
  const { say, requests } = room()
  assert.deepEqual(requests(await say('يا نطة افتحي يوتيوب')), ['افتحي يوتيوب'])
  assert.deepEqual(requests(await say('يا نقفت حي جوجل')), ['افتحي جوجل'])
  assert.deepEqual(requests(await say('علي الصوت يا نطة')), ['علي الصوت'])
})

test('the name alone wakes her for a moment, and then the name is not needed', async () => {
  const { say, pass, requests } = room()
  assert.deepEqual(await say('يا نطة'), ['awake'])
  await pass(3000)
  assert.deepEqual(requests(await say('افتحي فيسبوك')), ['افتحي فيسبوك'])
  assert.deepEqual(await say('يا نطة'), ['awake'])
  await pass(AWAKE_MS + 100)
  assert.deepEqual((await say('هات الميه من عندك')).filter((event) => event !== 'asleep'), ['ignored'])
})

test('a harder request is listened to again by a connected model', async () => {
  const { say, requests } = room({ hears: () => ({ text: 'يا نطة ابعتي لمحمد على الواتساب إني هتأخر ربع ساعة', called: true }) })
  const events = await say('يا نقطة ابعت المحمد على الواتس ابني هتاخر')
  assert.ok(events.includes('cloud'))
  assert.deepEqual(requests(events), ['ابعتي لمحمد على الواتساب إني هتأخر ربع ساعة'])
})

test('something that only resembles the name is checked first and dropped when it was not', async () => {
  const not = room({ hears: () => ({ text: 'نقطة مهمة جدا في الموضوع', called: false }) })
  assert.deepEqual(await not.say('نقطة مهمة جدا في الموضوع'), ['cloud', 'ignored'])
  const was = room({ hears: () => ({ text: 'نطة دوري على سعر الدهب', called: true }) })
  assert.deepEqual(was.requests(await was.say('نقف دور يعلي سعر الدهب')), ['دوري على سعر الدهب'])
  const alone = room()
  assert.deepEqual(await alone.say('نقطة مهمة جدا في الموضوع'), ['ignored'], 'without a model a doubtful name does nothing')
})

test('when the model that listens is away, what was heard here is used', async () => {
  const { say, requests } = room({ hears: () => Promise.reject(Error('offline')) })
  assert.deepEqual(requests(await say('يا نطة ابعتي رسالة لمحمد')), ['ابعتي رسالة لمحمد'])
  assert.ok((await say('يا نطة همم')).includes('lost'))
})

test('answers and "وقفي" need no name while she is asking or working, and only then', async () => {
  const { say, state } = room()
  state.asking = true
  assert.deepEqual(await say('أيوه'), ['yes'])
  assert.deepEqual(await say('لأ'), ['no'])
  assert.deepEqual(await say('يا نطة لأ'), ['no'])
  state.asking = false
  state.working = true
  assert.deepEqual(await say('خلاص'), ['stop'])
  assert.deepEqual(await say('وقفي'), ['stop'])
  assert.deepEqual(await say('إيه الأخبار'), ['ignored'])
  state.working = false
  assert.deepEqual(await say('وقفي'), ['ignored'])
})

test('a pause in the middle of a sentence does not cut it in half', async () => {
  const { say, pass, requests, log } = room({ hears: (guess) => ({ text: guess, called: true }) })
  assert.deepEqual(await say('يا نطة افتحي'), [])
  assert.deepEqual(requests(await say('يوتيوب')), ['افتحي يوتيوب'])
  assert.deepEqual(await say('يا نطة دوري على'), [])
  await pass(2000)
  assert.equal(requests(log.splice(0)).length, 1, 'after a while the unfinished sentence is used as it is')
})

test('right after a task a clear command works without the name', async () => {
  const { say, pass, requests } = room()
  await say('يا نطة افتحي يوتيوب')
  await pass(2000)
  assert.deepEqual(requests(await say('علي الصوت')), ['علي الصوت'])
  assert.deepEqual(await say('تعالى شوف ده'), ['ignored'])
  await pass(20_000)
  assert.deepEqual(await say('علي الصوت'), ['ignored'])
})

test('shutting the computer down is never a guess', async () => {
  const { say, requests } = room()
  assert.deepEqual(requests(await say('يا نطة اقفلي الجهاز')), ['اقفلي الجهاز'])
  const doubtful = requests(await say('يعني أضعك في الجهاز'))
  assert.equal(doubtful.includes('اقفلي الجهاز'), false)
})

test('people can switch the name off: then commands count and chatter still does not', async () => {
  const { say, requests } = room({ needName: () => false, hears: (guess) => ({ text: guess, called: false }) })
  assert.deepEqual(requests(await say('افتحي يوتيوب')), ['افتحي يوتيوب'])
  assert.deepEqual(requests(await say('دوري على تذاكر طيران للغردقة')), ['دوري على تذاكر طيران للغردقة'])
  assert.ok((await say('الولد ده شكله تعبان')).includes('ignored'))
})

test('requests are told from remarks', () => {
  for (const text of ['افتحي النوت باد', 'ممكن تدوري على مطعم', 'اكتبيلي رسالة', 'الساعة كام', 'عايزك تشغلي أغنية']) assert.equal(soundsLikeRequest(text), true, text)
  for (const text of ['مهمة جدا في الموضوع', 'الولد ده شكله تعبان', '']) assert.equal(soundsLikeRequest(text), false, text)
})

test('"متأكد؟" is answered by voice, without the name and without the mouse', async () => {
  const answers = []
  const quiet = []
  const listener = (context) => createListener({ isKnown: () => false, context: () => context, onAnswer: (yes) => answers.push(yes), onQuiet: () => quiet.push(1), onIgnored: () => answers.push('ignored') })
  const samples = new Float32Array(8000)
  for (const text of ['متأكد', 'أيوه متأكد', 'اه متأكدة يا نطة', 'أكيد', 'يا نطة متأكد', 'طبعا', 'اقفليه']) await listener({ asking: true }).heard({ text, samples })
  assert.deepEqual(answers.splice(0), Array(7).fill(true))
  for (const text of ['لأ', 'لا مش عايز', 'بلاش', 'مش متأكد', 'لا متقفليش']) await listener({ asking: true }).heard({ text, samples })
  assert.deepEqual(answers.splice(0), Array(5).fill(false))
  await listener({}).heard({ text: 'متأكد', samples })
  assert.deepEqual(answers.splice(0), ['ignored'], 'nobody asked, so it was said to somebody else')
  await listener({ ringing: true }).heard({ text: 'تمام', samples })
  assert.deepEqual([answers, quiet], [[], [1]])
})
