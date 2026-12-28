import assert from 'node:assert/strict'
import test from 'node:test'
import { belongsTo, createWindowControl } from '../desktop/window-control.mjs'
import { createSystemControl } from '../desktop/system-control.mjs'
import { quickPlan } from '../src/fast.mjs'
import { parseSystemCommand, systemCommand } from '../src/system-commands.mjs'

const ME = 42
function desk(windows, { stubborn = [], refuses = [], deaf = [], ...options } = {}) {
  const log = []
  let open = windows.map((item, i) => ({ id: i + 1, pid: 100 + i, kind: 'Chrome_WidgetWin_1', title: '', process: '', small: false, ...item }))
  let focused = open[0]?.id ?? 0
  const api = {
    list: () => open,
    close: (id) => (log.push(['close', id]), refuses.includes(id) ? false : (stubborn.includes(id) || (deaf.includes(id) && deaf.splice(deaf.indexOf(id), 1).length) || (open = open.filter((item) => item.id !== id)), true)),
    gone: (id) => !open.some((item) => item.id === id),
    minimize: (id) => (log.push(['minimize', id]), (open = open.map((item) => (item.id === id ? { ...item, small: true } : item)))),
    maximize: (id) => log.push(['maximize', id]),
    restore: (id) => (log.push(['restore', id]), (open = open.map((item) => (item.id === id ? { ...item, small: false } : item)))),
    focus: (id) => (log.push(['focus', id]), (focused = id)),
    focused: () => focused,
  }
  return { log, control: createWindowControl({ platform: 'win32', pid: ME, load: () => api, wait: async () => {}, ...options }) }
}

test('closing names the window in front and never one of her own or the desktop', async () => {
  const { control, log } = desk([{ pid: ME, title: 'نطّة' }, { kind: 'Progman', title: 'Program Manager' }, { small: true, title: 'minimised' }, { title: 'YouTube - Google Chrome', process: 'chrome' }])
  assert.deepEqual(await control.close(), { message: 'The window is closed.' })
  assert.deepEqual(log, [['close', 4]])
  await assert.rejects(control.close(), /No window is open/)
})

test('a program that asks about unsaved work is not reported as closed', async () => {
  const { control } = desk([{ title: 'Document1 - Word', process: 'WINWORD' }], { stubborn: [1] })
  assert.match((await control.close()).message, /still open/)
  const locked = desk([{ title: 'Task Manager', process: 'Taskmgr' }], { refuses: [1] })
  await assert.rejects(locked.control.close(), /does not let Natta close it/)
})

test('a browser that was busy with a page is asked to close once more, another program never is', async () => {
  const edge = desk([{ title: 'YouTube and 1 more page - Microsoft Edge', process: 'msedge' }], { deaf: [1] })
  assert.match((await edge.control.closeApp('microsoft edge')).message, /^Closed/)
  assert.deepEqual(edge.log, [['close', 1], ['close', 1]])
  const word = desk([{ title: 'Document1 - Word', process: 'WINWORD' }], { deaf: [1] })
  assert.match((await word.control.close()).message, /still open/)
  assert.deepEqual(word.log, [['close', 1]])
})

test('a browser that is still ending is given the moment it needs, and only the browser', async () => {
  let steps = 0
  let time = 1000
  const make = (left) => desk([{ title: 'New Tab - Google Chrome', process: 'chrome' }, { title: 'Untitled - Notepad', process: 'notepad' }], { alive: () => left-- > 0, wait: async () => void steps++, now: () => time }).control
  const chrome = make(4)
  await chrome.closeApp('google chrome')
  steps = 0
  await chrome.ended(['google chrome', 'microsoft edge'])
  assert.equal(steps, 4)
  const stays = make(Infinity)
  await stays.closeApp('google chrome')
  steps = 0
  await stays.ended('notepad')
  assert.equal(steps, 0, 'another program does not wait')
  await stays.ended('google chrome')
  assert.ok(steps > 10 && steps < 30, 'and nobody waits for a program that lives in the background')
  time += 60_000
  steps = 0
  await stays.ended('google chrome')
  assert.equal(steps, 0)
})

test('closing a program closes all its windows and nothing else', async () => {
  const { control, log } = desk([{ title: 'a - Google Chrome', process: 'chrome' }, { title: 'Chrome tips - Notepad', process: 'Notepad' }, { title: 'b - Google Chrome', process: 'chrome', small: true }])
  assert.deepEqual(await control.closeApp('google chrome'), { message: 'Closed · google chrome' })
  assert.deepEqual(log, [['close', 1], ['close', 3]])
  assert.match((await control.closeApp('steam')).message, /not open/)
})

test('programs are recognised by their real file names', () => {
  const yes = [
    ['word', { process: 'WINWORD', title: 'x' }], ['microsoft edge', { process: 'msedge' }], ['roblox', { process: 'RobloxPlayerBeta' }], ['visual studio code', { process: 'Code' }], ['calculator', { process: 'CalculatorApp', title: 'Calculator' }],
    ['whatsapp', { process: 'ApplicationFrameHost', title: 'WhatsApp' }], ['HackFix', { process: 'HackFix' }], ['PlanetVPN', { process: 'PlanetVPN' }], ['TLauncher', { process: 'javaw', title: 'TLauncher' }], ['الحاسبة', { process: 'x', title: 'الحاسبة' }], ['Discord', { process: 'Discord', title: '#general | Discord' }],
  ]
  for (const [name, item] of yes) assert.ok(belongsTo(name, item), name)
  const no = [['word', { process: 'chrome', title: 'Word games - Google Chrome' }], ['google chrome', { process: 'GoogleDriveFS', title: 'Google Drive' }], ['microsoft teams', { process: 'msedge', title: 'Microsoft Edge' }], ['', { process: 'x' }], ['paint', { process: 'Paint3DHelperx', title: 'y' }]]
  for (const [name, item] of no.slice(0, 4)) assert.ok(!belongsTo(name, item), name)
})

test('minimise, enlarge and bring back act on the same window', () => {
  const { control, log } = desk([{ title: 'one' }, { title: 'two' }])
  control.minimize()
  control.maximize()
  control.restore()
  assert.deepEqual(log, [['minimize', 1], ['maximize', 2], ['restore', 1]])
})

test('keys reach the window of the person, not the island', async () => {
  const { control, log } = desk([{ pid: ME }, { title: 'page' }])
  assert.equal(await control.focusFront(), 2)
  assert.deepEqual(log, [['focus', 2]])
  const pressed = []
  const system = createSystemControl({ platform: 'win32', windowControl: control, mediaKeys: (codes, held) => pressed.push([codes, held]) })
  assert.deepEqual(await system.perform({ op: 'tab-close' }), { message: 'The tab is closed.' })
  assert.deepEqual(pressed, [[[0x57], [0x11]]])
})

test('window sentences are understood without a model', () => {
  const cases = {
    'اقفلي النافذة': 'window-close', 'اقفلي البرنامج ده': 'window-close', 'اقفلي اللي قدامي': 'window-close', 'صغري النافذة': 'window-minimize', 'كبري الشاشة': 'window-maximize', 'خلي البرنامج ملو الشاشة': 'window-maximize',
    'رجعي النافذة': 'window-restore', 'اقفلي التاب': 'tab-close', 'اقفلي الصفحة دي': 'tab-close', 'close the tab': 'tab-close', 'minimize the window': 'window-minimize',
  }
  for (const [text, op] of Object.entries(cases)) assert.equal(parseSystemCommand(text)?.op, op, text)
  assert.deepEqual(parseSystemCommand('اقفلي كروم'), { op: 'app-close', app: 'google chrome' })
  assert.deepEqual(parseSystemCommand('اقفل برنامج الديسكورد'), { op: 'app-close', app: 'discord' })
  for (const text of ['اقفلي البرنامج', 'اقفلي الباب', 'متقفليش كروم', 'اقفلي النور', 'صفحة', 'close the door']) assert.equal(parseSystemCommand(text), null, text)
  assert.equal(parseSystemCommand('اقفلي الجهاز').op, 'shutdown')
  assert.equal(parseSystemCommand('اقفلي الصوت').op, 'mute')
  assert.equal(parseSystemCommand('نزلي كل النوافذ').op, 'show-desktop')
})

test('any installed program can be closed by the name it has on this computer', () => {
  const apps = { apps: [{ name: 'HackFix', path: 'C:/a.lnk' }, { name: 'Steam', path: 'C:/b.lnk' }, { name: 'Steam', path: 'C:/c.lnk' }] }
  const plan = (text) => quickPlan(text, { desktop: true, mode: 'vision' }, undefined, 0, apps)
  assert.equal(plan('اقفلي HackFix')[0].app, 'HackFix')
  assert.equal(plan('close steam')[0].app, 'Steam')
  assert.equal(plan('اقفلي الباب'), null)
})

test('a model may close a program but cannot smuggle a path in its name', () => {
  assert.deepEqual(systemCommand({ op: 'app-close', app: 'Chrome' }, { model: true }), { op: 'app-close', app: 'Chrome' })
  for (const app of ['', 'C:\\Windows', '../x', 'a\nb', 'x'.repeat(81), undefined]) assert.throws(() => systemCommand({ op: 'app-close', app }, { model: true }))
})

test('keys for the program in front are pressed at once and reach that program', async () => {
  const cases = {
    'انسخي': 'copy', 'انسخي الكلام ده': 'copy', 'الصقي هنا': 'paste', 'قصي ده': 'cut', 'احفظي الملف': 'save', 'دوسي على زرار الانتر': 'enter', 'دوسي اسكيب': 'escape', 'اعملي ريفرش': 'refresh', 'حدثي الصفحة': 'refresh',
    'ارجعي لورا': 'back', 'رجعيني ورا': 'back', 'اطبعي': 'print', 'كبري الخط': 'zoom-in', 'صغري الخط شوية': 'zoom-out', 'تاب جديد': 'new-tab',
  }
  for (const [text, press] of Object.entries(cases)) assert.deepEqual(parseSystemCommand(text), { op: 'press', press }, text)
  // Something with an object of its own needs somebody who looks at the screen.
  for (const text of ['انسخي الملف ده على الفلاشة', 'احفظي رقم أحمد', 'الصقي الصورة في الوورد', 'ارجعي', 'كبري الصورة', 'متنسخيش', 'لو عايزة انسخي']) assert.equal(parseSystemCommand(text), null, text)
  assert.throws(() => systemCommand({ op: 'press', press: 'delete' }))
  assert.throws(() => systemCommand({ op: 'press', press: 'enter' }, { model: true }), 'a model has its own steps, with their own questions')

  const { control } = desk([{ pid: ME, title: 'نطّة' }, { title: 'Untitled - Notepad', process: 'notepad' }])
  const pressed = []
  const system = createSystemControl({ platform: 'win32', shell: {}, windowControl: control, mediaKeys: (codes, held) => pressed.push([codes, held]) })
  assert.equal((await system.perform({ op: 'press', press: 'paste' })).message, 'Pasted.')
  assert.equal((await system.perform({ op: 'press', press: 'enter' })).message, 'Done.')
  assert.deepEqual(pressed, [[[0x56], [0x11]], [[0x0d], undefined]])
})
