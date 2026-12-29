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

const APPS = { واتساب: 'whatsapp', واتس: 'whatsapp', وتساب: 'whatsapp', whatsapp: 'whatsapp', تليجرام: 'telegram', تلجرام: 'telegram', telegram: 'telegram', ماسنجر: 'messenger', messenger: 'messenger' }
const PROGRAM = '(?:علي|ع|في|من) ?(?:ال)?(?<app>واتساب|واتس(?: اب)?|وتساب|whatsapp|تليجرام|تلجرام|telegram|ماسنجر|messenger)(?= |$)'
const SAYS = '(?:و ?)?(?:قول(?:يلهم|يلها|يله|لهم|لها|له|هم|ها|ه|ي)?|رساله|كلمه|مكتوب فيها)'
const TELL = [
  // The name ends where the program is named, or where "إني" begins.
  new RegExp(`^(?:ابعت|ارسل)(?:ي|لي)? (?:رساله )?(?:ل ?|الي )(?<to>[^ ]+(?: (?!علي |ع |في |من )[^ ]+){0,2}) ${PROGRAM} (?:${SAYS} )?(?:(?:ان|اني|انه|انها|انك) )?(?<text>(?! )(?!(?:ال)?(?:لينك|رابط|صوره|ملف|فيديو|عرض|قايمه|اخر)(?: |$)).+)$`, 'du'),
  new RegExp('^(?:ابعت|ارسل)(?:ي|لي)? (?:رساله )?(?:ل ?|الي )(?<to>[^ ]+) (?:(?:و ?)?قول(?:ه|ها|له|لها|يله|يلها) )?(?:ان|اني|انه|انها) (?<text>.+)$', 'du'),
]
const CALL_NOW = new RegExp(`^(?:اتصل|كلم|رن)(?:ي|لي)? (?:(?:علي|ب|ل) ?)?(?<to>[^ ]+(?: (?!علي |ع |في |من |فيديو|صوت)[^ ]+){0,2}?)(?: (?<video>فيديو|صوت|مكالمه فيديو))?(?: ${PROGRAM})?(?: (?<late>فيديو))?$`, 'du')
const READ_CHAT = [
  new RegExp(`^(?:مين|ايه|فيه|وريني|شوف|شوفي)(?: (?:اللي )?)?(?:بعت(?:لي)?|كلمني|رسايل|رسايل جديده|جديد)(?: (?:جديده|جديد))?(?: ${PROGRAM})?$`, 'u'),
  new RegExp(`^(?:اقر|اقرا|اقري|وريني|شوف|شوفي|ايه)(?:لي)? (?:اخر )?(?:رساله|رسايل|كلام) (?:من |مع |بتاعه |بتاع )?(?<from>[^ ]+(?: (?!علي |ع |في )[^ ]+)?)(?: ${PROGRAM})?$`, 'du'),
  new RegExp(`^(?<from>[^ ]+) (?:بعت|بعتت|بعتلي|بعتتلي|كتب|كتبت|قال|قالت)(?:لي)? ايه(?: ${PROGRAM})?$`, 'du'),
]
// "ابعتي لكل الناس", "كلمي كلود": not a person in a chat program.
const NOBODY = /^(?:كل|حد|الناس|كلود|claude|شات|جيميني|نفسي|ه|ها|هم|انا|لي|ايميل|فاكس)(?: |$)/

/** A message, a call or a look at a chat, when the whole sentence says it. null for everything else. */
export function chatSteps(text, readCommand) {
  const command = readCommand(text)
  const said = command.text
  if (!said || /و ?(?:افتح|شغل|اقفل|اعمل|بعدين|بعد كده)/.test(said)) return null
  const app = (found) => APPS[found.groups.app?.replace(/ .*/, '')] ?? 'whatsapp'
  const own = (found, name) => command.original(...found.indices.groups[name]).trim()
  for (const [i, pattern] of TELL.entries()) {
    const found = pattern.exec(said)
    if (!found || NOBODY.test(found.groups.to)) continue
    // Two people, or a text that goes on with another job, are for the mind.
    if (/(?:^| )و(?=\S)/.test(found.groups.to) || (i === 1 && found.groups.to.length < 3)) return null
    return [{ do: 'message', app: app(found), to: own(found, 'to'), text: own(found, 'text') }]
  }
  const call = CALL_NOW.exec(said)
  if (call && !NOBODY.test(call.groups.to) && call.groups.to.length > 2) return [{ do: 'call', app: app(call), to: own(call, 'to'), video: /فيديو/.test(call.groups.video ?? call.groups.late ?? '') }]
  if (READ_CHAT[0].test(said)) return [{ do: 'chat-read', app: app(READ_CHAT[0].exec(said)), from: '' }]
  for (const pattern of READ_CHAT.slice(1)) {
    const found = pattern.exec(said)
    if (found && !NOBODY.test(found.groups.from) && !/^(?:ال)?(?:خطا|شاشه|نظام|ويندوز|صفحه|دي|ده|جديده|جديد)$/.test(found.groups.from)) return [{ do: 'chat-read', app: app(found), from: own(found, 'from') }]
  }
  return null
}
