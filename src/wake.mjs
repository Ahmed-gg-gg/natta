// Finds the name "نطة" in what a speech recognizer wrote, and the request around it. It is said alone or
// after "يا". Small recognizers rarely write an unusual name the same way twice (نقطة، نطا، نطقة، نقة),
// so this looks for its sound: ن followed by a heavy ط/ق/ض/ظ.
import { normalizeArabic } from './arabic.mjs'

const HEAVY = 'طقضظ'
// After "يا" nearly nothing else sounds like this, so the match can be generous.
const CALLED = new RegExp(`^(?:ن+[${HEAVY}][\\p{L}]{0,4}|نا[${HEAVY}][هاي]?|نت[هاي]?|نات[هاي]|لط[ها]|نص[هي]|n+a+t+a+h?)$`, 'u')
// People and things that are really called with "يا".
const OTHERS = /^(?:نقيب|نقاش|نقابه|نقمه|نضيف|نضيفه|نظيف|نظيفه|نظام|نظر|نضر)$/
// Words people really begin a sentence with. "نقول" is not her name, however close it comes.
const WE = /^(?:نقول\p{L}*|نقعد|نقدر|نقفل|نقرا|نقرر|نقوم|نقابل|نقسم|نقطع|نقضي|نقلب|نقلل|نقبض|نقي|نقص|نطلع|نطلب|نطبخ|نطول|نضحك|نضرب|نضيع|نضفي|نضمن|نظبط|نظاره|نظري\p{L}*|نقود|نقله|نقل)$/u
// "يا" swallowed by the name: يانطه، ينطق.
const JOINED = new RegExp(`^يا?ن[${HEAVY}][\\p{L}]{0,4}$`, 'u')
// Without "يا" only spellings nobody uses for anything else are certain.
const CERTAIN = /^(?:نط[هات]?|نطاه|نطي|نطع|نطح|نضط[هع]?|ناط[ها]|natta)$/
const POSSIBLE = new RegExp(`^(?:ن[${HEAVY}][\\p{L}]{0,3}|نت[ها]?|نات[ها]|نب[تط]|بط[ها]|لط[ها]|قط[ها])$`, 'u')
// Said all by itself, with a pause before and after, the sound alone is enough: nobody says "نقطة" to an empty room.
const ALONE = /^(?:نقط[هات]|نطق[هات]?|نطف|نطفه|نطعه|نضط|نتا|ناتا|لطه)$/
const GREETING = /^(?:اسمعي?|اسمعيني|بقولك|الو|هاي|هاي يا|هلا|طب|طيب|بصي|لو سمحتي|من فضلك|معلش|اه|يعني|و|hey|ok|اوكي)$/

// Dots and colons survive only inside numbers and addresses (3.5, 7:30, youtube.com).
const plain = (text) => normalizeArabic(text).replace(/[^\p{L}\p{N}%.:/+-]+/gu, ' ').replace(/[.:/+-]+(?=\s|$)|(?<=^|\s)[.:/]+/gu, ' ').trim()
// Each word as written, next to its plain form. The request keeps the spelling of the speaker.
const tokens = (text) => String(text ?? '').normalize('NFC').split(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069▁]+|(?<=[،,؛;!?؟])/u)
  .map((raw) => ({ raw, word: plain(raw) })).filter(({ word }) => word)
const join = (list) => list.map(({ raw }) => raw).join(' ').replace(/^[\s،,؛;:.!?؟-]+|[\s،,؛;:.-]+$/gu, '').replace(/^(?:يا|و)\s+(?=\S)/u, '').trim()

/**
 * @returns {{level: 'sure'|'maybe', rest: string}|null} `rest` is the request without the name.
 * "maybe" means the name was probably said, but the request has to make sense to be trusted.
 */
export function findName(text) {
  const list = tokens(text)
  if (!list.length || list.length > 90) return null
  const word = (i) => list[i]?.word ?? ''
  for (let i = 0; i < list.length; i++) {
    if (!['يا', 'ya', 'ي'].includes(word(i)) || !CALLED.test(word(i + 1)) || OTHERS.test(word(i + 1))) continue
    // "اسمعي يا نطة، ..." The greeting belongs to the call, not to the request.
    let before = list.slice(0, i)
    if (before.length <= 3 && before.every((item) => GREETING.test(item.word))) before = []
    return { level: 'sure', rest: join([...before, ...list.slice(i + 2)]) }
  }
  // "يا انت" is what the recognizer writes when the name was swallowed. People also say it to each other.
  if (word(0) === 'يا' && /^انت[هي]?$/.test(word(1)) && list.length > 2) return { level: 'maybe', rest: join(list.slice(2)) }
  let start = 0
  while (start < Math.min(2, list.length - 1) && GREETING.test(word(start))) start++
  if (CERTAIN.test(word(start)) || (list.length === start + 1 && ALONE.test(word(start)))) return { level: 'sure', rest: join(list.slice(start + 1)) }
  if ((JOINED.test(word(start)) || POSSIBLE.test(word(start))) && !OTHERS.test(word(start)) && !WE.test(word(start))) return { level: 'maybe', rest: join(list.slice(start + 1)) }
  // "افتحي يوتيوب نطة"
  if (list.length > 1 && CERTAIN.test(word(list.length - 1))) return { level: 'maybe', rest: join(list.slice(0, -1)) }
  return null
}

// How a request starts. Used to decide whether an uncertain name was really the name.
const VERBS = ('افتح اقفل اغلق شغل وقف دور ابحث اكتب ابعت ارسل علي وطي زود قلل كبر صغر انزل اطلع نزل طلع روح ارجع هات خد خدي اعمل امسح شيل انسخ احفظ الصق ' +
  'صور سجل قول قولي وري وريني اعرض اختار دوس اضغط اتصل رد ترجم لخص احسب ذكر فكر نيم اكتم اسكت كمل استني بطل غير بدل ظبط اضبط نضف حدد رتب انقل حمل').split(' ')
const START = new RegExp(`^(?:(?:ممكن|عايز(?:ك|اك|ه|اكي)?|عاوز(?:ك|اك|ه|اكي)?|لو سمحتي?|من فضلك|طب|يلا)\\s+)*(?:ت)?(?:${VERBS.join('|')})(?:ي|يلي|لي|لنا|ه|ها)?(?:\\s|$)`, 'u')
const QUESTION = /^(?:كام|الساعه|ايه|فين|امتي|مين|ليه|ازاي|هل|النهارده|بكره|درجه|سعر|كم|ما|من هو)(?:\s|$)/

/** Does this read like something said to an assistant? */
export const soundsLikeRequest = (text) => {
  const said = tokens(text).map(({ word }) => word).join(' ')
  return START.test(said) || QUESTION.test(said)
}
