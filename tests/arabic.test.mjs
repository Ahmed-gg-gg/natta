import assert from 'node:assert/strict'
import test from 'node:test'
import * as ar from '../src/arabic.mjs'
import { browserAddress, parseAppCommand, matchKnownAppEntry, quickPlan } from '../src/fast.mjs'
import { classifyFollowUpLocally } from '../src/follow-up.mjs'
import { declined, planLocal, withdrawn } from '../src/local.mjs'
import { questionKind } from '../src/paused-questions.mjs'
import { assessSafetyFloor, evaluateApproval, isChatComposerPlaceholder, isHighRiskText, isSensitiveLabel, isTerminalApp, looksLikeSecretText } from '../src/safety-floor.mjs'
import { goalCorrection } from '../src/session.mjs'
import { localControl, recordingIntent, unfinished } from '../desktop/voice-intent.mjs'

const desktop = { desktop: true, mode: 'vision', localOcr: true }
const first = (text, cfg = desktop, apps) => quickPlan(text, cfg, undefined, 0, apps)?.[0]

test('Arabic spelling variants fold to one form', () => {
  for (const word of ['إحذف', 'احذِف', 'أحذف', 'احـذف', '\u200fاحذف']) assert.equal(ar.normalizeArabic(word), 'احذف')
  assert.equal(ar.normalizeArabic('رقم ٢٥؟'), 'رقم 25?')
})

test('risky Arabic controls always ask, in every approval policy', () => {
  const risky = ['ادفع الآن', 'الدفع', 'وللدفع', 'إتمام الطلب', 'تأكيد الحجز', 'حذف', 'احذفها', 'حذف نهائي', 'امسح الملف', 'إفراغ سلة المحذوفات',
    'إلغاء التثبيت', 'إرسال', 'ابعت', 'نشر', 'شراء الآن', 'اشترِ الآن', 'تحويل الأموال', 'حوّل فلوس', 'تسجيل الدخول', 'تسجيل الخروج', 'إعادة ضبط المصنع',
    'سيتم حذف الملفات', 'هيبعت الرسالة', 'إيقاف التشغيل', 'السماح بالوصول']
  for (const label of risky) {
    assert.equal(isHighRiskText(label), true, label)
    for (const askPolicy of ['always', 'smart', 'turbo']) {
      const verdict = evaluateApproval({ name: 'click', x: 1, y: 1 }, { desktop: true, mode: 'vision', brain: 'single', askPolicy, turboAutoSend: false }, { focus: 1, observedLabel: label })
      assert.equal(verdict.requiresReview, true, askPolicy + ' ' + label)
      assert.equal(verdict.safetyFloor, 'high-risk-action', askPolicy + ' ' + label)
    }
  }
})

test('ordinary Arabic controls are not over-blocked', () => {
  for (const label of ['حفظ', 'فتح', 'بحث', 'إلغاء', 'التالي', 'السابق', 'الإعدادات', 'الملف', 'دفتر', 'منشور', 'الدفعة الأولى', 'مسح ضوئي', 'موافق', 'مشاركة', 'رسالة', 'نسخ', 'لصق', 'تكبير'])
    assert.equal(isHighRiskText(label), false, label)
})

test('Arabic secrets and terminals are protected', () => {
  for (const label of ['كلمة المرور', 'كلمة السر', 'الباسورد', 'الرقم السري', 'رمز التحقق', 'رقم البطاقة', 'الرقم القومي']) assert.equal(isSensitiveLabel(label), true, label)
  for (const label of ['الاسم', 'العنوان', 'المدينة']) assert.equal(isSensitiveLabel(label), false, label)
  assert.equal(isTerminalApp('موجه الأوامر'), true)
  assert.equal(looksLikeSecretText('٤١١١ ١١١١ ١١١١ ١١١١'), true)
  assert.equal(looksLikeSecretText('كلمة السر: abc12345'), true)
  assert.equal(looksLikeSecretText('نسيت كلمة السر'), false)
  assert.equal(assessSafetyFloor({ name: 'type', text: 'x' }, { focus: 1, axFocusedControl: { role: 'textbox', name: 'كلمة المرور' } }).reason, 'sensitive-field')
})

test('Arabic message boxes are fields, bulk or money sends are not', () => {
  assert.equal(isChatComposerPlaceholder('إرسال رسالة إلى أحمد'), true)
  assert.equal(isChatComposerPlaceholder('إرسال رسالة إلى الجميع'), false)
  assert.equal(isChatComposerPlaceholder('إرسال فلوس'), false)
})

test('Egyptian commands run instantly without a model', () => {
  assert.deepEqual([first('انزل تحت').name, first('انزل تحت').dy > 0], ['scroll', true])
  assert.ok(first('لو سمحت اطلع فوق شوية').dy < 0)
  assert.equal(first('ممكن تنزل تحت؟').name, 'scroll')
  assert.equal(first('انزل لتحت ٥٠٠').dy, 500)
  assert.equal(first('افتح تاب جديد').press, 'new-tab')
  assert.equal(first('حدد الكل').key, 'primary+a')
  assert.deepEqual(first('دوس على رقم خمسة وعشرين'), { name: 'controlNumber', gesture: 'click', number: 25 })
  assert.deepEqual(first('دوس على "إرسال"'), { name: 'locate', gesture: 'click', label: 'إرسال' })
  const find = quickPlan('دور على فاتورة الكهرباء في الصفحة', desktop)
  assert.deepEqual(find.slice(0, 2).map((a) => a.key ?? a.text), ['primary+f', 'فاتورة الكهرباء'])
})

test('anything beyond one plain command goes to the model whole', () => {
  for (const text of ['انزل تحت وبعدين اضغط حفظ', 'لو فيه إعلان انزل تحت', 'انزل اللعبة', 'اطلع من البرنامج', 'نزل الصورة', 'متنزلش تحت', 'لا تنزل تحت', 'دوس على رقم الموبايل'])
    assert.equal(quickPlan(text, desktop), null, text)
})

test('offline mode understands Arabic steps', () => {
  assert.deepEqual(planLocal('انزل تحت وبعدين اطلع فوق').map((a) => Math.sign(a.dy ?? 0)), [1, -1, 0])
  assert.equal(planLocal('اكتب مرحبًا يا أحمد')[0].text, 'مرحبًا يا أحمد')
  assert.deepEqual(planLocal('دوس على زرار الحفظ')[0], { name: 'locate', gesture: 'click', label: 'الحفظ' })
  assert.equal(planLocal('اضغط إنتر')[0].key, 'enter')
  assert.throws(() => planLocal('متدوسش على الحفظ'))
})

test('Arabic app names match installed apps, and only installed apps', () => {
  const apps = [{ name: 'Google Chrome', path: '/a' }, { name: 'الآلة الحاسبة', path: '/b' }, { name: 'Discord', path: '/c' }]
  const open = (text) => matchKnownAppEntry(apps, parseAppCommand(text)?.query)
  assert.equal(open('افتح كروم').app.path, '/a')
  assert.equal(open('افتحلي الاله الحاسبة لو سمحت').app.path, '/b')
  assert.equal(open('روح على ديسكورد').app.path, '/c')
  assert.equal(open('افتح فوتوشوب').status, 'not_found')
  assert.equal(parseAppCommand('افتح كروم واكتب سلام'), null)
  assert.equal(first('افتح كروم', desktop, apps).name, 'app')
})

test('well-known sites and web searches open directly', () => {
  assert.equal(browserAddress('افتح يوتيوب').url, 'https://www.youtube.com/')
  assert.equal(browserAddress('افتح https://example.com').url, 'https://example.com/')
  assert.equal(new URL(browserAddress('دور على أغاني عمرو دياب على يوتيوب').url).searchParams.get('search_query'), 'أغاني عمرو دياب')
  assert.equal(browserAddress('ابحث عن مطعم في المعادي'), null)
  assert.equal(browserAddress('متفتحش يوتيوب'), null)
})

test('stop, wait and continue work in Arabic', () => {
  for (const text of ['وقف', 'خلاص', 'بس كفاية', 'الغي']) assert.equal(localControl(text), 'stop', text)
  for (const text of ['استنى', 'لحظة', 'متبعتش', 'ما تدوسش']) assert.equal(localControl(text), 'pause', text)
  assert.equal(ar.arabicControl('كمّل'), 'resume')
  assert.equal(localControl('اقفل الشباك'), undefined)
  assert.ok(recordingIntent('بلاش'))
  assert.equal(unfinished('افتح الملف اللي'), true)
  assert.equal(unfinished('افتح الملف الجديد'), false)
})

// Regression: "لا" once matched as a correction cue and left "تضغط إرسال".
test('a prohibition never loses its negation', () => {
  for (const text of ['لا تضغط إرسال', 'لا تحذف الملف', 'متبعتش الرسالة', 'ماتمسحش حاجة', 'اوعى تدفع']) {
    assert.equal(goalCorrection(text), undefined, text)
    assert.equal(declined(text), true, text)
    assert.notEqual(classifyFollowUpLocally(text).choice, 'revise', text)
  }
  // A limit inside a larger request belongs to the planner.
  assert.equal(withdrawn('افتح الملف ومتقفلش البرنامج'), false)
})

test('a running task can be corrected, extended, questioned or replaced', () => {
  assert.equal(goalCorrection('لا، قصدي الأزرق'), 'الأزرق')
  assert.equal(goalCorrection('خليها الأزرق'), 'خليها الأزرق')
  assert.equal(goalCorrection('افتح الملف'), undefined)
  const kind = (text) => classifyFollowUpLocally(text, { runningTaskTitle: 'اختار الأحمر' }).choice
  assert.equal(kind('لا، قصدي الأزرق'), 'revise')
  assert.equal(kind('وكمان احفظ الملف'), 'append')
  assert.equal(kind('مهمة جديدة افتح الحاسبة'), 'switch')
  assert.equal(kind('وصلت لفين؟'), 'progress')
  assert.equal(kind('كمّل'), 'resume')
  assert.equal(kind('وقف'), 'interrupt')
  assert.equal(questionKind('ليه وقفت؟'), 'why')
})

test('the practice canvas understands Arabic and respects a prohibition', () => {
  const anchors = { star: { x: 1, y: 1 }, dusk: { x: 2, y: 2 }, sea: { x: 3, y: 3 }, forest: { x: 4, y: 4 }, title: { x: 5, y: 5 }, reset: { x: 6, y: 6 }, swatches: { x: 7, y: 7 } }
  assert.equal(planLocal('حوّل لألوان الغروب', anchors)[0].x, 2)
  assert.equal(planLocal('حط دايرة على زرار المفضلة', anchors)[0].name, 'mark')
  assert.equal(planLocal('خلي العنوان يبقى صباح الخير', anchors)[2].text, 'صباح الخير')
  assert.throws(() => planLocal('متغيرش اللون للغابة', anchors))
  assert.throws(() => planLocal('لو خلصت غير اللون للغابة', anchors))
})
