// "لما التحميل يخلص اقفلي الجهاز": only when it is certainly over, and never when nothing was going on.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createAfter, receivedBytes } from '../desktop/after.mjs'
import { createDoer } from '../desktop/doer.mjs'
import { readSteps } from '../desktop/mind.mjs'
import { quickIntent } from '../src/quick-intents.mjs'

const soon = (ms) => new Promise((done) => setTimeout(done, ms))
/** Whether a promise is still open after a while. */
const waits = async (promise, ms = 60) => (await Promise.race([promise.then(() => 'over'), soon(ms)])) !== 'over'

test('what people say for it', () => {
  const said = (text) => quickIntent(text)?.map(({ do: kind, what, request }) => [kind, what, request])[0]
  assert.deepEqual(said('اقفلي الجهاز لما التحميل يخلص'), ['after', 'download', 'اقفلي الجهاز'])
  assert.deepEqual(said('لما التحميل يخلص اقفلي الجهاز'), ['after', 'download', 'اقفلي الجهاز'])
  assert.deepEqual(said('لما اللعبة تنزل اقفلي الجهاز'), ['after', 'download', 'اقفلي الجهاز'])
  assert.deepEqual(said('نيمي الجهاز بعد ما الفيلم يخلص'), ['after', 'sound', 'نيمي الجهاز'])
  assert.deepEqual(said('أول ما الماتش يخلص فكريني أكلم بابا'), ['after', 'sound', 'فكريني أكلم بابا'])
  assert.deepEqual(said('بعد ما الميتنج يخلص ابعتي لماما على الواتساب إني خلصت'), ['after', 'meeting', 'ابعتي لماما على الواتساب إني خلصت'])
  for (const other of ['لما تخلصي افتحي الإيميل', 'لما الأكل يخلص فكريني', 'لما التحميل يخلص', 'التحميل خلص']) assert.notEqual(said(other)?.[0], 'after', other)
  const read = (step) => readSteps({ steps: [step] })[0]
  assert.deepEqual(read({ do: 'after', what: 'program', name: 'Chrome', request: 'اقفلي الجهاز' }), { do: 'after', what: 'program', name: 'Chrome', request: 'اقفلي الجهاز' })
  assert.throws(() => read({ do: 'after', what: 'rain', request: 'x' }))
})

test('a download with a half finished file, and one that only the network shows', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'natta-after-'))
  let bytes = 0
  let fast = 0
  let slept = 0
  const after = createAfter({ folders: () => [folder], windows: () => [], ear: null, everyMs: 5, received: async () => (bytes += fast), awake: () => (slept++, () => slept--) })
  try {
    assert.equal(await after.begin('download'), null)
    const part = join(folder, 'Unconfirmed 123.crdownload')
    writeFileSync(part, 'x')
    const it = await after.begin('download')
    const over = it.over()
    assert.equal(await waits(over), true)
    assert.equal(slept, 1)
    rmSync(part)
    assert.equal(await waits(over, 400), false)
    assert.equal(slept, 0)
    // One that broke off last week is not under way.
    writeFileSync(part, 'x')
    utimesSync(part, new Date(Date.now() - 7 * 86_400_000), new Date(Date.now() - 7 * 86_400_000))
    assert.equal(await after.begin('download'), null)
    // A game in its own shop: no file in the folder, and the network is busy.
    fast = 10_000_000
    const game = (await after.begin('download')).over()
    assert.equal(await waits(game), true)
    fast = 0
    assert.equal(await waits(game, 600), false)
    // "وقفي كل حاجة"
    fast = 10_000_000
    const stop = new AbortController()
    const never = (await after.begin('download', '', stop.signal)).over(stop.signal)
    stop.abort(Error('stopped'))
    await assert.rejects(never, /stopped/)
    assert.equal(slept, 0)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('a film, a meeting and a program', async () => {
  let level = 0
  let open = []
  let ears = 0
  const ear = { open: async () => (ears++, true), level: async () => level, close: () => void ears-- }
  const after = createAfter({ folders: () => [], windows: () => open, ear, everyMs: 4, received: async () => 0 })
  assert.equal(await after.begin('sound'), null)
  assert.equal(ears, 0)
  level = 0.2
  const film = (await after.begin('sound')).over()
  level = 0
  await soon(20)
  level = 0.1 // a silent moment in the middle
  assert.equal(await waits(film, 80), true)
  level = 0
  assert.equal(await waits(film, 500), false)
  assert.equal(ears, 0)
  assert.equal(await after.begin('meeting'), null)
  open = [{ title: 'Zoom Meeting', process: 'Zoom' }, { title: 'x - Google Chrome', process: 'chrome' }]
  const meeting = (await after.begin('meeting')).over()
  const program = (await after.begin('program', 'كروم')).over()
  assert.equal(await waits(meeting), true)
  open = [{ title: 'Zoom Workplace', process: 'Zoom' }, { title: 'x - Google Chrome', process: 'chrome' }]
  assert.equal(await waits(meeting, 300), false)
  assert.equal(await waits(program), true)
  open = []
  assert.equal(await waits(program, 300), false)
})

test('she says when there is nothing to wait for, and what comes afterwards', async () => {
  let going = null
  const told = []
  const doer = createDoer({ after: { begin: async () => going } })
  const step = { do: 'after', what: 'download', name: '', request: 'اقفلي الجهاز' }
  const options = { request: 'x', away: (...all) => told.push(all) }
  assert.deepEqual([(await doer([step], options)).ok, told], [false, []])
  going = { over: async () => {} }
  const result = await doer([step], options)
  assert.deepEqual([result.ok, result.then, told], [true, 'اقفلي الجهاز', [['تمام. لما التحميل يخلص: اقفلي الجهاز', { stage: 'after', name: 'التحميل' }]]])
})

test('this computer says how much it received', { skip: !['linux', 'win32'].includes(process.platform) }, async () => {
  assert.ok((await receivedBytes()) > 0)
})
