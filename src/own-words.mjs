// The person's own commands, what she should remember, and lists, in the words people use for them. Whatever does
// not fit one of these forms exactly is for the mind to understand.
import { normalizeArabic, readCommand } from './arabic.mjs'

const VERB = /^(?:و ?)?(?:افتح|اقفل|شغل|وطي|علي|اكتم|اعمل|ابعت|اكتب|قول|فكر|دور|ابحث|هات|نزل|اطفي|طفي|خلي|حط|رتب|وريني|سمع|ادخل|صغر|كبر|ارسم|ترجم|لخص|اقر|ابدا|نبه|صحي|احسب|نضف|سجل|ضيف|شيل|امسح|افتكر|ارفع|وقف|صور|حول|اعرض|روح|دوس|اضغط|زود|قلل|غير|بدل|اطبع|راقب|تابع|كلم|رد|اقفله|ادي|قسم|نسق|نيم|قفل|سكر|جيب|حدث|كمل|رجع)(?:ي|لي|ني|يني|يلي|ي?(?:ه|ها|هم))?(?= |$)/
const WHEN_SAID = /^(?:لما|اول ما|كل ما|وقت ما|لو) (?:انا )?(?:ا?قول(?:لك|ك)?|اقولك|اقول لك|اقولك كلمه|اقول كلمه)(?: لك)?(?: كلمه)? /
const EVERY = /^(?:كل يوم|يوميا|كل صباح|كل مسا|كل ليله)(?= )/
const START = /^(?:(?:كل ما|اول ما|لما|ساعه ما) (?:(?:ال)?(?:جهاز|كمبيوتر|لاب|لابتوب) (?:يفتح|يشتغل|يقوم)|(?:افتح|اشغل|تفتح|يفتح) (?:ال)?(?:جهاز|كمبيوتر|لاب|لابتوب)|تفتحي|تشتغلي)|عند تشغيل (?:ال)?جهاز) /
const BATTERY = /^(?:(?:فكر|نبه|قول)(?:ني|يني|ي|لي|يلي)? )?(?:لما|اول ما) (?:ال)?(?:بطاريه|شحن) (?:توصل|يوصل|تبقي|يبقي|تنزل|ينزل) (?:ل ?|الي |عند |تحت )?(?<percent>\d{1,2}) ?[%٪]?(?: في (?:ال)?ميه)?(?: |$)/du
// "لما التحميل يخلص اقفلي الجهاز", "اقفلي الجهاز لما الفيلم يخلص", "لما اللعبة تنزل نيمي الجهاز"
const OVER = [
  ['download', '(?:ال)?(?:تحميل(?:ات)?|تنزيل(?:ات)?|داونلود)(?: (?:ده|دي|دول|كله|كلها|بتاع \\S+))?', '(?:ي|ت)?(?:خلص|كمل|نتهي|انتهي)(?:وا|و|ت)?(?: (?:كله|كلها|خالص))?'],
  ['download', '(?:ال)?(?:لعبه|ملف(?:ات)?|برنامج|فيلم|فيديو|مسلسل|حاجه|ويندوز)(?: \\S+)?', '(?:(?:ي|ت)(?:نزل|تحمل)(?:وا|و)?(?: (?:كله|كلها|خالص))?|(?:ي|ت)(?:خلص|كمل)(?:وا|و)? (?:تحميل|تنزيل|نزول)(?:ها|ه)?)'],
  ['sound', '(?:ال)?(?:فيلم|فيديو|مسلسل|حلقه|ماتش|مباراه|اغنيه|اغاني|سوره|قران|بودكاست|كليب|صوت)(?: (?:ده|دي))?', '(?:ي|ت)?(?:خلص|نتهي|انتهي|وقف|سكت)(?:وا|و|ت)?(?: خالص)?'],
  ['meeting', '(?:ال)?(?:ميتنج|اجتماع|مكالمه|محاضره|حصه)(?: (?:ده|دي))?', '(?:ي|ت)?(?:خلص|نتهي|انتهي|قفل)(?:وا|و|ت)?(?: خالص)?'],
].map(([what, thing, ends]) => ({ what, form: `(?:لما|اول ما|بعد ما|ساعه ما|وقت ما) (?:${thing} ${ends}|${ends} ${thing})` }))
  .map(({ what, form }) => ({ what, first: new RegExp(`^${form} `), last: new RegExp(` ${form}$`) }))
const DAYS = [['حد', 'احد'], ['اتنين', 'اثنين'], ['تلات', 'ثلاثاء', 'تلاتاء'], ['اربع', 'اربعاء'], ['خميس'], ['جمعه'], ['سبت']]
const WEEKDAY = new RegExp(`^كل (?:يوم )?(?:ال)?(?<day>${DAYS.flat().toSorted((a, b) => b.length - a.length).join('|')})(?= )`, 'u')

const LIST = '(?:ال)?(?:قايمه|ليسته|قائمه|لسته)'
const ADD = new RegExp(`^(?:ضيف|ضيفي|حط|حطي|زود|زودي|اكتب|اكتبي|سجل|سجلي)(?:لي)? (?<items>.+?) (?:لل|ل|علي|في|جوه|الي) ?${LIST}(?: (?<name>.+))?$`, 'du')
const SHOW = new RegExp(`^(?:(?:ايه|وريني|قولي|قوللي|هات|هاتلي|افتح|افتحلي|عندي ايه) )*(?:(?:اللي )?(?:في|علي) )?${LIST}(?: (?<name>(?!ايه|فيها)[^ ]+(?: [^ ]+)?))?(?: (?:فيها ايه|ايه|دلوقتي))*$`, 'du')
const TAKE = new RegExp(`^(?:شيل|شيلي|امسح|امسحي|احذف)(?:لي)? (?<items>(?!${LIST}).+?) (?:من|من علي) ${LIST}(?: (?<name>.+))?$`, 'du')
const DROP = new RegExp(`^(?:امسح|امسحي|فضي|فضي|الغي|شيل|احذف) (?:كل )?${LIST}(?: (?<name>.+?))?(?: كلها)?$`, 'du')
const REMEMBER = /^(?:افتكر|افتكري|احفظ|احفظي|خليكي فاكره|خلي بالك|متنسيش|ما تنسيش)(?: عندك)?(?: عني)? (?:ان|اني|انه|انها) (?<fact>.+)$/du
const MEMORIES = /^(?:ايه|وريني|قولي)? ?(?:كل )?(?:اللي )?(?:انتي )?(?:فاكراه|فاكره|عارفاه|حافظاه|تعرفيه|عارفه ايه|فاكره ايه) (?:عني|عن حياتي)$/
const FORGET = /^(?:انسي|انسى|امسحي من ذاكرتك) (?:(?:كل )?(?:اللي (?:فاكراه|تعرفيه|عارفاه)(?: عني)?|حاجه(?: عني)?)|(?:ان |اني |موضوع )?(?<about>.+))$/du
const BRIEF = /^(?:(?:ايه|قولي|قوللي|اديني|هات|هاتلي|عايز) )?(?:ملخص|اخبار|موجز|تقرير) (?:ال)?(?:يوم|النهارده|انهارده|الصبح|صباح|يومي)$|^(?:ايه )?(?:اللي )?(?:عندي|ورايا|ورانا) (?:ايه )?(?:النهارده|انهارده)(?: ايه)?$|^(?:ال)?يوم (?:ده )?(?:فيه|عامل) ايه$|^(?:النهارده|انهارده) (?:فيه ايه|عندي ايه)$/
const MINE = /^(?:ايه|وريني|افتح|افتحلي|قولي)? ?(?:كل )?(?:ال)?(?:اوامر|روتينات|روتين)(?:ي| بتاعتي| اللي عملتها| الخاصه بيا)?(?: ايه)?$/
/** "بتعملي إيه دلوقتي؟" is about this moment, "بتعملي إيه؟" about what she can do. */
export const JOBS = /^(?:انتي |انت )?(?:(?:بتعملي?) (?:ايه|اي) (?:دلوقتي|الوقتي)|(?:شغاله|شغال) (?:علي|في) (?:ايه|اي)(?: (?:دلوقتي|الوقتي))?)$/
const UNDO = /^(?:امسح|امسحي|الغي|شيل|وقف|انسي) (?:امر|الامر|روتين|الروتين) (?<say>.+)$/du

const pieces = (text) => text.split(/\s*[،,]\s*|\s+و\s*(?=[^\s])|\s+وكمان\s+/u).map((item) => item.replace(/^(?:كمان|شويه|شوية) /, '').trim()).filter(Boolean)

/**
 * @param {(said: string) => {time: string, from: number, to: number}|null} timeIn finds "الساعة ٩ الصبح" in simplified words
 * @returns {object[]|null} steps
 */
export function ownSteps(text, { timeIn = () => null } = {}) {
  const command = readCommand(text)
  const said = command.text
  if (!said) return null
  const whole = normalizeArabic(text).replace(/[.!?؟, ]+$/, '')
  const rest = (from) => command.original(from, said.length).replace(/^[\s،,:«"]+|[\s«»".]+$/g, '')

  const spoken = WHEN_SAID.exec(said)
  if (spoken) {
    // "لما أقول وضع الشغل | افتحي زوم وكروم": the command begins with the first word that tells her to do something.
    const start = spoken[0].length
    const spaces = [...said.slice(start).matchAll(/ /g)].map(({ index }) => start + index + 1)
    const at = spaces.find((i) => VERB.test(said.slice(i)))
    if (!at || said.slice(start, at).trim().split(' ').length > 6) return null
    const say = command.original(start, at - 1).replace(/^[\s«"]+|[\s«»"،,:]+$/g, '')
    return say ? [{ do: 'routine', say, request: rest(at).replace(/^و\s?(?=\p{L}{3})/u, '') }] : null
  }
  const low = BATTERY.exec(said)
  if (low) {
    const from = low[0].length
    const wanted = said.slice(from).trim()
    const when = { battery: Number(low.groups.percent) }
    if (!wanted || /^(?:فكر|نبه|قول)(?:ني|يني|لي|يلي)?(?: (?:ب ?|اوصل )?(?:ال)?شاحن)?$/.test(wanted)) return [{ do: 'routine', say: '', request: `اكتبي على الشاشة البطارية ${low.groups.percent}%، وصّل الشاحن`, when }]
    return VERB.test(wanted) ? [{ do: 'routine', say: '', request: rest(from), when }] : null
  }
  for (const { what, first, last } of OVER) {
    const [before, behind] = [first.exec(said), last.exec(said)]
    const wanted = before ? rest(before[0].length) : behind ? command.original(0, behind.index) : ''
    if (wanted && VERB.test(before ? said.slice(before[0].length) : said)) return [{ do: 'after', what, name: '', request: wanted }]
  }
  const starts = START.exec(said)
  if (starts && VERB.test(said.slice(starts[0].length))) return [{ do: 'routine', say: '', request: rest(starts[0].length), when: { start: true } }]
  const every = WEEKDAY.exec(said) ?? EVERY.exec(said)
  if (every) {
    const time = timeIn(said)
    if (!time) return null
    const day = every.groups?.day ? [DAYS.findIndex((names) => names.includes(every.groups.day))] : []
    // The time stands before what she has to do, or after it.
    const parts = [[every[0].length, time.from], [time.to, said.length]].filter(([a, b]) => said.slice(a, b).trim())
    if (parts.length !== 1) return null
    const [from, to] = parts[0]
    const request = command.original(from + /^ */.exec(said.slice(from))[0].length, from + said.slice(from, to).trimEnd().length)
    return VERB.test(said.slice(from, to).trim()) ? [{ do: 'routine', say: '', request, when: { time: time.time, days: day } }] : null
  }
  if (UNDO.test(said)) return [{ do: 'routine-remove', say: command.original(...UNDO.exec(said).indices.groups.say) }]
  if (MINE.test(said) || MINE.test(whole)) return [{ do: 'routines' }]

  const fact = REMEMBER.exec(said)
  if (fact) return [{ do: 'remember', text: command.original(...fact.indices.groups.fact) }]
  if (MEMORIES.test(said) || MEMORIES.test(whole)) return [{ do: 'memories' }]
  const gone = FORGET.exec(said)
  if (gone) return [{ do: 'forget', about: gone.groups.about ? command.original(...gone.indices.groups.about) : '' }]

  const name = (found) => (found.groups.name ? command.original(...found.indices.groups.name) : '')
  const add = ADD.exec(said)
  if (add) return [{ do: 'list', op: 'add', name: name(add), items: pieces(command.original(...add.indices.groups.items)) }]
  const take = TAKE.exec(said)
  if (take) return [{ do: 'list', op: 'take', name: name(take), items: pieces(command.original(...take.indices.groups.items)) }]
  const drop = DROP.exec(said)
  if (drop) return [{ do: 'list', op: 'drop', name: name(drop) }]
  const show = SHOW.exec(said)
  if (show) return [{ do: 'list', op: 'show', name: name(show) }]
  if (BRIEF.test(said) || BRIEF.test(whole)) return [{ do: 'brief' }]
  return null
}
