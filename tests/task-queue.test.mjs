import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { clearsQueue, createTaskQueue, laterTasks, splitTasks } from '../src/task-queue.mjs'
import { createContinuation, desktopEntry, loginItemApp } from '../desktop/autostart.mjs'

const short = (text) => splitTasks(text).map(({ goal, when }) => (when === 'always' ? goal : [when, goal]))

test('one sentence becomes ordered tasks, with conditions kept', () => {
  assert.deepEqual(short('افتحي جوجل ودوري على لابتوب مستعمل، وبعد ما تخلصي ولو لقيتي الحاجة دي روحي افتحي جوجل واعملي حاجة تانية'),
    ['افتحي جوجل ودوري على لابتوب مستعمل', ['found', 'روحي افتحي جوجل واعملي حاجة تانية']])
  assert.deepEqual(short('دوري على تذاكر في جوجل ولو لقيتيها افتحي أول نتيجة ولو ملقتيش دوري في يوتيوب'),
    ['دوري على تذاكر في جوجل', ['found', 'افتحي أول نتيجة'], ['missing', 'دوري في يوتيوب']])
  assert.deepEqual(short('اعملي ريستارت وبعدين افتحي يوتيوب ثم علي الصوت'), ['اعملي ريستارت', 'افتحي يوتيوب', 'علي الصوت'])
  assert.deepEqual(short('open google and search for cats, then open youtube and when you are done shut down the computer'),
    ['open google and search for cats', 'open youtube', 'shut down the computer'])
})

test('a plain "and" splits when every part is a command that needs no model', () => {
  const cases = {
    'اقفلي كروم وافتحي ايدج': ['اقفلي كروم', 'افتحي ايدج'], 'اقفلي كروم واقفلي ايدج وبعدين افتحي كروم': ['اقفلي كروم', 'اقفلي ايدج', 'افتحي كروم'], 'اقفلي كروم وايدج': ['اقفلي كروم', 'اقفلي ايدج'],
    'افتحي الواتساب والديسكورد': ['افتحي الواتساب', 'افتحي الديسكورد'], 'اقفلي كروم وافتحيه تاني': ['اقفلي كروم', 'افتحي كروم'], 'افتحي يوتيوب ووطي الصوت': ['افتحي يوتيوب', 'وطي الصوت'], 'افتحي الوورد واكسل': ['افتحي الوورد', 'افتحي اكسل'], 'حددي الكل وانسخي': ['حددي الكل', 'انسخي'],
  }
  for (const [text, parts] of Object.entries(cases)) assert.deepEqual(short(text), parts, text)
  // Names that begin with the same letter, dictated words, searches, and everything that somebody has to look at.
  for (const text of ['افتحي وورد', 'افتحي واتساب', 'افتحي وان نوت', 'اكتبي مرحبا وافتحي كروم', 'افتحي يوتيوب ودوري على قرآن', 'افتحي النوت باد واكتبي فيه السلام عليكم', 'اقفلي الجهاز وافتحي كروم', 'اكتبي "اقفلي كروم وافتحي ايدج"'])
    assert.deepEqual(short(text), [text])
  assert.deepEqual(laterTasks('لما تخلصي افتحي كروم واقفلي ايدج').map(({ goal }) => goal), ['افتحي كروم', 'اقفلي ايدج'])
})

test('words that belong to a message or a quotation stay in one piece', () => {
  for (const text of ['ابعتي لأحمد قوليله هاجي وبعدين نروح السينما', 'ابعتي لأحمد رسالة هات العيش وبعدين روح البيت', 'اكتب "وبعدين افتح الباب"', 'لو الشاشة سودا اعمل ريستارت', 'انزل تحت'])
    assert.deepEqual(short(text), [text])
  assert.deepEqual(short('اكتب أحمد في خانة الاسم وبعدين احفظ'), ['اكتب أحمد في خانة الاسم', 'احفظ'])
  assert.deepEqual(short('ابعتي لماما رسالة أنا جاي وبعدين اقفلي الجهاز'), ['ابعتي لماما رسالة أنا جاي', 'اقفلي الجهاز'])
})

test('"when you finish" adds to the running work instead of replacing it', () => {
  assert.deepEqual(laterTasks('لما تخلصي افتحي يوتيوب').map((task) => task.goal), ['افتحي يوتيوب'])
  assert.deepEqual(laterTasks('وبعدين اقفلي الجهاز').map((task) => task.goal), ['اقفلي الجهاز'])
  assert.equal(laterTasks('افتحي يوتيوب'), null)
  assert.equal(clearsQueue('الغي الباقي'), true)
})

function harness() {
  let current = null
  const started = []
  const pending = []
  const queue = createTaskQueue({
    isIdle: () => current === null, defer: (run) => pending.push(run),
    start: (item, context) => { started.push({ goal: item.goal, context }); return (current = {}) },
  })
  const settle = () => { while (pending.length) pending.shift()() }
  const finish = (phase, extra = {}) => { queue.observe({ phase, text: 'result', ...extra }, current); current = null; settle() }
  const status = () => queue.snapshot().items.map((item) => item.status)
  return { queue, started, settle, finish, status, busy: (task) => { current = task } }
}

test('the next task starts by itself and is told what the earlier ones found', () => {
  const h = harness()
  h.queue.add(splitTasks('دوري على سماعة في جوجل ولو لقيتيها اكتبي اسمها في ملف وبعدين اقفلي الجهاز'))
  h.settle()
  assert.equal(h.started[0].context.needsOutcome, true)
  h.finish('done', { outcome: 'success', text: 'سوني 900 جنيه' })
  assert.equal(h.started[1].context.tasks[0].result, 'سوني 900 جنيه')
  assert.equal(h.started[1].context.needsOutcome, false)
  h.finish('done', { outcome: 'success' })
  h.finish('done', { outcome: 'success' })
  assert.deepEqual(h.status(), ['done', 'done', 'done'])
  assert.equal(h.queue.active(), false)
})

test('both conditions of a pair look at the same earlier task', () => {
  const tasks = splitTasks('دوري على تذاكر في جوجل ولو لقيتيها افتحي أول نتيجة ولو ملقتيش دوري في يوتيوب')
  const found = harness()
  found.queue.add(tasks); found.settle(); found.finish('done', { outcome: 'success' }); found.finish('done', { outcome: 'success' })
  assert.deepEqual(found.status(), ['done', 'done', 'skipped'])
  const missing = harness()
  missing.queue.add(tasks); missing.settle(); missing.finish('done', { outcome: 'not_found' }); missing.finish('done')
  assert.deepEqual(missing.status(), ['missing', 'skipped', 'done'])
})

test('an unclear result or a failure asks before going on', () => {
  const h = harness()
  h.queue.add(splitTasks('دوري على تذاكر في جوجل ولو لقيتيها اقفلي الجهاز')); h.settle()
  h.finish('done')
  assert.equal(h.queue.held().reason, 'condition')
  assert.equal(h.started.length, 1)
  h.queue.skip(); h.settle()
  assert.deepEqual(h.status(), ['done', 'skipped'])
  const failed = harness()
  failed.queue.add(splitTasks('افتحي يوتيوب وبعدين اقفلي الجهاز')); failed.settle(); failed.finish('error')
  assert.equal(failed.queue.held().reason, 'failed')
  assert.equal(failed.started.length, 1)
  failed.queue.resume(); failed.settle()
  assert.equal(failed.started.length, 2)
})

test('stopping a task cancels what was waiting behind it', () => {
  const h = harness()
  h.queue.add(splitTasks('افتحي يوتيوب وبعدين اقفلي الجهاز')); h.settle(); h.finish('idle')
  assert.deepEqual(h.status(), ['cancelled', 'cancelled'])
  assert.equal(h.started.length, 1)
})

test('a different instruction cancels the list, and a revision keeps it', () => {
  const h = harness()
  h.queue.add(splitTasks('افتحي يوتيوب وبعدين اقفلي الجهاز')); h.settle()
  const other = {}
  h.busy(other); h.queue.observe({ phase: 'thinking' }, other); h.settle()
  assert.deepEqual(h.status(), ['cancelled', 'cancelled'])
})

const boot = 1_000_000_000_000
function continuation(options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'natta-continue-'))
  const commands = []
  let clock = boot
  const make = (extra = {}) => createContinuation({
    directory, app: {}, platform: 'linux', env: {}, home: directory, executable: '/opt/natta/natta', now: () => clock, bootedAt: () => boot + 20_000,
    execFile: async (...args) => commands.push(args), ...options, ...extra,
  })
  return { directory, commands, make, later: (ms) => { clock = boot + ms }, done: () => rmSync(directory, { recursive: true, force: true }) }
}

test('the rest of the list continues once after a real restart', async () => {
  const c = continuation()
  try {
    await c.make().save({ tasks: [{ goal: 'افتحي يوتيوب', when: 'always' }], settings: { mode: 'vision' } })
    const entry = join(c.directory, '.config/autostart/natta-continue.desktop')
    assert.match(readFileSync(entry, 'utf8'), /Exec="\/opt\/natta\/natta"/)
    c.later(60_000)
    assert.deepEqual(c.make().take(), { tasks: [{ goal: 'افتحي يوتيوب', when: 'always', voice: false }], settings: { mode: 'vision' } })
    assert.equal(existsSync(entry), false)
    assert.equal(c.make().take(), null)
  } finally { c.done() }
})

test('a cancelled restart or an old list never runs later', async () => {
  const c = continuation()
  try {
    await c.make().save({ tasks: [{ goal: 'افتحي يوتيوب', when: 'always' }] })
    c.later(5000)
    assert.equal(c.make({ bootedAt: () => boot - 3_600_000 }).take(), null)
    c.later(0)
    await c.make().save({ tasks: [{ goal: 'افتحي يوتيوب', when: 'always' }] })
    c.later(45 * 60_000)
    assert.equal(c.make().take(), null)
  } finally { c.done() }
})

test('Windows opens Natta once through RunOnce', async () => {
  const c = continuation({ platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, executable: 'C:\\Natta\\Natta.exe' })
  try {
    await c.make().save({ tasks: [{ goal: 'x', when: 'always' }] })
    const [command, args] = c.commands[0]
    assert.equal(command, 'C:\\Windows\\System32\\reg.exe')
    assert.ok(args[1].endsWith('\\RunOnce'))
    assert.ok(args.includes('"C:\\Natta\\Natta.exe"'))
  } finally { c.done() }
})

test('Linux gets a login entry with a safely quoted path', () => {
  const home = mkdtempSync(join(tmpdir(), 'natta-login-'))
  try {
    const app = loginItemApp({ isPackaged: true }, { platform: 'linux', env: {}, home, executable: '/opt/my apps/na$tta' })
    app.setLoginItemSettings({ openAtLogin: true, args: ['--at-login'] })
    assert.equal(app.getLoginItemSettings().openAtLogin, true)
    assert.match(readFileSync(join(home, '.config/autostart/natta.desktop'), 'utf8'), /Exec="\/opt\/my apps\/na\\\$tta" "--at-login"/)
    app.setLoginItemSettings({ openAtLogin: false })
    assert.equal(app.getLoginItemSettings().openAtLogin, false)
    assert.throws(() => desktopEntry('/opt/a\nExec=evil'))
  } finally { rmSync(home, { recursive: true, force: true }) }
})
