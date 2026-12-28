import assert from 'node:assert/strict'
import { test } from 'node:test'
import { executionSettings } from '../desktop/native-route.mjs'
import { assessDirect } from '../src/direct-actions.mjs'
import { quickPlan } from '../src/fast.mjs'
import { evaluateApproval } from '../src/safety-floor.mjs'

// What the settings of Natta promise: "في الحاجات الخطيرة بس", "أكتر شوية", "قبل كل خطوة".
const settings = (askPolicy, extra = {}) => executionSettings({ mode: 'local', desktop: true, brain: 'single', quick: true, localAx: true, askPolicy, trustDirect: true, ...extra }, {}, false, false, { platform: 'win32' })
const asks = (text, config, context = {}) => {
  const [step] = quickPlan(text, { desktop: true, mode: 'vision', quick: true }, undefined, 0, { apps: [] })
  return evaluateApproval(step, config, { local: true, focus: 7, voice: true, ...context }).requiresReview
}

test('a plain command is its own approval for people who only want to be asked about risky things', () => {
  const config = settings('turbo')
  assert.equal(config.askPolicy, 'turbo', 'also before there is any key')
  for (const text of ['تراجع', 'حددي الكل', 'خليه بولد', 'انزلي تحت']) assert.equal(asks(text, config), false, text)
  assert.equal(asks('تراجع', config, { focusName: 'Windows Terminal' }), true, 'a terminal stays a terminal')
  assert.equal(asks('تراجع', config, { sensitiveFocused: true }), true, 'a password field stays a password field')
  assert.equal(asks('تراجع', config, { focus: null }), true, 'nobody knows where this would go')
})

test('risky keys are asked about under every choice', () => {
  for (const askPolicy of ['turbo', 'smart', 'always'])
    for (const key of ['delete', 'primary+x', 'primary+w', 'alt+f4']) assert.equal(evaluateApproval({ name: 'key', key }, settings(askPolicy), { local: true, focus: 7 }).requiresReview, true, key)
})

test('"قبل كل خطوة" asks before plain commands too, and other programs are never trusted like the person', () => {
  const always = settings('always')
  assert.equal(always.trustDirect, undefined)
  assert.equal(asks('تراجع', always), true)
  assert.equal(evaluateApproval({ name: 'key', key: 'primary+z' }, settings('turbo'), { external: true, focus: 7 }).requiresReview, true)
  assert.equal(executionSettings({ mode: 'local', desktop: true, askPolicy: 'turbo' }, {}, false, false, { platform: 'win32' }).askPolicy, 'always', 'the original program keeps its own rules')
})

test('"انسخي" and "دوسي انتر" are done at once, except where they could run a command', () => {
  const press = (key, policy, front) => assessDirect({ name: 'system', op: 'press', press: key }, { policy, local: true, front }).review
  assert.equal(press('enter', 'turbo', ['chrome', 'WhatsApp - Google Chrome']), false)
  assert.equal(press('paste', 'smart', ['notepad', 'Untitled - Notepad']), false)
  assert.equal(press('paste', 'turbo', ['WindowsTerminal', 'Windows PowerShell']), true)
  assert.equal(press('enter', 'turbo', ['cmd', 'Command Prompt']), true)
  assert.equal(press('copy', 'turbo', ['WindowsTerminal', 'Windows PowerShell']), false)
  assert.equal(press('copy', 'always', ['notepad', 'Untitled - Notepad']), true, 'every single key, as promised')
})
