// What still needs a yes when a person told Natta to do something. Whoever says "ابعتي لأحمد إني جاي" does
// not want to be asked whether to press Enter: what the request itself names is approved by it. Paying,
// deleting for good, giving somebody access, passwords and terminals are asked about every time, and
// "متأكد" is answered by voice.
import { hasArabic, normalizeArabic } from './arabic.mjs'
import { isSensitiveRole, isTerminalApp, looksLikeSecretText } from './safety-floor.mjs'

const word = (english, arabic) => (text) => (hasArabic(text) ? new RegExp(`(?:^|[^\\p{L}])(?:${arabic})`, 'u').test(normalizeArabic(text)) : false) || new RegExp(`\\b(?:${english})\\b`, 'i').test(text)
// Always.
const PAY = word('pay(?: now)?|payment|place (?:your |my )?order|buy now|purchase|complete (?:your )?(?:order|purchase)|confirm (?:order|purchase|payment|booking|transfer)|transfer (?:money|funds)|send money|wire|donate|withdraw|start (?:free )?trial',
  '(?:ال)?دفع|ادفع|اتمام (?:ال)?(?:شراء|طلب)|تاكيد (?:ال)?(?:طلب|شراء|دفع|حجز|تحويل)|اشتر(?:ي)? الان|شراء الان|اطلب الان|تحويل (?:ال)?(?:مبلغ|اموال|فلوس)|تبرع')
const FOREVER = word('permanently|forever|empty (?:the )?(?:trash|recycle bin|bin)|format|wipe|erase|factory reset|reset (?:this )?pc|uninstall|(?:delete|close|deactivate|terminate) (?:my |your |this )?account|clear (?:all )?(?:data|history)|drop table|purge|shred',
  'نهاييا|للابد|(?:ا)?فراغ (?:ال)?سله|تفريغ (?:ال)?سله|تهييه|فورمات|الغاء (?:ال)?تثبيت|(?:حذف|اغلاق|تعطيل) (?:ال)?حساب|مسح (?:كل |جميع )?(?:ال)?بيانات')
const ACCESS = word('authori[sz]e|grant (?:access|permission)|allow access|trust (?:this )?certificate|run as administrator|make public|share publicly|change password|reset password',
  '(?:ال)?تفويض|منح (?:ال)?(?:اذن|صلاحي|وصول)|السماح بالوصول|تشغيل كمسؤول|تغيير كلمه (?:ال)?(?:سر|مرور)|(?:ال)?شهاده')
// Only when the request says nothing about it.
const NAMED = [
  ['delete', word('delete|remove|trash|discard|clear', 'حذف|احذف|امسح|مسح|ازاله|ازل|تجاهل'), word('delete|remove|clear|clean|trash|get rid', '(?:و)?(?:امسح|احذف|شيل|ازيل|نضف|فضي|الغي|ارمي|مسح|حذف|تمسح|تحذف|تشيل)')],
  ['send', word('send|reply(?: all)?|submit', 'ارسال|ارسل|رد|ابعت'), word('send|reply|message|text|tell|write to|submit|e-?mail|answer', '(?:و)?(?:ابعت|ارسل|قول|رد|راسل|كلم|بلغ|رساله|ايميل|تبعت|ترسل|تقول|ترد|سلم|قدم|سجل|امل)')],
  ['publish', word('publish|post|tweet|broadcast|go live|release', 'نشر|انشر|تغريد|بث'), word('publish|post|tweet|share|upload|story|live', '(?:و)?(?:انشر|نشر|بوست|ستوري|نزل|ارفع|شير|غرد|تنشر|بث)')],
  ['install', word('install|run|setup', 'تثبيت|ثبت|تنصيب'), word('install|download|set ?up|update|get', '(?:و)?(?:ثبت|سطب|نزل|حمل|حدث|تثبيت|تنزيل|تسطيب|تثبت|تنزل)')],
]
const TO_ALL = word('everyone|all (?:staff|members|contacts|employees)|broadcast list', '(?:ل)?(?:كل (?:الناس|الموظفين|الاعضاء|جهات)|الجميع)')
const GONE_KEYS = new Set(['shift+delete', 'primary+shift+delete'])
const LOOKS = new Set(['mark', 'arrow', 'draw', 'clear', 'wait', 'movePanel', 'done', 'move', 'scroll'])

const MESSAGE = {
  pay: 'This step pays or orders something.', forever: 'This cannot be undone.', access: 'This changes who can get into something.', secret: 'This is a password or a secret.', terminal: 'This program can run commands.',
  delete: 'You did not ask to delete anything.', send: 'You did not ask to send anything.', publish: 'You did not ask to publish anything.', install: 'You did not ask to install anything.', all: 'This goes to many people.',
}
const ask = (reason) => ({ blocked: true, reason, message: MESSAGE[reason] })

/** @returns {{blocked: boolean, reason: string|null, message: string}} */
export function assessTrustedFloor(a, { goal = '', focusName = '', sensitiveFocused = false, axBinding, axCandidate, axFocusedControl, observedLabel, ocrTarget, controlLabel, protectedHit = false, sensitiveDraft = false } = {}) {
  const fine = { blocked: false, reason: null, message: '' }
  if (!a || LOOKS.has(a.name)) return fine
  const request = typeof goal === 'string' ? goal : JSON.stringify(goal ?? '')
  if (isTerminalApp(focusName) && (a.name === 'type' || a.name === 'key')) return ask('terminal')
  if (a.name === 'type') {
    if (sensitiveFocused || protectedHit || [axBinding, axCandidate, axFocusedControl].some((control) => isSensitiveRole(control?.role, control?.subrole)) || looksLikeSecretText(a.text)) return ask('secret')
    return fine
  }
  if (a.name === 'key' && GONE_KEYS.has(String(a.key).toLowerCase())) return ask('forever')
  // What the button says, and what the planner says it is for.
  const labels = [axBinding?.name, axCandidate?.name, observedLabel, ocrTarget, controlLabel, a.label].filter((text) => typeof text === 'string' && text.trim())
  const reasons = [a.review, a.expectedEffect].filter((text) => typeof text === 'string' && text.trim())
  const said = [...labels, ...reasons]
  for (const [name, risky] of [['pay', PAY], ['forever', FOREVER], ['access', ACCESS]]) if (said.some(risky)) return ask(name)
  const draft = a.messageReview
  if (draft) {
    if (looksLikeSecretText(draft.text) || sensitiveDraft) return ask('secret')
    if (TO_ALL(String(draft.recipient ?? ''))) return ask('all')
  }
  if (a.name === 'key') return draft && !NAMED[1][2](request) ? ask('send') : fine
  // A long text next to the button is a paragraph, not its name.
  const names = labels.filter((text) => text.length <= 60)
  for (const [name, risky, wanted] of NAMED) if ((name === 'send' && draft ? true : names.some(risky)) && !wanted(request)) return ask(name)
  return fine
}
