import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { createStartApps, launchEntry, parseStartApps, START } from '../desktop/start-apps.mjs'
import { matchAppPolicy } from '../desktop/app-policy.mjs'
import { executeKnownAppAction, scanKnownApps } from '../desktop/known-apps.mjs'
import { belongsTo, createWindowControl } from '../desktop/window-control.mjs'
import { matchKnownAppEntry, quickPlan } from '../src/fast.mjs'

// What Windows lists on a computer like the one of the first person who tried this.
const WINDOWS = JSON.stringify([
  { Name: 'Google Chrome', AppID: 'Chrome.UserData.Profile1' }, { Name: 'Google Chrome', AppID: 'Chrome' }, { Name: 'Microsoft Edge', AppID: 'MSEdge' },
  { Name: 'WhatsApp', AppID: '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App' }, { Name: 'Calculator', AppID: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
  { Name: 'Settings', AppID: 'windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel' }, { Name: 'TLauncher', AppID: 'C:\\Users\\me\\AppData\\Roaming\\.minecraft\\TLauncher.exe' },
  { Name: 'Uninstall TLauncher', AppID: 'C:\\x\\unins000.exe' }, { Name: 'Steam Support Center', AppID: 'http://support.steampowered.com' }, { Name: 'HackFix README', AppID: 'C:\\x\\readme.txt' },
  { Name: 'Adobe Photoshop 2024', AppID: 'Photoshop24' }, { Name: 'Adobe Photoshop 2025', AppID: 'Photoshop25' }, { Name: 'bad"quote', AppID: 'x' }, { Name: 'up', AppID: '..\\..\\evil' }, { Name: 7, AppID: null },
])
const links = (...names) => Object.freeze({
  platform: 'win32', scannedAt: 1, roots: Object.freeze(['C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs', 'C:\\Users\\me\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs']),
  apps: Object.freeze(names.map(([name, path]) => Object.freeze({ name, path, appId: 'lnk:' + path.toLowerCase(), platform: 'win32', aliases: Object.freeze([]) }))),
})
const CHROME = 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Google Chrome.lnk'
const MY_CHROME = 'C:\\Users\\me\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Google Chrome.lnk'
const HACKFIX = 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\HackFix\\HackFix.lnk'
const ready = async (extra = {}) => {
  const start = createStartApps({ platform: 'win32', env: {}, execFile: async () => ({ stdout: WINDOWS }), ...extra })
  await start.refresh()
  return start
}

test('the list of Windows becomes one entry per program, without uninstallers, papers and tricks', () => {
  const names = parseStartApps(WINDOWS).map(({ name }) => name)
  assert.deepEqual(names, ['Google Chrome', 'Microsoft Edge', 'WhatsApp', 'Calculator', 'Settings', 'TLauncher', 'Adobe Photoshop 2024', 'Adobe Photoshop 2025'])
  assert.equal(parseStartApps(WINDOWS)[0].id, 'Chrome', 'the program itself, not one of its profiles')
  assert.deepEqual(parseStartApps('nonsense'), [])
  assert.deepEqual(parseStartApps('{"Name":"Paint","AppID":"Paint"}').map(({ name }) => name), ['Paint'], 'PowerShell writes a single entry without a list')
})

test('shortcuts complete the list, and two shortcuts of one program are one program', async () => {
  const snapshot = links(['Google Chrome', CHROME], ['Google Chrome', MY_CHROME], ['HackFix', HACKFIX], ['Uninstall HackFix', HACKFIX + '2'])
  const before = createStartApps({ platform: 'win32', env: {}, execFile: async () => { throw Error('blocked') } })
  assert.deepEqual(before.merge(snapshot).apps.map(({ path }) => path), [CHROME, HACKFIX])
  const start = await ready()
  const merged = start.merge(snapshot)
  assert.equal(merged, start.merge(snapshot), 'the same object, because the listener compares with it all day')
  assert.equal(merged.apps.find(({ name }) => name === 'Google Chrome').path, START + '\\Chrome')
  assert.ok(merged.apps.some(({ name }) => name === 'HackFix'))
  assert.equal(createStartApps({ platform: 'linux' }).merge(snapshot), snapshot)
})

test('exactly what was asked for on the first day: Chrome and Edge, by voice and by hand', async () => {
  const start = await ready()
  const catalog = start.merge(links(['Google Chrome', CHROME], ['Google Chrome', MY_CHROME]))
  const cases = {
    'افتح جوجل كروم': 'Chrome', 'افتحي مايكروسوفت ايدج': 'MSEdge', 'افتحي الواتساب': '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App', 'افتحي الآلة الحاسبة': 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App',
    'افتحي الفوتوشوب': 'Photoshop25', 'شغلي المتصفح': 'Chrome', 'open calculator': 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App',
  }
  for (const [text, id] of Object.entries(cases)) {
    const [command] = quickPlan(text, { desktop: true, mode: 'vision', quick: true }, undefined, 0, catalog) ?? []
    assert.equal(command?.name, 'app', text)
    const opened = []
    // The real rules of the real app: nobody made a rule, so nothing may be in the way.
    const result = await executeKnownAppAction(command, {
      catalog, rules: { revision: 0, rules: [], corrupted: false }, matchAppPolicy, getPolicyRevision: () => 0, approve: async () => true, openPath: async (path) => (opened.push(path), ''),
    })
    assert.equal(result.ok, true, text)
    assert.deepEqual(opened, [START + '\\' + id], text)
  }
})

test('on an Arabic Windows the same requests find the Arabic names', async () => {
  const names = { 'المفكرة': 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App', 'الحاسبة': 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App', 'الإعدادات': 'settings', 'مستكشف الملفات': 'Microsoft.Windows.Explorer', 'أداة القطع': 'snip', 'الرسام': 'paint', 'إدارة المهام': 'task', 'Google Chrome': 'Chrome' }
  const start = await ready({ execFile: async () => ({ stdout: JSON.stringify(Object.entries(names).map(([Name, AppID]) => ({ Name, AppID }))) }) })
  const catalog = start.merge(links())
  const cases = { 'افتحي النوت باد': 'المفكرة', 'افتحي المفكرة': 'المفكرة', 'افتحي الآلة الحاسبة': 'الحاسبة', 'open notepad': null, 'افتحي الملفات': 'مستكشف الملفات', 'افتحي أداة القص': 'أداة القطع', 'افتحي مدير المهام': 'إدارة المهام', 'افتحي كروم': 'Google Chrome' }
  for (const [text, name] of Object.entries(cases)) {
    const plan = quickPlan(text, { desktop: true, mode: 'vision', quick: true }, undefined, 0, catalog)
    assert.equal(plan?.[0].app?.name ?? null, name, text)
  }
  const { phrasesFor } = await import('../src/phrases.mjs')
  assert.ok(phrasesFor(catalog).some(({ text }) => text === 'افتحي النوت باد'), 'and they are recognised by their sound')
  assert.equal(belongsTo('المفكرة', { title: 'بدون عنوان', process: 'Notepad' }), true)
  assert.equal(belongsTo('الحاسبة', { title: 'الحاسبة', process: 'ApplicationFrameHost' }), true)
  assert.equal(belongsTo('المفكرة', { title: 'تقرير - Word', process: 'WINWORD' }), false)
})

test('a shortcut without any identity is only blocked when there are rules to enforce', async () => {
  const catalog = links(['HackFix', HACKFIX])
  const command = quickPlan('افتحي HackFix', { desktop: true, mode: 'vision', quick: true }, undefined, 0, catalog)[0]
  const run = (rules, match) => executeKnownAppAction(command, { catalog, rules, matchAppPolicy: match, approve: async () => true, openPath: async () => '' })
  // As desktop/main.mjs asks.
  const relaxed = (rules, identity) => (rules && !rules.corrupted && !rules.rules?.length ? 'allow' : matchAppPolicy(rules, identity))
  assert.equal((await run({ revision: 0, rules: [], corrupted: false }, relaxed)).ok, true)
  await assert.rejects(run({ revision: 0, rules: [], corrupted: true }, relaxed))
})

test('names with versions and names with several meanings still find one program', () => {
  const app = (name) => ({ name, path: name, platform: 'win32' })
  assert.equal(matchKnownAppEntry([app('Blender 4.1'), app('Blender 4.10')], 'blender').app.name, 'Blender 4.10')
  assert.equal(matchKnownAppEntry([app('Notepad++ (64-bit)')], 'notepad++').status, 'unique')
  assert.equal(matchKnownAppEntry([app('Outlook'), app('Outlook (classic)')], 'اوتلوك').app.name, 'Outlook')
  assert.equal(matchKnownAppEntry([app('Steam'), { ...app('Steam'), path: 'other' }], 'steam').status, 'ambiguous')
  assert.equal(matchKnownAppEntry([app('Paint')], 'paintball').status, 'not_found')
})

test('a game that was linked into the Start menu a second ago is there at once, a web site is not', () => {
  const files = { 'Counter-Strike 2.url': '[InternetShortcut]\r\nURL=steam://rungameid/730\r\n', 'Visit us.url': '[InternetShortcut]\r\nURL=https://example.com\r\n', 'Broken.url': 'nothing', 'Steam.lnk': '' }
  const root = 'C:\\Menu'
  const { apps } = scanKnownApps({ platform: 'win32', roots: [root], readDir: () => Object.keys(files).map((name) => ({ name, isFile: () => true, isDirectory: () => false })), readFile: (path) => files[path.slice(root.length + 1)] })
  assert.deepEqual(apps.map(({ name }) => name), ['Counter-Strike 2', 'Steam'])
})

test('icons that are only on the desktop count too', async () => {
  const mine = 'C:\\Users\\me\\OneDrive\\سطح المكتب'
  const file = (name, folder = false) => ({ name, isFile: () => !folder })
  let icons = [file('HackFix.lnk'), file('Counter-Strike 2.url'), file('TLauncher.exe'), file('Google Chrome.lnk'), file('Blender - Shortcut.lnk'), file('برنامجي - اختصار.lnk'), file('ChromeSetup.exe'), file('Uninstall HackFix.lnk'), file('تقرير.docx'), file('صور', true)]
  let time = 1_000_000
  const start = await ready({ now: () => time, desktops: [mine, 'C:\\Users\\Public\\Desktop'], readDir: (folder) => { if (folder !== mine) throw Error('ENOENT'); return icons } })
  const snapshot = links()
  const catalog = start.merge(snapshot)
  const only = catalog.apps.filter(({ path }) => path.startsWith(mine)).map(({ name }) => name)
  assert.deepEqual(only, ['HackFix', 'Counter-Strike 2', 'Blender', 'برنامجي'], 'Chrome and TLauncher are in the Start menu already')
  assert.equal(start.merge(snapshot), catalog)
  const [command] = quickPlan('افتحي HackFix', { desktop: true, mode: 'vision', quick: true }, undefined, 0, catalog)
  const opened = []
  await executeKnownAppAction(command, { catalog, matchAppPolicy: () => 'allow', approve: async () => true, openPath: async (path) => (opened.push(path), '') })
  assert.deepEqual(opened, [mine + '\\HackFix.lnk'])
  icons = [...icons, file('Portable Tool.exe')]
  assert.equal(start.merge(snapshot), catalog, 'the folder is not read for every word that is heard')
  time += 5000
  await start.refresh({ force: true })
  assert.equal(start.merge(snapshot).apps.find(({ name }) => name === 'Portable Tool').loose, true, 'a bare program file is only for the person')
})

test('the list is kept for the next start, checked again, and not asked for all the time', async () => {
  let asked = 0
  let time = 0
  let saved = null
  const make = (load) => createStartApps({ platform: 'win32', env: {}, now: () => time, load, save: (list) => (saved = list), execFile: async () => (asked++, { stdout: WINDOWS }) })
  const start = make(() => null)
  time = 100_000
  await Promise.all([start.refresh(), start.refresh()])
  await start.refresh()
  assert.equal(asked, 1)
  time += 3000
  await start.refresh({ force: true })
  assert.equal(asked, 2, 'a program nobody knows is worth another look')
  const next = make(() => [...saved, { Name: 'Evil', AppID: '..\\..\\evil.exe' }])
  assert.deepEqual(next.merge(links()).apps.map(({ name }) => name), parseStartApps(WINDOWS).map(({ name }) => name))
})

test('an entry is opened by Explorer with one argument, never through a command line', async () => {
  const calls = []
  const child = Object.assign(new EventEmitter(), { unref() {} })
  const start = createStartApps({ platform: 'win32', env: { SystemRoot: 'C:\\Windows' }, start: (...args) => (calls.push(args), setImmediate(() => child.emit('spawn')), child) })
  assert.equal(await start.open(START + '\\Chrome'), '')
  assert.deepEqual(calls[0].slice(0, 2), ['C:\\Windows\\explorer.exe', [START + '\\Chrome']])
  assert.equal(calls[0][2].shell, undefined)
  await start.open(START + '\\steam://rungameid/730')
  await start.open(START + '\\C:\\Users\\me\\TLauncher.exe')
  assert.deepEqual(calls.slice(1).map(([, args]) => args), [['steam://rungameid/730'], [START + '\\C:\\Users\\me\\TLauncher.exe']])
})

test('on Linux a program is launched, not shown as a text file', async () => {
  const calls = []
  assert.equal(await launchEntry('/usr/share/applications/x.desktop', { execFile: async (...args) => void calls.push(args.slice(0, 2)) }), '')
  assert.deepEqual(calls, [['gio', ['launch', '/usr/share/applications/x.desktop']]])
  calls.length = 0
  await launchEntry('/usr/share/applications/x.desktop', { execFile: async (command, args) => { calls.push([command, args]); if (command === 'gio') throw Error('ENOENT') } })
  assert.deepEqual(calls[1], ['gtk-launch', ['x.desktop']])
  assert.equal(await launchEntry('/x.desktop', { execFile: async () => { throw Error('no') } }), 'launch')
})

function desk(list, focused) {
  const log = []
  const api = {
    list: () => list.current, focused: () => focused.current, focus: (id) => (log.push(id), (focused.current = id)), restore: () => {}, close: () => true, gone: () => true, allowFront: () => true,
  }
  return { log, control: createWindowControl({ platform: 'win32', pid: 1, load: () => api, wait: async () => list.tick?.() }) }
}
const win = (id, process, title = process, more = {}) => ({ id, pid: 100 + id, kind: 'x', process, title, small: false, ...more })

test('a window that opened behind the others is brought to the front', async () => {
  const list = { current: [win(1, 'Code'), win(2, 'chrome', 'old - Google Chrome')] }
  const focused = { current: 1 }
  const { control, log } = desk(list, focused)
  const before = control.look()
  let steps = 0
  list.tick = () => ++steps === 3 && (list.current = [win(1, 'Code'), win(3, 'chrome', 'New Tab - Google Chrome'), win(2, 'chrome', 'old - Google Chrome')])
  let nudged = 0
  assert.equal(await control.bring('google chrome', before, { nudge: () => nudged++ }), true)
  assert.deepEqual(log, [3])
  assert.equal(nudged, 1)
})

test('somebody who went on to another window is not pulled back', async () => {
  const list = { current: [win(1, 'Code'), win(4, 'WINWORD')] }
  const focused = { current: 1 }
  const { control, log } = desk(list, focused)
  const before = control.look()
  list.tick = () => {
    focused.current = 4
    list.current = [win(4, 'WINWORD'), win(1, 'Code'), win(3, 'chrome', 'New Tab - Google Chrome')]
  }
  assert.equal(await control.bring('google chrome', before), false)
  assert.deepEqual(log, [])
})

test('nothing takes the keyboard from somebody who is writing the next request', async () => {
  const list = { current: [win(1, 'Code')] }
  const focused = { current: 1 }
  const { control, log } = desk(list, focused)
  const before = control.look()
  let writing = true
  let steps = 0
  list.tick = () => {
    list.current = [win(1, 'Code'), win(3, 'notepad')]
    if (++steps === 6) writing = false
    else if (writing) assert.deepEqual(log, [])
  }
  assert.equal(await control.bring('notepad', before, { busy: () => writing }), true)
  assert.deepEqual(log, [3])
})

test('a page in a browser that was already open brings that browser, not another one', async () => {
  const list = { current: [win(1, 'Code'), win(2, 'msedge', 'News - Microsoft Edge'), win(3, 'chrome', 'New Tab - Google Chrome')] }
  const focused = { current: 1 }
  const { control, log } = desk(list, focused)
  const before = control.look()
  list.tick = () => (list.current = [win(1, 'Code'), win(2, 'msedge', 'News - Microsoft Edge'), win(3, 'chrome', 'YouTube - Google Chrome')])
  assert.equal(await control.bring(['google chrome', 'microsoft edge'], before, { changed: true }), true)
  assert.deepEqual(log, [3])
})
