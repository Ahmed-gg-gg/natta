// Requests about Natta herself: her window, her settings, her microphone. They never reach the
// task engine, and they are the only way a voice can open the full app.
import { commandText, hasArabic, normalizeArabic } from './arabic.mjs'

const APP = '(?:(?:ال)?(?:تطبيق|برنامج|ابلكيشن|ابليكيشن)(?: بتاعك| بتاعتك| ده)?|نفسك|(?:تطبيق |برنامج )?نطه|شباكك|نافذتك)'
const YOURS = '(?:اعداداتك|(?:ال)?اعدادات بتاع(?:تك|ك)|اعدادات (?:نطه|البرنامج|التطبيق)|ضبطك|سيتنجك|سيتنج(?:ز)? بتاع(?:تك|ك))'
const SHOW = '(?:افتح|افتحلي|وريني|اظهر|هات|هاتلي|طلع|شغل|تفتح)'
const HIDE = '(?:اقفل|قفل|اخفي|صغر|نزل|شيل|سكر)'
const EARS = '(?:ال)?(?:مايك|مايكروفون|ميكروفون|ميكرفون|مايكرفون|سماعك)'
const RULES = [
  [`${SHOW} (?:لي )?${YOURS}`, 'settings'],
  [`${SHOW} (?:ال)?(?:مفاتيح|مفتاح|كيز)(?: بتاعتك| بتاعك)?|(?:عايز|عاوز|عايزه) (?:اضيف|احط|اغير) (?:ال)?(?:مفتاح|مفاتيح)`, 'keys'],
  [`${SHOW} ${APP}`, 'open'],
  [`${HIDE} (?:${YOURS}|${APP})`, 'close'],
  [`(?:${HIDE}|اطفي|وقف|اكتم) ${EARS}|(?:بطلي?|وقفي?) (?:تسمع|سمع|استماع)(?:يني|ني|ي)?|(?:نام|نامي|روح نام|روحي نامي)`, 'mic-off'],
  ['(?:اختفي|اختف|استخبي|استخبي شويه|ابعد|ابعدي)(?: من قدامي| شويه)?', 'hide'],
  ['(?:اظهر|اظهري|تعالي|ارجعي|ارجع|انتي فين|انت فين)', 'show'],
  [`(?:اقفل|اقفلي|قفل|اخرج|اخرجي) (?:نفسك|نطه|البرنامج|التطبيق) خالص|(?:اخرج|اخرجي) خالص`, 'quit'],
].map(([source, name]) => [new RegExp(`^(?:${source})$`, 'u'), name])

/** @returns {'open'|'settings'|'keys'|'close'|'mic-off'|'hide'|'show'|'quit'|null} */
export function selfCommand(text) {
  if (!hasArabic(text) || String(text).length > 80) return null
  // Both the spoken form and the one without the feminine ending: "افتحي نفسك", "افتح نفسك".
  const forms = [commandText(text), normalizeArabic(text).replace(/[.!?, ]+$/, '')]
  for (const [pattern, name] of RULES.toReversed()) if (name === 'quit' && forms.some((form) => pattern.test(form))) return name
  for (const [pattern, name] of RULES) if (forms.some((form) => pattern.test(form))) return name
  return null
}
