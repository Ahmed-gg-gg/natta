// What people say about a meeting: the answer to "أقفل المايك والكاميرا ولا أسيبهم؟", and whole requests
// such as "افتحي زوم واعملي ميتنج وابعتيه على الواتساب لماما" that need no model to be understood.
import { normalizeArabic } from './arabic.mjs'

const plain = (text) => normalizeArabic(String(text ?? '')).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim()
const MIC = /(?:مايك|ميكروفون|ميكرفون|مايكروفون|المايكات|الصوت|صوتي|mic|microphone)/
const CAMERA = /(?:كاميرا|كاميره|كامره|الكام|صورتي|الفيديو|camera|video)/
const SHUT = /^(?:و|ف)?(?:اقفل|قفل|اغلق|اطفي|اطفيه|طفي|اكتم|كتم|شيل|الغي|بلاش|من غير|mute|close|off)/
const KEEP = /^(?:و|ف)?(?:سيب|سيبي|خلي|خليه|اترك|افتح|شغل|عايز|متقفل|ماتقفل|ما تقفل|متطفي|keep|leave|on$)/
const BOTH = /(?:هم|هما|ها|ه|الاتنين|الاثنين|كله|كلهم|الكل)$/
const YES = /^(?:ا+ه|ايوه|ايوا|اه يا ريت|يا ريت|ياريت|نعم|تمام|ماشي|اوك|اوكي|اكيد|طبعا|يلا|اقفل|اقفلي|يس|yes|ok)$/
const NO = /^(?:لا+|لاء|لا لا|لا شكرا|لا خلاص|لا بلاش|بلاش|مش مهم|عادي|زي ما هما|زي ما هم|زي ما هو|كده كويس|كده تمام|no)$/

/**
 * @returns {{mic: 'off'|'keep', camera: 'off'|'keep'}|null} null when this is no answer
 */
export function readDevices(text) {
  const said = plain(text).replace(/^(?:يا )?(?:نطه|نطا|نطة) ?/, '')
  if (!said) return null
  if (NO.test(said)) return { mic: 'keep', camera: 'keep' }
  if (YES.test(said)) return { mic: 'off', camera: 'off' }
  if (/زي ما ه/.test(said) && !SHUT.test(said)) return { mic: 'keep', camera: 'keep' }
  const wish = {}
  let act = null
  // "اقفلي الكاميرا وسيبي المايك": each verb belongs to what follows it.
  for (const word of said.replace(/ (?=(?:غير|تقفل))/g, ' ').split(' ')) {
    if (KEEP.test(word)) act = 'keep'
    else if (SHUT.test(word)) act = 'off'
    if (!act) continue
    if (MIC.test(word)) wish.mic = act
    else if (CAMERA.test(word)) wish.camera = act
    else if (BOTH.test(word) && (KEEP.test(word) || SHUT.test(word) || /^(?:الاتنين|الاثنين|كله|كلهم|الكل|هما)$/.test(word)) && !/^(?:ده|دي|ه|ها)$/.test(word)) Object.assign(wish, { mic: act, camera: act })
  }
  if (!act) {
    // "الكاميرا بس": the question was what to turn off.
    const only = / بس$|^بس /.test(said)
    if (only && CAMERA.test(said) && !MIC.test(said)) return { mic: 'keep', camera: 'off' }
    if (only && MIC.test(said) && !CAMERA.test(said)) return { mic: 'off', camera: 'keep' }
    return null
  }
  if (wish.mic || wish.camera) return { mic: wish.mic ?? 'keep', camera: wish.camera ?? 'keep' }
  // "متقفليش حاجة", "سيبها كده", "اقفلي كل حاجة".
  if (/^(?:لا )?(?:متقفل|ماتقفل|ما تقفل|متطفي|سيب|خلي)[^ ]*(?: (?:حاجه|كده|كدا|زي ما ه[^ ]*|خلاص|عادي))*$/.test(said)) return { mic: 'keep', camera: 'keep' }
  return /^(?:اه |ايوه )?(?:اقفل|اطفي|طفي)[^ ]* (?:كل حاجه|كله|الكل)$/.test(said) ? { mic: 'off', camera: 'off' } : null
}

const ZOOM = '(?:ال)?(?:زوم|زووم|zoom)'
const MEET = '(?:(?:جوجل|google) (?:ميت|مييت|meet))'
const APP = `(?:${ZOOM}|${MEET})`
const CALL = '(?:ال)?(?:ميتنج|ميتينج|ميتنق|ميتنغ|مييتنج|اجتماع|مقابله|meeting)'
const START = '(?:اعمل|اعملي|اعمللي|اعمليلي|ابدا|ابدئي|ابداي|افتح|افتحي|شغل|شغلي|انشئ|انشئي|سوي)(?:لي)?'
const LINKS = '(?:(?:ال)?(?:لينك|رابط|ميتنج|ميتينج|اجتماع|دعوه)(?: (?:بتاعه|بتاعته|بتاعها|بتاع (?:ال)?(?:ميتنج|ميتينج|اجتماع)))?)'
const CHAT = '(?:(?:علي|ع|في|من) )?(?:ال)?(?:واتساب|واتس اب|واتس|وتساب|whatsapp)'
const SEND = `(?:ابعت|ابعتي|ابعته|ابعتيه|ابعتها|ابعتيها|ابعتهولي|ارسل|ارسلي|ارسله|ارسليه)(?: ${LINKS})?`
const TO = '(?:ل ?|الي )(?<to>(?!(?:حد|كل)(?: |$))[^ ]+(?: [^ ]+){0,2}?)'
const AFTER = `(?:(?:بعد كده|بعدها|بعدين|بعديها|وبعد كده|لما|بعد ما|اول ما)(?: (?:ي|ت|ن)?(?:عمل|عملي|عمله|بدا|بداي|فتح|فتحي|خلص|خلصي|تعمل|تبدا)(?:ي)?(?: ${CALL})?)?(?: خالص)? )?`
const WHOLE = new RegExp([
  '^',
  `(?:(?:افتح|افتحي|شغل|شغلي)(?:لي)? (?<first>${APP}) (?:و ?|${AFTER})${AFTER}${START} ${CALL}(?: جديد)?|${START} ${CALL}(?: جديد)?(?: (?:علي|في|ب) ?(?<second>${APP})))`,
  `(?: (?:و ?)?${AFTER}(?:و ?)?(?:(?:افتح|افتحي) ${CHAT} (?:و ?)?)?${SEND}(?:(?: ${CHAT})? ${TO}(?: ${CHAT})?))?`,
  '$',
].join(''), 'u')

/** The steps for a whole sentence about a meeting. null when any word of it is not understood. */
export function meetingSteps(text) {
  const said = plain(text).replace(/ و /g, ' و')
  const found = WHOLE.exec(said)
  if (!found) return null
  const { first, second, to } = found.groups
  const app = new RegExp(`^${MEET}$`).test(first ?? second) ? 'meet' : 'zoom'
  if (/(?:^| )(?:و ?)?(?:ابعت|ارسل)/.test(said) && !to) return null
  // The words of the person, not the simplified ones: "منى" stays "منى".
  const spoken = to && new RegExp(`(?:^|\\s)(?:ل|إلى|الى)\\s?(${to.split(' ').map((word) => [...word].map((c) => ({ ا: '[اأإآ]', ي: '[يى]', ه: '[هة]' })[c] ?? c).join('[\\u064b-\\u0652]*')).join('\\s+')})(?=$|[\\s،,.])`, 'u').exec(String(text))?.[1]
  return [{ do: 'meeting', app }, ...(to ? [{ do: 'message', app: 'whatsapp', to: spoken ?? to, text: '{link}' }] : [])]
}
