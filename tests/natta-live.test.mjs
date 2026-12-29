// What goes on right now: subtitles, minutes, numbers on buttons, windows side by side, the care of the computer.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createCare } from '../desktop/care.mjs'
import { createListening } from '../desktop/listening.mjs'
import { createCutter } from '../desktop/live-capture.mjs'
import { controlNamed, createNumbers } from '../desktop/numbers.mjs'
import { createWindowControl, PLACES } from '../desktop/window-control.mjs'
import { liveSteps, pickedNumber } from '../src/live-words.mjs'

const place = (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'natta-live-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

test('short orders are understood, and what only looks like one is left to the mind', () => {
  const says = {
    'ترجمي الفيديو ده': 'captions', 'شغلي ترجمة فورية': 'captions', 'وقفي الترجمة': 'captions-stop', 'سجلي الميتنج': 'notes', 'اكتبي محضر الاجتماع': 'notes', 'خلصي المحضر': 'notes-stop', 'المحاضرة خلصت': 'notes-stop',
    'سجلي الشاشة': 'film', 'وقفي التسجيل': 'film-stop', 'أرقام': 'numbers', 'وريني الأرقام': 'numbers', 'شيلي الأرقام': 'numbers-off', 'انسخي الكلام اللي في الصورة دي': 'copy-text', 'رجعي الخلفية القديمة': 'wallpaper',
    'خلي لونك أخضر': 'colour', 'دوسي على حفظ': 'press', 'الجهاز بطيء ليه؟': 'care', 'نضفي الجهاز': 'care', 'شغلي الوضع الليلي': 'care',
  }
  for (const [said, kind] of Object.entries(says)) assert.equal(liveSteps(said)?.[0].do, kind, said)
  for (const said of ['شغلي الفيديو', 'صوري الشاشة', 'ترجمي الكلام المتحدد', 'افتحي كروم', 'خلي الصوت على تلاتين', 'دوسي إنتر', 'خلي كلود يعمل لعبة', 'سجلي في الدفتر إني دفعت']) assert.equal(liveSteps(said), null, said)
  assert.deepEqual(liveSteps('حطي كروم يمين والوورد شمال')[0].windows, [{ name: 'كروم', where: 'right' }, { name: 'الوورد', where: 'left' }])
  assert.deepEqual(liveSteps('قسمي الشاشة بين كروم والوورد')[0].windows.map(({ where }) => where), ['right', 'left'])
  assert.deepEqual(liveSteps('خلي النافذة دي ملو الشاشة')[0].windows, [{ name: '', where: 'full' }])
  assert.deepEqual([pickedNumber('سبعة'), pickedNumber('دوستين على ٣'), pickedNumber('يمين على 5'), pickedNumber('افتحي كروم'), pickedNumber('لا')], [{ n: 7 }, { n: 3, twice: true }, { n: 5, right: true }, null, null])
})

test('sound is cut into sentences at the pauses, and silence is nothing', () => {
  const pieces = []
  const cutter = createCutter({ onPiece: (piece) => pieces.push(piece.length / 16000) })
  const say = (seconds, loud) => cutter.push(Float32Array.from({ length: seconds * 16000 }, (_, i) => Math.sin(i / 9) * loud))
  say(1, 0.0005)
  say(1.5, 0.2)
  say(0.8, 0.0005)
  say(0.1, 0.2)
  say(1, 0.0005)
  say(9, 0.2)
  say(0.8, 0.0005)
  assert.equal(pieces.length, 3, JSON.stringify(pieces))
  assert.ok(Math.abs(pieces[0] - 1.95) < 0.15 && pieces[1] > 7 && pieces[1] < 8)
})

/** Somebody who speaks foreign languages, and a model that answers late. */
function room(t, { transcripts, slow = {} }) {
  const captions = []
  const documents = []
  const capture = { on: null, hear: async (onPiece) => ((capture.on = onPiece), true), hearing: () => Boolean(capture.on), deaf: () => (capture.on = null) }
  const list = [...transcripts]
  const brain = {
    transcribe: async () => {
      const text = list.shift()
      if (slow[text]) await new Promise((next) => setTimeout(next, slow[text]))
      return text
    },
    ask: async (question, { kind }) => ({ value: question.accept(kind === 'think' ? '# اجتماع الموقع\n## الملخص\nاتفقنا على الموقع.\n## المطلوب\n- أحمد يبعت التصميم بكرة' : JSON.stringify({ text: `ترجمة: ${JSON.parse(question.text).line}` })) }),
  }
  const listening = createListening({ brain, capture, directory: place(t), board: { caption: (text) => captions.push(text) }, write: async (title, text) => (documents.push(text), { path: `/x/${title}.docx`, name: title }) })
  return { listening, capture, captions, documents }
}

test('subtitles come in the order things were said. Arabic stays as it is, music is nothing', async (t) => {
  const { listening, capture, captions } = room(t, { transcripts: ['Hello my friend', 'Thanks for watching!', 'أهلًا بيكم', 'How are you'], slow: { 'Hello my friend': 40 } })
  assert.equal(await listening.captions(), true)
  for (let i = 0; i < 3; i++) capture.on(new Float32Array(16000))
  await listening.idle()
  capture.on(new Float32Array(16000))
  await listening.idle()
  assert.deepEqual(captions, ['ترجمة: Hello my friend', 'أهلًا بيكم', 'ترجمة: How are you'])
  assert.deepEqual(listening.state(), { captions: 'ar' })
  assert.equal(listening.captionsOff(), true)
  assert.equal(capture.hearing(), false, 'nobody listens to the computer any more')
  assert.equal(listening.state(), null)
})

test('a meeting is written down with both sides, and ends as a document', async (t) => {
  const { listening, capture, documents } = room(t, { transcripts: ['نبدأ؟', 'أيوه يلا', 'هبعت التصميم بكرة'] })
  assert.equal(await listening.notes(), true)
  capture.on(new Float32Array(16000))
  listening.heard(new Float32Array(16000))
  capture.on(new Float32Array(16000))
  const said = await listening.notesOff()
  assert.deepEqual(said.lines.map(({ who, text }) => [who, text]), [['them', 'نبدأ؟'], ['me', 'أيوه يلا'], ['them', 'هبعت التصميم بكرة']])
  assert.equal((await listening.document(said)).title, 'اجتماع الموقع')
  assert.match(documents[0], /## كل اللي اتقال[^]*أنا:\*\* أيوه يلا/)
  assert.equal(await listening.notesOff(), null)
  listening.heard(new Float32Array(16000))
  assert.equal(listening.state(), null, 'what is said afterwards belongs to nobody')
})

test('numbers on the buttons, names in two languages, and a grid where nobody knows the names', async () => {
  const did = []
  const shown = []
  let controls = [{ name: 'Save', role: 'button', x: 100, y: 100 }, { name: 'Save as', role: 'button', x: 200, y: 100 }, { name: 'Heading', role: 'text', x: 300, y: 100 }, { name: 'Close', role: 'button', x: 103, y: 104 }, { name: 'File', role: 'menuitem', x: 40, y: 20 }]
  const numbers = createNumbers({ engine: { controls: async () => controls, clickAt: async (x, y, _, how) => did.push([Math.round(x), Math.round(y), how]) }, board: { numbers: async (list) => shown.push(list.length), clear: () => shown.push('gone') }, pause: async () => {} })
  assert.equal(await numbers.show(), 3)
  assert.deepEqual([numbers.has(3), numbers.has(4)], [true, false])
  assert.equal(await numbers.choose({ n: 1 }), true)
  assert.deepEqual(did.pop(), [40, 20, {}])
  assert.equal(numbers.active(), false)
  assert.equal(controlNamed(controls, 'حفظ').x, 100)
  assert.equal(controlNamed(controls, 'فايل').x, 40)
  assert.equal(controlNamed(controls, 'إلغاء'), null)
  assert.equal(await numbers.press('اقفل'), true)
  controls = []
  assert.equal(await numbers.show(), 0)
  // The middle, then the top right of it, then the middle of that.
  assert.deepEqual([await numbers.choose({ n: 5 }), await numbers.choose({ n: 3 }), await numbers.choose({ n: 5, twice: true })], [false, false, true])
  assert.deepEqual(did.pop(), [611, 389, { times: 2 }])
})

test('windows are put side by side, and she says which one is not open', async () => {
  const did = []
  const list = [{ id: 1, pid: 5, kind: '', title: 'Document1 - Word', process: 'WINWORD', small: false }, { id: 2, pid: 6, kind: '', title: 'YouTube - Google Chrome', process: 'chrome', small: true }]
  const control = createWindowControl({ platform: 'win32', pid: 1, wait: async () => {}, load: () => ({ list: () => list, restore: (id) => did.push(['restore', id]), place: (id, part, { other }) => (did.push(['place', id, part.x, part.w, other]), true), maximize: (id) => did.push(['full', id]), focus: (id) => did.push(['focus', id]) }) })
  assert.deepEqual(await control.arrange([{ name: 'كروم', where: 'right' }, { name: 'الوورد', where: 'left' }]), { missing: [], failed: false })
  assert.deepEqual(did.filter(([what]) => what === 'place'), [['place', 1, 0, 0.5, false], ['place', 2, 0.5, 0.5, false]])
  assert.deepEqual((await control.arrange([{ name: 'photoshop', where: 'left' }, { name: '', where: 'full' }])).missing, ['photoshop'])
  assert.deepEqual(did.at(-2), ['full', 1])
  assert.ok(PLACES.includes('other') && PLACES.includes('full'))
})

test('cleaning takes old temporary files and nothing else', async (t) => {
  const temporary = place(t)
  const old = (Date.now() - 5 * 86_400_000) / 1000
  for (const [name, days] of [['old.tmp', old], ['new.tmp', 0], ['natta-keys', old]]) {
    writeFileSync(join(temporary, name), Buffer.alloc(2_000_000))
    if (days) utimesSync(join(temporary, name), days, days)
  }
  mkdirSync(join(temporary, 'folder'))
  writeFileSync(join(temporary, 'folder', 'fresh'), 'x')
  utimesSync(join(temporary, 'folder'), old, old)
  const care = createCare({ temporary, battery: () => ({ percent: 12, charging: false }) })
  assert.deepEqual(await care.leftovers(), { bytes: 2_000_000, count: 1 })
  assert.equal(existsSync(join(temporary, 'old.tmp')), true, 'looking removes nothing')
  await care.leftovers({ remove: true })
  assert.deepEqual(['old.tmp', 'new.tmp', 'natta-keys', 'folder/fresh'].map((name) => existsSync(join(temporary, name))), [false, true, true, true])
  assert.match((await care.status()).text, /الشاحن|شاحن/)
})
