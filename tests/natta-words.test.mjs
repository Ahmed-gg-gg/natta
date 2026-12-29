// What people say most, understood without any model: at once, for nothing, and without the internet.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDoer, whenText } from '../desktop/doer.mjs'
import { readSteps } from '../desktop/mind.mjs'
import { quickIntent } from '../src/quick-intents.mjs'

const kinds = (said) => quickIntent(said)?.map((step) => step.do).join('+') ?? null

test('messages, calls and what somebody wrote', () => {
  const message = (said) => {
    const [{ do: kind, app, to, text }] = quickIntent(said)
    return [kind, app, to, text]
  }
  assert.deepEqual(message('ابعتي لماما على الواتساب إني وصلت'), ['message', 'whatsapp', 'ماما', 'وصلت'])
  assert.deepEqual(message('ابعتي لأحمد سمير على الواتساب وقوليله الميعاد بكرة'), ['message', 'whatsapp', 'أحمد سمير', 'الميعاد بكرة'])
  assert.deepEqual(message('ابعتي رسالة لمنى على التليجرام قوليلها كل سنة وانتي طيبة'), ['message', 'telegram', 'منى', 'كل سنة وانتي طيبة'])
  assert.deepEqual(quickIntent('كلمي ماما فيديو على الواتساب'), [{ do: 'call', app: 'whatsapp', to: 'ماما', video: true }])
  assert.deepEqual(quickIntent('اقري آخر رسالة من ماما'), [{ do: 'chat-read', app: 'whatsapp', from: 'ماما' }])
  assert.deepEqual(quickIntent('مين بعتلي على الواتساب؟'), [{ do: 'chat-read', app: 'whatsapp', from: '' }])
  // Two people, a file, a link, another job behind it: somebody has to think about that.
  for (const said of ['ابعتي لماما وبابا على الواتساب إني وصلت', 'ابعتي لأحمد على الواتساب اللينك', 'ابعتي الملف لأحمد', 'ابعتي لماما على الواتساب', 'ابعتي لماما على الواتساب إني وصلت وبعدين افتحي يوتيوب', 'ابعتي إيميل لأحمد', 'كلمي كلود', 'كلمني عن الفضاء', 'الرسالة دي معناها إيه', 'ابعتي لكل الناس إني جيت']) assert.equal(kinds(said), null, said)
})

test('own commands, times, memory, lists and the day', () => {
  const says = {
    'لما أقول وضع الشغل افتحي زوم وكروم ووطي الصوت': 'routine', 'لما أقولك أنا ماشي اقفلي كل البرامج ونيمي الجهاز': 'routine', 'كل يوم الساعة 9 الصبح قولي لي الجو': 'routine', 'كل يوم جمعة الساعة 11 الصبح شغلي سورة الكهف': 'routine',
    'أول ما الجهاز يفتح افتحي كروم والواتساب': 'routine', 'وريني أوامري': 'routines', 'امسحي أمر وضع الشغل': 'routine-remove', 'افتكري إن اسم مديري أحمد سمير': 'remember', 'إيه اللي فاكراه عني؟': 'memories', 'انسي اسم مديري': 'forget',
    'ضيفي لبن وعيش وجبنة لقايمة الطلبات': 'list', 'ضيفي عيش للقايمة': 'list', 'إيه اللي في قايمة الطلبات؟': 'list', 'شيلي اللبن من القايمة': 'list', 'امسحي قايمة الطلبات': 'list', 'ملخص اليوم': 'brief', 'عندي إيه النهارده؟': 'brief', 'بتعملي إيه دلوقتي؟': 'jobs', 'بتعملي إيه؟': 'abilities',
  }
  for (const [said, kind] of Object.entries(says)) assert.equal(kinds(said), kind, said)
  assert.deepEqual(quickIntent('كل يوم جمعة الساعة 11 الصبح شغلي سورة الكهف')[0].when, { time: '11:00', days: [5] })
  assert.deepEqual(quickIntent('لما أقولك أنا ماشي اقفلي كل البرامج ونيمي الجهاز')[0].say, 'أنا ماشي')
  assert.deepEqual([whenText({ time: '09:00', days: [] }), whenText({ time: '20:30', days: [4, 5] }), whenText({ start: true }), whenText({ battery: 20 })].map((text) => text.replace(/\u200f/g, '')), ['كل يوم الساعة 9:00 ص', 'كل الخميس والجمعة الساعة 8:30 م', 'أول ما الجهاز يفتح', 'لما البطارية توصل 20%'])
})

test('a day that a model counted wrongly is the next one of its kind', async () => {
  const now = new Date(2026, 11, 29, 2, 0).getTime() // a Tuesday
  const opened = []
  const reminders = []
  const doer = createDoer({ now: () => now, openUrl: async (url) => void opened.push(url), reminders: { add: (item) => (reminders.push(item), { id: 1, ...item }) } })
  const [step] = readSteps({ steps: [{ do: 'event', title: 'الدكتور', at: '2026-12-27T18:00' }] })
  const said = await doer([step], { request: 'اعملي ميعاد مع الدكتور يوم الأحد الساعة 6' })
  assert.equal(said.ok, true)
  assert.match(said.text, /3 يناير/)
  assert.equal(new Date(reminders[0].at).getDate(), 3)
  assert.match(opened[0], /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=/)
  // Long ago is long ago.
  assert.equal((await doer([{ ...step, at: '2026-11-01T18:00' }], { request: 'x' })).ok, false)
})

test('halves of the screen are halves, and nonsense of a model is nothing', () => {
  const read = (step) => readSteps({ steps: [step, { do: 'say', text: 'x' }] })[0]
  assert.deepEqual(read({ do: 'arrange', windows: [{ name: 'Chrome', where: 'third-1' }, { name: 'Word', where: 'third-2' }] }).windows.map(({ where }) => where), ['left', 'right'])
  assert.deepEqual(read({ do: 'message', app: 'sms', to: ['ماما', 'ماما', ''], text: '', file: { made: true } }), { do: 'message', app: 'whatsapp', to: 'ماما', text: '', file: { made: true } })
  for (const step of [{ do: 'arrange', windows: [{ name: 'x', where: 'somewhere' }] }, { do: 'care', what: 'format' }, { do: 'message', to: [], text: 'x' }, { do: 'event', title: 'x', at: 'soon' }, { do: 'call', to: '' }, { do: 'routine', say: '', request: 'x' }]) assert.equal(read(step).do, 'say', JSON.stringify(step))
})
