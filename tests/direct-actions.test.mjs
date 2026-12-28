import assert from 'node:assert/strict'
import test from 'node:test'
import { modelAction, parseResult } from '../src/actions.mjs'
import { assessDirect, localCommand } from '../src/direct-actions.mjs'
import { assessSafetyFloor } from '../src/safety-floor.mjs'
import { Session, defaults } from '../src/session.mjs'

const plan = (...actions) => parseResult(JSON.stringify({ actions }))

test('a model can open only plain https addresses', () => {
  assert.equal(plan({ name: 'openUrl', url: 'https://www.google.com/search?q=x' })[0].url, 'https://www.google.com/search?q=x')
  for (const url of ['http://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:pw@example.com', 'https://localhost', 'ms-settings:', 'https://a.com/ b', ''])
    assert.throws(() => plan({ name: 'openUrl', url }), undefined, url)
  assert.throws(() => plan({ name: 'openApp', app: 'C:\\Windows\\cmd.exe' }))
})

test('known sites and sites the person named open at once, others ask', () => {
  const ask = (url, goal = '') => assessDirect({ name: 'openUrl', url }, { goal }).review
  assert.equal(ask('https://www.youtube.com/'), false)
  assert.equal(ask('https://example.org/page'), true)
  assert.equal(ask('https://example.org/page', 'افتحي example.org'), false)
  assert.equal(ask('https://example.org.evil.com/', 'افتحي example.org'), true)
  assert.equal(ask('https://notexample.org/', 'افتحي example.org'), true)
  assert.equal(ask('https://www.google.com/search?q=' + 'a'.repeat(700)), true)
  assert.equal(assessDirect({ name: 'openUrl', url: 'https://www.youtube.com/' }, { policy: 'always' }).review, true)
  assert.equal(assessDirect({ name: 'openApp', app: 'PowerShell' }, { policy: 'turbo' }).review, true)
  assert.equal(assessDirect({ name: 'openApp', app: 'Calculator' }, { policy: 'smart' }).review, false)
  assert.equal(assessDirect({ name: 'openApp', app: 'Cloudflare WARP' }, { policy: 'smart' }).review, false, 'a VPN, not the terminal called Warp')
})

test('JSON can never claim that a command came from the person', () => {
  const action = modelAction({ name: 'system', op: 'shutdown', local: true, [String(localCommand)]: true })
  assert.equal(action[localCommand], undefined)
  for (const policy of ['always', 'smart', 'turbo']) {
    const verdict = assessDirect(action, { policy })
    assert.equal(verdict.review, true)
    assert.equal(verdict.countdownMs, undefined)
  }
})

function session(plans, { perform = async () => ({}) } = {}) {
  const states = []
  const done = []
  const s = new Session({
    focusToken: () => 1, plan: async (task) => plans.shift()(task), perform: async () => {},
    runDirect: async (a, options) => (done.push(a), perform(a, options)),
  }, (state) => states.push(state))
  s.config = { ...defaults, desktop: true, mode: 'vision', askPolicy: 'smart' }
  return { s, states, done }
}

test('the person’s own shutdown counts down, and a no leaves the computer on', async () => {
  const { s, done } = session([])
  const work = s.submit('اقفلي الجهاز')
  await new Promise((ready) => setTimeout(ready, 10))
  assert.equal(s.state.phase, 'review')
  assert.equal(s.state.countdownMs, 10_000)
  s.review(s.state.id, false)
  await work
  assert.deepEqual(done, [])
  assert.equal(s.state.phase, 'idle')
})

test('a failed direct action is reported to the planner, which tries another way', async () => {
  const notes = []
  const { s, states } = session([
    () => [{ name: 'openApp', app: 'Photoshop' }],
    (task) => (notes.push(task.history.at(-1).note), [{ name: 'done', text: 'مش موجود', outcome: 'not_found' }]),
  ], { perform: async () => { throw Error('not installed') } })
  await s.submit('افتحي فوتوشوب على صورة')
  assert.deepEqual(notes, ['Did not work: not installed'])
  assert.equal(states.at(-1).outcome, 'not_found')
})

test('other programs cannot use Natta to run computer commands', () => {
  const { s } = session([])
  for (const action of [{ name: 'system', op: 'shutdown' }, { name: 'openUrl', url: 'https://www.youtube.com/' }, { name: 'openApp', app: 'Calculator' }])
    assert.throws(() => s.submitActions([action]))
})

test('a task that others depend on goes to the model, which can see the result', async () => {
  const seen = []
  const { s, done } = session([
    (task) => (seen.push(task.taskList), [{ name: 'openUrl', url: 'https://www.google.com/search?q=x' }]),
    () => [{ name: 'done', text: 'لقيتها', outcome: 'success' }],
  ])
  await s.submit('دوري على سماعة في جوجل', { taskList: { step: 1, total: 2, needsOutcome: true, tasks: [] } })
  assert.equal(seen[0].needsOutcome, true)
  assert.equal(done[0].name, 'openUrl')
  assert.equal(s.state.outcome, 'success')
})

test('starting a download or an install always asks, opening the folder does not', () => {
  const blocked = (label) => assessSafetyFloor({ name: 'click', x: 1, y: 1 }, { observedLabel: label }).blocked
  for (const label of ['Download', 'Download for Windows', 'Install now', 'setup.exe', 'تنزيل', 'تحميل الملف', 'تثبيت', '下载']) assert.equal(blocked(label), true, label)
  for (const label of ['Downloads', 'التنزيلات', 'Installed apps', 'Search', 'تحميلات']) assert.equal(blocked(label), false, label)
})
