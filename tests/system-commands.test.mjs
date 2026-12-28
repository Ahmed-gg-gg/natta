import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSystemCommand, systemCommand } from '../src/system-commands.mjs'
import { createSystemControl } from '../desktop/system-control.mjs'
import { quickPlan } from '../src/fast.mjs'

test('whole Egyptian and Standard Arabic commands reach the right computer action', () => {
  const cases = {
    'اقفلي الجهاز': { op: 'shutdown' }, 'اطفي الكمبيوتر لو سمحتي': { op: 'shutdown' }, 'أوقف تشغيل الحاسوب': { op: 'shutdown' },
    'اعملي له ريستارت': { op: 'restart' }, 'اعمل ريستارت للجهاز': { op: 'restart' }, 'أعد تشغيل الجهاز': { op: 'restart' },
    'نيمي الجهاز': { op: 'sleep' }, 'اقفل الشاشة': { op: 'lock' }, 'اقفلي الجهاز بعد نص ساعة': { op: 'shutdown', delayMs: 1_800_000 },
    'اعمل ريستارت بعد ١٠ دقايق': { op: 'restart', delayMs: 600_000 }, 'اقفل الجهاز كمان ساعتين': { op: 'shutdown', delayMs: 7_200_000 },
    'علّي الصوت': { op: 'volume-up' }, 'وطي الصوت شوية': { op: 'volume-down' }, 'خلي الصوت على خمسين': { op: 'volume-set', value: 50 },
    'خلي الصوت ٣٠٪': { op: 'volume-set', value: 30 }, 'اكتمي الصوت': { op: 'mute' }, 'خلي السطوع على الآخر': { op: 'brightness-set', value: 100 },
    'صوري الشاشة': { op: 'screenshot' }, 'وريني سطح المكتب': { op: 'show-desktop' }, 'افتحي التنزيلات': { op: 'folder', folder: 'downloads' },
    'افتح إعدادات الصوت': { op: 'settings', page: 'sound' }, 'الساعة كام؟': { op: 'clock' }, 'الغي القفل': { op: 'cancel-power' },
    'افتحي أول ما الجهاز يفتح': { op: 'autostart-on' }, 'متفتحيش مع بداية الجهاز': { op: 'autostart-off' },
    'shut down in 10 minutes': { op: 'shutdown', delayMs: 600_000 }, 'restart my pc': { op: 'restart' },
  }
  for (const [text, expected] of Object.entries(cases)) assert.deepEqual(parseSystemCommand(text), expected, text)
})

test('sentences that only mention the computer never become a command', () => {
  for (const text of ['متقفلش الجهاز', 'لا تقفل الجهاز', 'اقفل البرنامج', 'اقفلي الباب', 'افتحي صفحة عن قفل الجهاز', 'ابعت لأحمد اقفل الجهاز', 'ليه الجهاز بيقفل لوحده؟',
    'لو البطارية قليلة اقفل الجهاز', 'turn off', 'do not shut down the computer', 'how do I restart my pc', 'اقفل الجهاز بعد ألف ساعة'])
    assert.equal(parseSystemCommand(text), null, text)
})

test('a model cannot schedule power, change login items or invent values', () => {
  assert.deepEqual(systemCommand({ op: 'shutdown', delayMs: 5000 }, { model: true }), { op: 'shutdown' })
  for (const bad of [{ op: 'autostart-on' }, { op: 'volume-set', value: 400 }, { op: 'folder', folder: '../..' }, { op: 'format' }, {}])
    assert.throws(() => systemCommand(bad, { model: true }))
})

test('a computer command is planned locally without a model', () => {
  const plan = quickPlan('علي الصوت', { desktop: true, mode: 'vision' })
  assert.equal(plan[0].op, 'volume-up')
  assert.equal(plan.at(-1).name, 'done')
  assert.equal(quickPlan('علي الصوت', { desktop: false, mode: 'vision' }), null)
})

function control(platform, extra = {}) {
  const calls = []
  const keys = []
  const system = createSystemControl({
    platform, env: { SystemRoot: 'C:\\Windows' }, shell: { openPath: async (path) => (calls.push(['open', path]), ''), openExternal: async (url) => calls.push(['external', url]) },
    folder: (name) => '/home/me/' + name, execFile: async (command, args) => (calls.push([command, ...args]), { stdout: '' }), mediaKeys: (codes, held = []) => keys.push([codes, held]),
    ...extra,
  })
  return { system, calls, keys }
}

test('Windows shuts down without forcing programs with unsaved work to close', async () => {
  const { system, calls } = control('win32')
  await system.perform({ op: 'shutdown' })
  await system.perform({ op: 'restart' })
  // Any timeout above zero would imply /f.
  assert.deepEqual(calls, [['C:\\Windows\\System32\\shutdown.exe', '/s', '/t', '0'], ['C:\\Windows\\System32\\shutdown.exe', '/r', '/t', '0']])
})

test('an exact Windows volume starts from zero, and mute always ends muted', async () => {
  const { system, keys } = control('win32')
  await system.perform({ op: 'volume-set', value: 30 })
  const pressed = keys.flatMap(([codes]) => codes)
  assert.equal(pressed.filter((code) => code === 0xae).length, 50)
  assert.equal(pressed.filter((code) => code === 0xaf).length, 15)
  keys.length = 0
  await system.perform({ op: 'mute' })
  assert.deepEqual(keys, [[[0xae, 0xaf, 0xad], []]])
})

test('sleep falls back to switching the screen off on computers with Modern Standby', async () => {
  const seen = []
  const api = (canSuspend) => () => ({ canSuspend: () => canSuspend, suspend: async (hibernate) => (seen.push(['suspend', hibernate]), true), screenOff: () => seen.push(['screen']) })
  await control('win32', { windowsApi: api(true) }).system.perform({ op: 'sleep' })
  await control('win32', { windowsApi: api(false) }).system.perform({ op: 'sleep' })
  assert.deepEqual(seen, [['suspend', false], ['screen']])
})

test('a scheduled shutdown waits, can be cancelled, and asks again when its time comes', async () => {
  const timers = []
  const due = []
  const { system, calls } = control('linux', {
    now: () => new Date('2026-01-01T10:00:00'), setTimer: (run, ms) => (timers.push({ run, ms }), timers.length), clearTimer: (id) => { timers[id - 1].run = () => {} },
    onScheduled: async (command) => due.push(command), locale: () => 'en-US',
  })
  assert.match((await system.perform({ op: 'shutdown', delayMs: 1_800_000 })).message, /at 10:30/)
  assert.equal(timers[0].ms, 1_800_000)
  assert.match((await system.perform({ op: 'cancel-power' })).message, /cancelled/)
  timers[0].run()
  assert.deepEqual(due, [])
  await system.perform({ op: 'restart', delayMs: 60_000 })
  timers[1].run()
  assert.deepEqual(due, [{ op: 'restart' }])
  assert.deepEqual(calls, [])
})

test('tasks saved for after a restart are dropped when the restart fails', async () => {
  const events = []
  const { system } = control('linux', {
    execFile: async () => { throw Object.assign(Error('denied'), { code: 1 }) }, beforePower: async () => (events.push('saved'), true), powerFailed: () => events.push('dropped'),
  })
  await assert.rejects(system.perform({ op: 'restart' }), /denied/)
  assert.deepEqual(events, ['saved', 'dropped'])
})
