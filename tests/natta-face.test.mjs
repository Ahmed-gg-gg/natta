import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.location ??= { search: '?lang=ar' }
globalThis.document ??= { documentElement: { lang: 'ar' } }
const { askText, doneText, engineText, keyState, NOTE, PROVIDER, reason, secondsText, workText } = await import('../ui/natta/copy.mjs')
const { faceOf, stays } = await import('../ui/natta/face.mjs')

const view = (patch = {}) => ({ task: { phase: 'idle', text: '' }, queue: null, voice: 'idle', note: null, mic: { on: true, state: 'on' }, ears: 'ready', history: [], ...patch })
const face = (patch, extra) => faceOf({ view: view(patch), ...extra })
const FOREIGN = /\p{Script=Han}|natta:|undefined|null|NaN/u

test('the island is a small pill until there is something to say', () => {
  assert.equal(face({}).kind, 'idle')
  assert.equal(face({}).size, 'pill')
  assert.equal(face({}, { speaking: true }).kind, 'speaking')
  assert.equal(face({ mic: { on: false, state: 'off' } }, { speaking: true }).kind, 'idle', 'a closed microphone never looks as if it listened')
  assert.equal(face({ mic: { on: false, state: 'off' } }).quiet, true)
  assert.equal(face({ voice: 'awake' }).title, 'سامعاك…')
  assert.equal(face({ voice: 'understanding' }).kind, 'understanding')
})

test('a question for the person comes before everything else', () => {
  const task = { phase: 'review', id: 5, text: 'Shut down the computer', until: Date.now() + 9000, countdownMs: 10_000 }
  const asking = face({ task, voice: 'awake', note: { id: 1, at: Date.now(), code: 'lost' } }, { open: true, speaking: true })
  assert.equal(asking.kind, 'review')
  assert.equal(asking.title, 'بقفل الجهاز')
  assert.match(asking.text, /\{n\}/)
  assert.equal(face({ task: { ...task, text: '', message: { recipient: 'محمد', text: 'هتأخر' } } }).yes, 'ابعتيها')
})

test('a finished sentence stays long enough to be read and then leaves by itself', () => {
  const at = Date.now()
  const short = face({ task: { phase: 'done', text: 'Opened · يوتيوب', at } })
  assert.equal(short.title, 'تمام، فتحت يوتيوب.')
  assert.equal(short.size, 'wide')
  assert.equal(face({ task: { phase: 'done', text: 'Opened · يوتيوب', at } }, { now: at + 20_000 }).kind, 'idle')
  const long = face({ task: { phase: 'done', text: 'سعر جرام الدهب عيار 21 النهارده حوالي 6240 جنيه، وعيار 24 حوالي 7130 جنيه.', at, fromModel: true } })
  assert.equal(long.size, 'card')
  assert.ok(stays('أ'.repeat(200)) > stays('تمام.'))
  assert.equal(face({ task: { phase: 'error', text: 'natta:busy', at } }).title, 'منفعتش')
  assert.equal(face({ task: { phase: 'done', text: 'تمام', at } }, { dismissed: 'done' + at }).kind, 'idle')
})

test('a small thing on the side is confirmed, and then the island shows the big one again', () => {
  const at = Date.now()
  const running = { phase: 'running', text: 'Open · جوجل' }
  const note = { id: 3, at, code: 'done', text: 'Volume 30%' }
  const shown = face({ task: running, note })
  assert.equal(shown.kind, 'done')
  assert.match(shown.title, /30/)
  assert.doesNotMatch(shown.title, FOREIGN)
  assert.equal(face({ task: running, note }, { now: at + 20_000 }).kind, 'working')
  assert.equal(face({ task: running, note }, { dismissed: 'note3' }).kind, 'working')
  assert.equal(face({ task: running, note: { ...note, code: 'failed', text: 'That program is not open.' } }).kind, 'error')
})

test('several tasks show how far she is', () => {
  const queue = { active: true, items: [{ goal: 'a', status: 'done' }, { goal: 'b', status: 'running' }, { goal: 'c', status: 'waiting' }] }
  assert.equal(face({ task: { phase: 'running', text: 'Open · جوجل' }, queue }).step, '2/3')
  assert.equal(face({ queue: { held: { reason: 'condition', goal: 'c' }, items: [] } }).kind, 'held')
})

test('nobody ever reads a raw code, an engine word or a foreign letter', () => {
  const engine = ['点击 (120, 300) · Save', '输入 “مرحبا”', '按下 enter', '按下 primary+shift+z', '向下滚动', '拖动 (1, 2)', 'Open · https://www.youtube.com/results?search_query=x', 'Close · chrome', 'Take a screenshot', '正在思考', '已由你接管', '', undefined, null]
  for (const text of engine) {
    assert.doesNotMatch(workText(text), FOREIGN, String(text))
    assert.ok(workText(text).length > 2)
    assert.doesNotMatch(engineText(text), FOREIGN, String(text))
    assert.doesNotMatch(Object.values(askText({ text, review: text })).join(' '), FOREIGN, String(text))
    assert.doesNotMatch(doneText({ text }), FOREIGN, String(text))
  }
  for (const code of ['no-key', 'key', 'credit', 'offline', 'busy', 'slow', 'quota', 'quota-day', 'gone', 'invalid', 'region', 'anything-new']) assert.doesNotMatch(engineText('natta:' + code), FOREIGN, code)
  assert.equal(workText('Open · https://www.youtube.com/results?search_query=x'), 'بفتح youtube.com…')
  assert.equal(workText('打开应用：Google Chrome'), 'بفتح Google Chrome…')
  assert.deepEqual(askText({ text: 'undefined', review: '打开应用：Google Chrome' }), { title: 'أفتح ده؟', text: 'Google Chrome', why: '', yes: 'أيوه، افتحيه' })
})

test('each key says in plain words what is going on', () => {
  for (const provider of Object.keys(PROVIDER)) {
    assert.equal(keyState({ connected: false }, provider).tone, 'none')
    assert.equal(keyState({ connected: true, checking: true, state: 'unknown' }, provider).tone, 'wait')
    assert.equal(keyState({ connected: true, state: 'ok', ms: 1240 }, provider).tone, 'good')
    assert.equal(keyState({ connected: true, state: 'key' }, provider).tone, 'bad')
    // A right key whose models are busy is not a broken key. This is what went wrong in 1.2.
    for (const state of ['slow', 'busy', 'quota', 'gone', 'invalid']) {
      const shown = keyState({ connected: true, state }, provider)
      assert.equal(shown.tone, 'warn')
      assert.match(shown.text, /المفتاح سليم/)
    }
    assert.match(keyState({ connected: true, state: 'credit' }, provider).text, /رصيد/)
    assert.doesNotMatch(reason('region', provider), FOREIGN)
  }
})

test('numbers are said the Egyptian way', () => {
  assert.deepEqual([1, 2, 3, 10, 11].map(secondsText), ['ثانية', 'ثانيتين', '3 ثواني', '10 ثواني', '11 ثانية'])
  for (const text of Object.values(NOTE)) assert.doesNotMatch(text, FOREIGN)
})

test('a problem in the middle of a job is said in words, after what was done', async () => {
  const { engineText } = await import('../ui/natta/copy.mjs')
  for (const code of ['stuck', 'invalid', 'gone', 'offline', 'busy']) {
    const said = engineText(`فتحت زوم. بس natta:${code}`)
    assert.match(said, /^فتحت زوم\. بس [\u0600-\u06ff]/, code)
    assert.doesNotMatch(said, /natta:|undefined/, code)
  }
})

test('the question about the microphone is for the voice, with buttons only when nobody can be heard', () => {
  const task = { phase: 'review', id: 'mine-1', text: '', question: { what: 'devices' } }
  const view = (mic) => ({ task, queue: null, voice: 'idle', note: null, mic, ringing: null, history: [] })
  const heard = faceOf({ view: view({ on: true, state: 'on' }) })
  assert.deepEqual([heard.kind, heard.spoken, heard.title], ['review', true, 'أقفل المايك والكاميرا؟'])
  const deaf = faceOf({ view: view({ on: false, state: 'off' }) })
  assert.deepEqual([deaf.spoken, deaf.yes, deaf.no], [undefined, 'اقفليهم', 'سيبيهم'])
})
