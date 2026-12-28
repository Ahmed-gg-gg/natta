import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateApproval } from '../src/safety-floor.mjs'

const config = { desktop: true, mode: 'vision', brain: 'single', askPolicy: 'turbo', trustRequest: true }
const asks = (goal, action, ctx = {}) => evaluateApproval(action, config, { goal, focus: 'w', voice: true, ...ctx }).safetyFloor
const click = (label) => ({ name: 'click', x: 1, y: 1, label })
const enter = { name: 'key', key: 'enter' }

test('what the request says is not asked about again, by voice either', () => {
  for (const [goal, action] of [
    ['ابعتي لأحمد على الواتساب إني جاي', enter], ['ابعتي لأحمد إني جاي', { ...click('إرسال'), messageReview: { recipient: 'أحمد', text: 'أنا جاي' } }], ['قولي لماما هتأخر', { ...enter, messageReview: { recipient: 'ماما', text: 'هتأخر' } }],
    ['امسحي الإيميلات القديمة', click('Delete')], ['انشري البوست ده', click('Post')], ['نزّلي الملف', click('Download')], ['سجلي دخول', click('Sign in')], ['دوسي على زرار اشتراك', click('Subscribe')],
    ['دوري على سماعة', enter], ['افتحي أي حاجة', { name: 'key', key: 'primary+v' }], ['اكتبي قصيدة', { name: 'type', text: 'سطر\nسطر تاني' }], ['املي الفورم', click('Submit')],
  ]) assert.equal(asks(goal, action), null, goal)
})

test('money, things that cannot be undone, access and secrets are always asked about', () => {
  for (const [goal, action, reason, more = {}] of [
    ['اشتري السماعة دي', click('Buy now'), 'pay'], ['اطلبي بيتزا', click('تأكيد الطلب'), 'pay'], ['كمّلي', { ...click('التالي'), expectedEffect: 'Place order' }, 'pay'],
    ['امسحي كل حاجة', click('Empty Recycle Bin'), 'forever'], ['امسحي الملف', { name: 'key', key: 'shift+delete' }, 'forever'], ['اقفلي حسابي', click('Delete my account'), 'forever'], ['امسحي البرنامج', click('إلغاء التثبيت'), 'forever'],
    ['خليه يشوف الملفات', click('Grant access'), 'access'], ['اكتبي الباسورد', { name: 'type', text: 'abc' }, 'secret', { sensitiveFocused: true }], ['اكتبي', { name: 'type', text: 'sk-or-v1-0123456789abcdef0123' }, 'secret'],
    ['اكتبي dir', { name: 'type', text: 'dir' }, 'terminal', { focusName: 'Windows PowerShell' }], ['ابعتي لكل الموظفين', { ...click('Send'), messageReview: { recipient: 'All staff', text: 'hi' } }, 'all'],
  ]) assert.equal(asks(goal, action, more), reason, goal)
})

test('a page cannot make her send, delete or install something nobody asked for', () => {
  for (const [action, reason] of [[click('Send'), 'send'], [click('حذف'), 'delete'], [click('Install'), 'install'], [click('Publish'), 'publish'], [{ ...enter, messageReview: { recipient: 'x', text: 'y' } }, 'send']]) assert.equal(asks('افتحي الصفحة', action), reason)
})

test('people who want to be asked every time still are', () => {
  assert.equal(evaluateApproval(enter, { ...config, askPolicy: 'always' }, { goal: 'ابعتي', focus: 'w' }).requiresReview, true)
})
