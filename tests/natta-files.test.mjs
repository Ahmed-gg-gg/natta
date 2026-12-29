// Whole jobs on files, and whole files made in one go.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { BrainError } from '../desktop/brain.mjs'
import { createDoer } from '../desktop/doer.mjs'
import { wordDocument } from '../desktop/docx.mjs'
import { createFilesAgent, readable, unzip } from '../desktop/files-agent.mjs'
import { createMaker } from '../desktop/maker.mjs'
import { fileBytes, presentation, slidesOf, spreadsheet } from '../desktop/office.mjs'
import { regionOf } from '../desktop/region.mjs'

const region = regionOf({ zone: 'Africa/Cairo' })
/** A brain that gives these answers, one after the other, and keeps what it was asked. */
function scripted(answers) {
  const asked = []
  return { asked, ask: async (question) => {
    asked.push(question)
    const next = answers.shift()
    const text = typeof next === 'function' ? next(question) : next
    return { value: question.accept(typeof text === 'string' ? text : JSON.stringify(text)) }
  } }
}
function home(t) {
  const root = mkdtempSync(join(tmpdir(), 'natta-files-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of ['Downloads', 'Documents', 'secret', 'bin']) mkdirSync(join(root, name))
  writeFileSync(join(root, 'Downloads', 'صورة.jpg'), 'x')
  writeFileSync(join(root, 'Downloads', 'فاتورة.txt'), 'فاتورة كهرباء 450 جنيه')
  writeFileSync(join(root, 'secret', 'keys.txt'), 'top secret')
  writeFileSync(join(root, 'Documents', 'خطة.docx'), wordDocument('خطة الشغل\nأول خطوة'))
  const make = (brain) => createFilesAgent({
    brain, region, places: () => ({ Downloads: join(root, 'Downloads'), Documents: join(root, 'Documents') }), trash: async (path) => renameSync(path, join(root, 'bin', basename(path))),
  })
  return { root, make, list: (name) => readdirSync(join(root, name)).sort() }
}

test('sorting a folder: looks, moves, checks itself, and can take everything back', async (t) => {
  const { root, make, list } = home(t)
  const brain = scripted([
    { note: 'بشوف التنزيلات', calls: [{ do: 'list', path: 'Downloads' }] },
    { note: 'بنقل', calls: [{ do: 'move', from: 'Downloads/صورة.jpg', to: 'Downloads/صور/صورة.jpg' }, { do: 'write', path: 'Documents/فواتير.xlsx', text: 'البند,المبلغ\nكهرباء,450\nالمجموع,=SUM(B2:B2)' }] },
    { done: true, say: 'خلصت', open: 'Documents/فواتير.xlsx' },
    ({ text }) => {
      assert.match(text, /everything that was really done: .*صور\/صورة\.jpg.*فواتير\.xlsx/)
      return { done: true, say: 'رتبتهم وعملت الجدول.', open: 'Documents/فواتير.xlsx' }
    },
  ])
  const notes = []
  const agent = make(brain)
  const out = await agent.work('رتبي التنزيلات', { tell: (note) => notes.push(note) })
  assert.deepEqual(notes, ['بشوف التنزيلات', 'بنقل'])
  assert.deepEqual([out.ok, out.text, out.open, out.changed], [true, 'رتبتهم وعملت الجدول.', join(root, 'Documents', 'فواتير.xlsx'), 2])
  assert.match(JSON.parse(brain.asked[1].text).results[0].result.join(), /فاتورة\.txt · 1 KB/)
  assert.deepEqual(list('Downloads'), ['صور', 'فاتورة.txt'].sort())
  assert.equal(await agent.undo(), 2)
  assert.deepEqual(list('Downloads'), ['صور', 'صورة.jpg', 'فاتورة.txt'].sort())
  assert.deepEqual(list('Documents'), ['خطة.docx'])
})

test('nothing outside of the given folders, nothing that runs, nothing written over', async (t) => {
  const { root, make, list } = home(t)
  const results = []
  const brain = scripted([
    { calls: [
      { do: 'read', path: '../secret/keys.txt' }, { do: 'read', path: join(root, 'secret', 'keys.txt') }, { do: 'read', path: 'Downloads/../../secret/keys.txt' }, { do: 'write', path: 'Documents/x.bat', text: 'del *' }, { do: 'write', path: 'Documents/x.ps1', text: 'rm' },
      { do: 'move', from: 'Downloads/فاتورة.txt', to: 'Downloads/x.cmd' }, { do: 'trash', path: 'Downloads' }, { do: 'run', path: 'Downloads/x' }, { do: 'constructor' }, { do: 'write', path: 'Documents/خطة.docx', text: 'خطة جديدة' }, { do: 'read', path: 'Documents/خطة - قديم.docx' },
    ] },
    ({ text }) => (results.push(...JSON.parse(text).results.map(({ result }) => result)), { done: true, say: 'x' }), { done: true, say: 'x' },
  ])
  await make(brain).work('x')
  assert.ok(results.slice(0, 3).every((one) => /^Failed: Outside/.test(one)), results.slice(0, 3).join())
  assert.ok(results.slice(3, 7).every((one) => /^Failed/.test(one)), results.slice(3, 7).join())
  assert.deepEqual(results.slice(7, 9), ['There is no such call.', 'There is no such call.'])
  assert.match(results[10], /خطة الشغل/, 'the old one is kept next to the new one')
  assert.deepEqual(list('Documents'), ['خطة - قديم.docx', 'خطة.docx'].sort())
  assert.equal(existsSync(join(root, 'secret', 'keys.txt')), true)
})

test('a script that somebody talked the model into is written as a text and never opened', async (t) => {
  const { make, root } = home(t)
  const done = { done: true, say: 'x', open: 'Documents/x.js' }
  const out = await make(scripted([{ calls: [{ do: 'write', path: 'Documents/x.js', text: 'new ActiveXObject("WScript.Shell")' }, { do: 'write', path: 'Documents/a.txt:b.txt', text: 'x' }] }, done, done])).work('x')
  assert.deepEqual([out.ok, out.open], [true, null])
  assert.deepEqual(readdirSync(join(root, 'Documents')).sort(), ['x.js', 'خطة.docx'].sort())
})

test('a deleted file is in the recycle bin, not gone', async (t) => {
  const { make, list } = home(t)
  const done = { done: true, say: 'مسحتها' }
  await make(scripted([{ calls: [{ do: 'trash', path: 'Downloads/صورة.jpg' }] }, done, done])).work('امسحي الصورة')
  assert.deepEqual([list('Downloads'), list('bin')], [['فاتورة.txt'], ['صورة.jpg']])
})

test('Word, PowerPoint and Excel files are written and read back', () => {
  assert.match(readable('a.docx', wordDocument('سطر أول\nسطر < تاني')), /سطر أول\nسطر < تاني/)
  const slides = slidesOf('# العنوان\n- سطر تعريفي\n# الأسباب\n- أول سبب\n2) تاني **سبب**\nكلام عادي')
  assert.deepEqual(slides, [{ title: 'العنوان', points: ['سطر تعريفي'] }, { title: 'الأسباب', points: ['أول سبب', 'تاني سبب', 'كلام عادي'] }])
  const deck = presentation(slides)
  assert.match(readable('a.pptx', deck), /# 1\nالعنوان\nسطر تعريفي\n# 2\nالأسباب\nأول سبب/)
  const parts = unzip(deck, /./)
  // Every part that a relationship names is there, or PowerPoint offers to repair the file.
  for (const [name, xml] of parts) if (name.endsWith('.rels')) for (const [, target] of xml.matchAll(/Target="([^"]+)"/g)) {
    const path = new URL(target, 'x:/' + name.replace(/_rels\/[^/]+$/, '')).pathname.slice(1)
    assert.ok(parts.has(path), `${name} → ${path}`)
  }
  assert.match(parts.get('ppt/slides/slide1.xml'), /rtl="1"/)
  assert.ok(presentation([{ title: '', points: [] }]).length > 1000, 'an empty one to dictate into')
  const table = spreadsheet([['الصنف', 'السعر'], ['لبن & عيش', 45.5], ['001', '=SUM(B2:B2)']])
  const sheet = unzip(table, /sheet1/).get('xl/worksheets/sheet1.xml')
  assert.match(sheet, /<c r="B2" s="1"><v>45\.5<\/v>/)
  assert.match(sheet, /<f>SUM\(B2:B2\)<\/f>/)
  assert.match(sheet, /t="inlineStr"><is><t xml:space="preserve">001</, 'a number with a leading zero is a name')
  assert.match(sheet, /rightToLeft="1"/)
  assert.match(readable('a.xlsx', fileBytes('a.xlsx', 'أ,ب\n"س، ص",2')), /أ \| ب\nس، ص \| 2/)
  assert.equal(fileBytes('a.csv', 'أ').subarray(0, 3).toString('hex'), 'efbbbf')
})

test('a page is tried before anybody sees it, and repaired', async () => {
  const page = (body) => `هنا الصفحة:\n\`\`\`html\n<!doctype html><title>سنيك</title>${body}</html>\n\`\`\``
  const brain = scripted([page('bad'), ({ text }) => (assert.match(text, /line 3: x is not defined/), page('good'))])
  const tried = []
  const { make } = createMaker({ brain, region, tryPage: async (html) => (tried.push(html), html.includes('bad') ? ['line 3: x is not defined'] : []) })
  const steps = []
  const { text, name } = await make({ kind: 'html', goal: 'لعبة سنيك' }, { tell: (stage) => steps.push(stage) })
  assert.deepEqual([name, text], ['سنيك', '<!doctype html><title>سنيك</title>good</html>'])
  assert.deepEqual(steps, ['make', 'test', 'repair', 'test'])
  assert.equal(tried.length, 2)
  assert.equal(brain.asked[0].plain, true, 'a page is not squeezed into JSON')
})

test('a page that stops in the middle is no page, and a presentation needs slides', async () => {
  await assert.rejects(createMaker({ brain: scripted(['<!doctype html><title>x</title><script>let a =']), region }).make({ kind: 'html', goal: 'x' }), (error) => error instanceof BrainError && error.code === 'length')
  await assert.rejects(createMaker({ brain: scripted(['Sure! Here is your presentation.']), region }).make({ kind: 'pptx', goal: 'x' }), { code: 'invalid' })
  const { name } = await createMaker({ brain: scripted(['# عرض: الشمس؟\n- نقطة']), region }).make({ kind: 'pptx', goal: 'x' })
  assert.equal(name, 'عرض الشمس')
})

test('a project gets better in rounds, and a round that breaks it does not count', async () => {
  const page = (inside) => `<!doctype html><html><title>لعبة</title>${inside}${' '.repeat(200)}</html>`
  const asked = []
  const answers = [page('one'), { score: 5, wishes: ['أصوات', 'مستويات'] }, page('bad'), { score: 6, wishes: ['ألوان'] }, page('two'), { score: 9.5, wishes: [] }]
  const brain = { ask: async (question, { kind }) => {
    asked.push(kind)
    const next = answers.shift()
    return { value: question.accept(typeof next === 'string' ? next : JSON.stringify(next)) }
  } }
  const told = []
  const { project } = createMaker({ brain, region, tryPage: async (html, { pictures }) => (pictures?.push('data:image/jpeg;base64,x'), html.includes('bad') ? ['x is not defined'] : []) })
  const it = await project({ goal: 'لعبة', rounds: 4 }, { tell: (stage, { name } = {}) => told.push(name ?? stage) })
  assert.match(it.text, /two/)
  assert.deepEqual([it.name, it.changes, it.score], ['لعبة', ['ألوان'], 9.5])
  assert.deepEqual(asked, ['make', 'see', 'make', 'see', 'make', 'see'])
  assert.ok(told.includes('بحسّنها… (3/4)'))
})

test('the last file is changed as the person wants, and the one before can come back', async () => {
  const files = []
  const opened = []
  const asked = []
  const doer = createDoer({
    maker: createMaker({ region, brain: { ask: async (question) => (asked.push(question.text), { value: question.accept(asked.length === 1 ? '# عرض الفضاء\n- نقطة' : '# عرض الفضاء\n- نقطة\n# الأسعار\n- نقطة') }) } }),
    saveFile: (name, kind, text) => {
      const path = join(tmpdir(), `natta-change-${process.pid}-${files.length}.${kind}`)
      writeFileSync(path, text)
      files.push(path)
      return { path, name }
    },
    openPath: async (path) => void opened.push(path),
  })
  const run = (step) => doer([step], { request: 'اعمليلي عرض عن الفضاء' })
  assert.match((await run({ do: 'change', goal: 'زودي حاجة' })).text, /مفيش ملف/)
  await run({ do: 'make', kind: 'pptx', goal: 'الفضاء', title: '' })
  assert.equal((await run({ do: 'change', goal: 'زودي شريحة عن الأسعار' })).ok, true)
  assert.match(asked[1], /Wanted now: زودي شريحة عن الأسعار[^]*# عرض الفضاء/)
  assert.equal((await run({ do: 'change', back: true, goal: '' })).ok, true)
  assert.deepEqual(opened, [files[0], files[1], files[0]])
  assert.match((await run({ do: 'change', back: true, goal: '' })).text, /مفيش نسخة قبل دي/)
  for (const file of files) rmSync(file, { force: true })
})

test('a page that runs without errors and still looks broken is improved once', async () => {
  const page = (inside) => `<!doctype html><html><title>سنيك</title>${inside}</html>`
  const run = async (answers) => {
    const kinds = []
    const brain = { ask: async (question, { kind }) => {
      kinds.push(kind)
      const next = answers.shift()
      if (next instanceof Error) throw next
      return { value: question.accept(typeof next === 'string' ? next : JSON.stringify(next)) }
    } }
    const { make } = createMaker({ brain, region, tryPage: async (_, { pictures }) => (pictures.push('picture'), []) })
    return [(await make({ kind: 'html', goal: 'سنيك' })).text.includes('big'), kinds]
  }
  assert.deepEqual(await run([page('small'), { score: 3, wishes: ['bigger'] }, page('big')]), [true, ['make', 'see', 'make']])
  assert.deepEqual(await run([page('small'), { score: 7, wishes: ['sounds'] }]), [false, ['make', 'see']])
  // Nobody can look right now: the page is there all the same.
  assert.deepEqual(await run([page('small'), new BrainError('busy')]), [false, ['make', 'see']])
})
