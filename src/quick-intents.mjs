// Everyday requests that need no model at all: a song, the weather, the dollar, a reminder, a thank
// you. The whole sentence has to fit one of these forms. Anything else is for the mind to decide.
import { arabicNumber, hasArabic, normalizeArabic, readCommand } from './arabic.mjs'
import { browserAddress, parseAppCommand } from './fast.mjs'
import { liveSteps } from './live-words.mjs'
import { chatSteps, meetingSteps } from './meeting-words.mjs'
import { JOBS, ownSteps } from './own-words.mjs'
import { arabicDuration, parseSystemCommand } from './system-commands.mjs'

const DAY = '(?<day>النهارده|انهارده|اليوم|دلوقتي|الليله|بكره|بكرا|بكرة|بعد بكره|بعد بكرا)'
const days = { بكره: 1, بكرا: 1, 'بعد بكره': 2, 'بعد بكرا': 2 }
const NOW = '(?: (?:دلوقتي|النهارده|انهارده|اليوم|الان|حاليا))?'

// ---- a song, a sura, a film ------------------------------------------------------------------
const PLAY = '(?:شغل|شغللي|شغلي|سمعني|سمعيني|سمعنا|سمعينا)'
const MEDIA = '(?:(?:ال)?(?:اغنيه|اغاني|سوره|سور|قران|موسيقي|مزيكا|ميوزك|مهرجان|مهرجانات|كليب|فيديو|فيلم|مسلسل|حلقه|بودكاست|نشيد|اناشيد|اذان|رقيه|دعاء|ادعيه|خطبه|تريلر|اعلان|ماتش|مباراه|ملخص|كرتون|درس|شرح|قناه|راديو|اذاعه)|ايه الكرسي|القران الكريم)'
const PLAYS = new RegExp(`^${PLAY}(?:لي)? (?<query>${MEDIA} .+?)(?: (?:علي|من|في) (?:ال)?(?:يوتيوب|youtube|نت))?$`, 'du')
const PLAYS_KIND = new RegExp(`^${PLAY}(?:لي)? (?<query>(?:ال)?(?:قران|قران كريم|اغاني|مزيكا|موسيقي هاديه|رقيه شرعيه|الرقيه الشرعيه|القران الكريم|ايه الكرسي|مهرجانات|اناشيد))$`, 'du')
const PLAYS_THERE = new RegExp(`^(?:${PLAY}|افتح|افتحلي|هات|هاتلي)(?:لي)? (?<query>.{2,100}?) (?:علي|من|في) (?:ال)?(?:يوتيوب|youtube)$`, 'du')
// "شغلي الفيديو" means the one that is open. Two requests in one sentence are for the mind.
const SECOND = / و ?(?:افتح|اكتب|دوس|اضغط|شغل|ابعت|احفظ|نزل|هات|اقفل|وطي|علي|قول|فكر|دور|ابحث)/

// ---- weather ------------------------------------------------------------------------------------
const WEATHER = new RegExp(`^(?:(?:ايه|عامل ايه|كام) )?(?:اخبار |حاله )?(?:الجو|الطقس|درجه الحراره|درجات الحراره|الحراره)(?: (?:عامل|عامله|هيبقي|هتبقي|هيكون|هتكون|اخباره|اخبارها|شكله|كام|ايه|حر|برد|حلو))*(?: ${DAY})?(?: (?:في|ف|ب) (?<place>.{2,30}?))?(?: (?:عامل|عامله|هيبقي|هيكون|كام|ايه))*(?: ${DAY.replace('day', 'later')})?$`, 'du')
const RAIN = new RegExp(`^(?:هي |هو )?(?:الدنيا |الجو )?(?:هتمطر|بتمطر|هيبقي فيه مطر|فيه مطر|هتبقي حر|هتبقي برد|هيبقي حر|هيبقي برد)(?: ${DAY})?(?: (?:في|ف|ب) (?<place>.{2,30}))?$`, 'du')

// ---- money --------------------------------------------------------------------------------------
const COINS = [
  ['USD', '(?:ال)?دولار(?:ات)?(?: (?:ال)?امريكي)?'], ['EUR', '(?:ال)?يورو(?:هات)?'], ['SAR', '(?:ال)?ريال(?:ات)?(?: (?:ال)?سعودي)?'], ['KWD', '(?:ال)?دينار(?: (?:ال)?كويتي)?'],
  ['AED', '(?:ال)?درهم(?: (?:ال)?(?:اماراتي|امارات))?'], ['GBP', '(?:ال)?(?:جنيه )?(?:ال)?استرليني'], ['QAR', '(?:ال)?ريال (?:ال)?قطري'], ['OMR', '(?:ال)?ريال (?:ال)?عماني'],
  ['TRY', '(?:ال)?ليره(?: (?:ال)?تركي(?:ه)?)?'], ['EGP', '(?:ال)?جنيه(?:ات)?(?: (?:ال)?مصري)?'],
]
const coin = (said) => COINS.toReversed().find(([, pattern]) => new RegExp(`^${pattern}$`).test(said))?.[0] ?? COINS.find(([, pattern]) => new RegExp(`^${pattern}$`).test(said))?.[0]
const ANY_COIN = `(?:${COINS.map(([, pattern]) => pattern).join('|')})`
const RATE = new RegExp(`^(?:كام )?(?:سعر |اسعار )?(?<from>${ANY_COIN})(?: (?:بكام|كام|عامل|عامله|وصل|وصل ل|بقي|ل ?كام|ايه|مقابل ${ANY_COIN}))*${NOW}(?: (?:بكام|كام))?$`, 'u')
const CHANGE = new RegExp(`^(?:حول(?:لي|يلي)? |احسب(?:لي|يلي)? |كام )?(?<amount>[\\d.,]+|[\\p{L} ]{2,24}?) (?<from>${ANY_COIN})(?: (?:ب|يعني|يعملوا|يعمل|يساوي|يساوو|تساوي|يبقوا|يبقي|تبقي|ل|الي|بكام|كام|بقي|لل|بال))*(?: ?(?:بال|لل|ب|ل)?(?<to>${ANY_COIN}))?(?: (?:بكام|كام))?${NOW}$`, 'u')

// ---- reminders ----------------------------------------------------------------------------------
const REMIND = '(?:فكرني|فكريني|فكر|نبهني|نبهيني|صحيني|صحني|رن|رني)'
const ALARM = '(?:(?:اعمل|اعملي|اعمللي|اعمليلي|حط|حطي|حطلي|اضبط|اضبطي|ظبط|ظبطي|شغل|شغلي)(?:لي)? )?(?:ال)?(?:منبه|تايمر|تيمر|مؤقت|موقت|الارم|alarm|timer|تذكير|تنبيه)'
const LEAD = new RegExp(`^(?<lead>${REMIND}|${ALARM})(?=$| )`, 'du')
const LENGTH = '(?<length>(?:نص|نصف|ربع|تلت|ثلث) ساعه|ساعه ونص|ساعه ونصف|ساعه وربع|ساعه الا ربع|ساعتين ونص|ساعتين|ساعه|دقيقتين|دقيقه|(?:\\d{1,4}|\\p{L}+(?: ?و ?\\p{L}+)?) ?(?:ثانيه|ثواني|دقيقه|دقايق|ساعه|ساعات))'
const IN = new RegExp(`(?<= )(?:بعد|كمان|لمده|مده) ${LENGTH}(?= |$)`, 'du')
const LASTS = new RegExp(`(?<= )(?:ل ?|علي )?(?!الساعه)${LENGTH}(?= |$)`, 'du')
const TIME = '(?<time>الصبح|صباحا|ص|الفجر|الضهر|الظهر|العصر|المغرب|العشا|العشاء|بالليل|الليل|مساء|م)'
const HOUR = '(?<hour>\\d{1,2}(?::\\d{2})?|واحده|اتنين|تلاته|اربعه|خمسه|سته|سبعه|تمانيه|تسعه|عشره|حداشر|اتناشر)(?: ?و ?(?<part>نص|نصف|ربع|تلت|ثلث|خمسه|عشره))?(?: ?الا ?(?<less>ربع|تلت|ثلث|خمسه|عشره))?'
// "خمسة كيلو لحمة" is not five o'clock. It takes the word "الساعة" or a part of the day.
const AT = [new RegExp(`(?<= )(?:(?:علي|في) )?(?:ال)?ساعه ${HOUR}(?: ${TIME})?(?= |$)`, 'du'), new RegExp(`(?<= )(?:(?:علي|في) )?${HOUR} ${TIME}(?= |$)`, 'du')]
const ON = new RegExp(`(?<= )${DAY}(?= |$)`, 'du')
const PARTS = { نص: 30, نصف: 30, ربع: 15, تلت: 20, ثلث: 20, خمسه: 5, عشره: 10 }

function clock({ hour: written, part, less, time = '' }, day, now) {
  const [hours, minutes = 0] = written.includes(':') ? written.split(':').map(Number) : [/^\d/.test(written) ? Number(written) : arabicNumber(written)]
  if (!(hours >= 0 && hours <= 24) || minutes > 59) return null
  let hour = hours
  // "الساعة ١٢ بالليل" is midnight, "الساعة ٢ بالليل" two hours later. "٨ بالليل" is the evening.
  if (/الليل|لليل/.test(time)) hour = hours === 12 ? 24 : hours <= 4 ? hours + 24 : hours + 12
  else if (/^(?:الصبح|صباحا|ص|الفجر)$/.test(time)) hour = hours === 12 ? 0 : hours
  else if (time) hour = hours === 12 ? 12 : hours + 12
  // Tomorrow at five is the afternoon, tomorrow at nine the morning.
  else if (day && hours >= 1 && hours <= 6) hour = hours + 12
  const at = new Date(now)
  // After midnight people still call it "tonight".
  if (hour > 24 && !day && at.getHours() < 5) hour -= 24
  at.setDate(at.getDate() + day)
  at.setHours(hour, minutes + (PARTS[part] ?? 0) - (PARTS[less] ?? 0), 0, 0)
  // Without a part of the day it is the next time the clock shows this hour.
  if (!day) while (at - now < 30_000) at.setTime(at.getTime() + (time || hours > 12 ? 24 : 12) * 3_600_000)
  return at
}
const aim = (words) => words.replace(/^(?:(?:ان|إن|أن)(?:ي|ه|ها)?|عشان|علشان) /, '').trim()

function reminder(command, now) {
  const said = command.text
  const lead = LEAD.exec(said)
  if (!lead) return null
  const rest = said.slice(lead[0].length)
  const alarm = new RegExp(`^${ALARM}$`, 'u').test(lead[0])
  const after = IN.exec(rest) ?? (alarm ? LASTS.exec(rest) : null)
  const at = after ? null : AT.map((pattern) => pattern.exec(rest)).find(Boolean)
  if (!after && !at) return null
  const on = after ? null : ON.exec(rest)
  const spans = [after ?? at, on].filter(Boolean).map((match) => match.indices[0]).sort((a, b) => a[0] - b[0])
  const words = []
  let from = 0
  for (const [start, end] of [...spans, [rest.length, rest.length]]) {
    if (rest.slice(from, start).trim()) words.push(command.original(lead[0].length + from + /^ */.exec(rest.slice(from))[0].length, lead[0].length + from + rest.slice(from, start).trimEnd().length))
    from = Math.max(from, end)
  }
  const text = aim(words.join(' ')).slice(0, 200)
  if (after) {
    const { length } = after.groups
    const ms = ({ 'ساعه الا ربع': 45, 'ساعتين ونص': 150 }[length] ?? 0) * 60_000 || arabicDuration(length)
    // A timer is watched while it runs, an alarm only rings.
    return ms >= 1000 ? [{ do: 'remind', minutes: ms / 60_000, text, ...(/تايمر|تيمر|موقت|عداد/.test(lead[0]) && { timer: true }) }] : null
  }
  const time = clock(at.groups, days[on?.groups.day] ?? 0, now)
  return time ? [{ do: 'remind', at: local(time), text }] : null
}
const two = (n) => String(n).padStart(2, '0')
/** "الساعة ٩ الصبح" anywhere in simplified words, as "09:00", and where it stands. */
function timeIn(said, now) {
  const found = AT.map((pattern) => pattern.exec(said)).find(Boolean)
  if (!found) return null
  // Without a part of the day a time for every day is meant as people live: nine is the morning, five the afternoon.
  const at = clock(found.groups, 1, now)
  return at ? { time: `${two(at.getHours())}:${two(at.getMinutes())}`, from: found.index, to: found.index + found[0].length } : null
}
const local = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`

// ---- a word between people ---------------------------------------------------------------------
const TALK = [
  [/^(?:شكرا|شكرا (?:جدا|اوي|يا نطه|ليكي|لك)|تسلمي|تسلم(?: ايدك)?|متشكر|متشكره|ميرسي|حبيبتي|برافو(?: عليكي)?|جدعه|شاطره|عاش)$/, 'العفو! أنا موجودة.'],
  [/^(?:ازيك|ازيك يا نطه|عامله ايه|عامل ايه|اخبارك(?: ايه)?|ايه الاخبار)$/, 'تمام الحمد لله. أؤمرني.'],
  [/^(?:صباح الخير|صباح النور|صباح الفل)$/, 'صباح النور!'],
  [/^(?:مساء الخير|مساء النور)$/, 'مساء النور!'],
  [/^(?:السلام عليكم|السلام عليكم ورحمه الله(?: وبركاته)?|سلام عليكم)$/, 'وعليكم السلام ورحمة الله.'],
  [/^(?:هاي|هالو|اهلا|اهلا بيكي|هلا)$/, 'أهلًا بيك!'],
  [/^(?:تصبحي? علي خير|باي|سلام|مع السلامه)$/, 'مع السلامة!'],
  [/^(?:انت|انتي) مين$|^(?:مين انت|مين انتي|اسمك ايه|عرفيني بنفسك)$/, 'أنا نطّة. قول لي عايز إيه وأنا أعمله على الجهاز.'],
]

// ---- something out of the last list --------------------------------------------------------------
const PLACE = { الاول: 1, الاولي: 1, اول: 1, اولهم: 1, الاولاني: 1, الاولانيه: 1, التاني: 2, التانيه: 2, الثاني: 2, الثانيه: 2, التالت: 3, التالته: 3, الثالث: 3, الثالثه: 3, الرابع: 4, الرابعه: 4 }
const PICK = new RegExp(`^(?:افتح|افتحلي|هات|هاتلي|وريني)(?:لي)? (?:(?:ال)?(?:اختيار|حاجه|صفحه|لينك|موقع|واحد|واحده) )?(?<which>${Object.keys(PLACE).join('|')})$`)
const PICK_BEST = /^(?:افتح|افتحلي|هات|هاتلي|وريني)(?:لي)? (?:ها|ه|(?:ال)?صفحته|(?:ال)?صفحتها|(?:ال)?لينك(?: بتاعه| بتاعها)?|الاحسن|احسن واحد|احسن واحده|اللي اخترتيها|اللي اخترتيه|اللي قلتي عليها|اللي قلتي عليه)$|^(?:افتحها|افتحه|وريهالي|وريهولي)$/

const GOLD = /^(?:كام )?(?:سعر |اسعار )?(?:جرام )?(?:ال)?(?:دهب|ذهب)(?: عيار (?<karat>\d\d))?(?: (?:بكام|كام|عامل كام|وصل كام|وصل ل ?كام|النهارده|انهارده|دلوقتي|اليوم|في مصر))*$|^(?:سعر )?(?:(?:جرام )?عيار )(?<other>\d\d)(?: (?:بكام|كام|عامل كام|النهارده|دلوقتي|اليوم))*$/
const PRAYER = { الفجر: 'fajr', الضهر: 'dhuhr', الظهر: 'dhuhr', العصر: 'asr', المغرب: 'maghrib', العشا: 'isha', العشاء: 'isha' }
const PRAY = new RegExp(`^(?:(?:ميعاد |معاد |صلاه |اذان |هو |امتي )*)(?<name>${Object.keys(PRAYER).join('|')})(?: (?:امتي|الساعه كام|بياذن امتي|هياذن امتي|بتاذن امتي|كام|النهارده|فاضل عليه كام))+$|^(?:امتي |ميعاد |معاد )(?:(?:صلاه |اذان )?)(?<later>${Object.keys(PRAYER).join('|')})$|^(?:مواعيد|مواقيت) (?:ال)?(?:صلاه|اذان)(?: (?:النهارده|ايه|اليوم))*$|^(?:ايه )?(?:ال)?صلاه (?:الجايه|اللي جايه)(?: (?:امتي|ايه|الساعه كام))*$`)

// ---- things she says and does by herself --------------------------------------------------------
const CAN = /^(?:(?:انت|انتي) )?(?:(?:ب)?تعرفي? تعملي? (?:ايه|اي)(?: (?:كمان|تاني|بالظبط))?|(?:ب)?تقدري? تعملي? (?:ايه|اي)(?: (?:كمان|تاني))?|ايه (?:هي )?(?:(?:ال)?(?:حاجات|مميزات|ميزات|امكانيات|قدرات) )?(?:اللي )?(?:ب|انت |انتي )?(?:تعرفي?|تقدري?) (?:تعمليها|تعمليه|تعملها|تعمله|تعملي?)|(?:ايه )?(?:مميزاتك|امكانياتك|قدراتك|ميزاتك)(?: ايه)?|(?:ايه )?(?:ال)?(?:مميزات|ميزات) (?:اللي )?(?:عندك|بتعمليها|بتعملها|فيكي|فيك)(?: ايه)?|بتعملي? ايه|ساعديني|(?:ال)?مساعده|وريني (?:ال)?(?:مميزات|ميزات|اوامر))$/
const QUICK = [
  [/^(?:امسح|شيل|نضف|الغي)(?:لي)? (?:ال)?(?:رسم|رسمه|رسومات|رسمات|اسهم|شاشه|علامات|كتابه من علي الشاشه)(?: (?:دي|ده|من علي الشاشه))?$/, { do: 'board-clear' }],
  [/^(?:وقف|اقفل|اطفي|سكت|بلاش|خلاص|كفايه)(?:لي)? (?:ال)?(?:راديو|اذاعه|محطه)$/, { do: 'radio-stop' }],
  [/^(?:وقف|بطل|خلاص|الغي|كفايه|انهي|بلاش) (?:ال)?(?:مراقبه|متابعه)(?: .{2,20})?$|^(?:وقف|بطل) (?:تراقب|تتابع|مراقبه|متابعه)(?: .{2,20})?$/, { do: 'watch-stop' }],
  [/^(?:وصلت|وصلتي|عملت|عملتي) (?:ل ?فين|ل ?ايه|ايه) (?:مع|في) (?:كلود|شات جي بي تي|تشات جي بي تي|جيميناي|جيميني|المشروع)$|^(?:كلود|شات جي بي تي|المشروع) (?:وصل ل ?فين|عمل ايه|خلص ولا لسه)$|^ايه اخبار (?:كلود|شات جي بي تي|المشروع)$/, { do: 'watch-status' }],
  [/^(?:رجع|الغي|تراجع عن)(?:لي)? (?:كل )?(?:اللي عملتيه|اللي عملته|اللي عملتيه في الملفات|الملفات زي ما كانت|الملفات)$/, { do: 'files-undo' }],
  [/^(?:ايه )?(?:ال)?العاب (?:(?:اللي )?(?:ببلاش|مجانيه|المجانيه|مجانا|بقت ببلاش))(?: (?:دلوقتي|النهارده|ايه|علي (?:ال)?(?:كمبيوتر|بي سي|ستيم)))*$|^(?:ايه|فيه|وريني|هات|هاتلي) (?:ايه )?(?:ال)?العاب (?:ال)?(?:ببلاش|مجانيه|مجانا)(?: دلوقتي| النهارده)?$/, { do: 'games' }],
  [/^(?:ايه|امتي|هي) (?:ال)?(?:اجازه|اجازات) (?:الجايه|اللي جايه|الرسميه)(?: (?:امتي|ايه))?$|^(?:ال)?(?:اجازه|اجازات) (?:الرسميه )?(?:الجايه|اللي جايه)(?: (?:امتي|ايه))?$/, { do: 'holidays' }],
]
const ON_SCREEN = '(?:علي|ع) (?:ال)?شاشه'
const DRAWS = new RegExp(`^ارسمي?(?:لي)? (?!(?:لي )?(?:صوره|لوجو|شعار))(?<what>.+?)(?: ${ON_SCREEN}(?: قدامي)?)?$`, 'du')
const BOARD = new RegExp(`^اكتبي?(?:لي)? ${ON_SCREEN} (?<text>.+)$`, 'du')
const RADIO = /^(?:شغل|شغللي|افتح|افتحلي|سمعني|هات|هاتلي)(?:لي)? (?<name>(?:ال)?(?:راديو|اذاعه|محطه)(?: .+)?|نجوم اف ام|ميكس اف ام|اون سبورت اف ام)$/du
const STATIONS = { 'اذاعه القران الكريم': 'Quran Cairo', 'نجوم اف ام': 'Nogoum FM', 'نجوم fm': 'Nogoum FM', 'ميكس اف ام': 'Mix FM', 'راديو 9090': 'Radio 9090', 'اون سبورت': 'On Sport FM' }

// ---- what was open last in a browser ------------------------------------------------------------
const BROWSER = '(?:(?:ال)?(?:مايكروسوفت )?(?:ايدج|ادج)|(?:جوجل |ال)?كروم|(?:ال)?فاير ?فوكس|بريف|(?:ال)?(?:متصفح|براوزر))'
const LAST = '(?:اخر|احدث) (?:(?<what>ملف|بي دي اف|pdf|فيديو|صفحه|موقع|حاجه|تاب|لينك)|(?:ال)?(?:صفحات|حاجات))'
const WAS = '(?: (?:اللي|كان|كانت|كنت|انا|اتفتح|اتفتحت|اتفتحلي|مفتوح|مفتوحه|فتحته|فتحتها|فاتحه|فاتحها|شفته|شفتها|قفلته|قفلتها|اتقفل|اتقفلت|زرته|زرتها|دخلته|دخلتها|دخلت|عليه|عليها|فيه|فيها|عندي|موجود|موجوده))*'
const PAST = '(?: (?:في|من) (?:ال)?(?:هيستوري|هستوري|هيستورى|هيستري|سجل(?: (?:ال)?تصفح)?|تاريخ (?:ال)?تصفح|history))'
const REOPEN = [
  new RegExp(`^(?:افتح|شغل)(?:لي)? (?<on>${BROWSER})(?: (?:علي|و ?(?:هات|افتح)))? ${LAST}${WAS}${PAST}?${WAS}$`, 'u'),
  new RegExp(`^(?:افتح|رجع|هات)(?:لي)? ${LAST}${WAS}${PAST}${WAS}(?: (?:علي|في|من|بتاع) (?<on>${BROWSER}))?$`, 'u'),
  new RegExp(`^(?:افتح|رجع|هات)(?:لي)? ${LAST}${WAS} (?:علي|في|من) (?<on>${BROWSER})${WAS}${PAST}?${WAS}$`, 'u'),
]
const WHICH = [[/ايدج|ادج/, 'edge'], [/كروم/, 'chrome'], [/فوكس/, 'firefox'], [/بريف/, 'brave']]
function reopen(said) {
  const found = REOPEN.map((pattern) => pattern.exec(said)).find(Boolean)
  if (!found) return null
  const { on = '', what = '' } = found.groups
  return [{ do: 'history', browser: WHICH.find(([pattern]) => pattern.test(on))?.[1] ?? '', what: /ملف|بي دي اف|pdf/.test(what) ? 'file' : what === 'فيديو' ? 'video' : 'page', query: '' }]
}

const ALARMS = '(?:ال)?(?:منبه|منبهات|تايمر|تيمر|مؤقت|تذكير|تذكيرات|تنبيه|تنبيهات)'
const LIST_ALARMS = new RegExp(`^(?:(?:ايه|وريني|قولي|قوليلي|اعرض|هات|هاتلي|عندي|فيه) )*(?:ايه )?(?:ال)?${ALARMS}(?: (?:ايه|اللي عندي|بتاعتي|عندي|الجايه|كلها))*$`, 'u')
const DROP_ALARMS = new RegExp(`^(?:الغي|الغيلي|امسح|شيل|وقف|اقفل|بلاش) (?:كل )?${ALARMS}(?: (?:كلها|بتاعتي|بتاعي|ده|دي))?$`, 'u')

/**
 * @param {string} text
 * @param {{now?: number, items?: {url?: string}[], closed?: boolean}} options `items` is what the last
 * answer listed, best first. `closed` leaves out everything with words of the person's own in it, because
 * a small recognizer often gets those wrong.
 * @returns {object[]|null} steps, in the shape the mind returns them
 */
export function quickIntent(text, { closed = false, ...options } = {}) {
  const steps = everyday(text, options)
  const own = ({ do: kind, text: words, place }) => ['play', 'board', 'draw', 'radio'].includes(kind) || (kind === 'remind' && words) || (kind === 'weather' && place)
  return closed && steps?.some(own) ? null : steps
}
function everyday(text, { now = Date.now(), items = [] }) {
  if (typeof text !== 'string' || text.length > 220 || !hasArabic(text)) return null
  const command = readCommand(text)
  const said = command.text
  if (!said) return null
  const whole = normalizeArabic(text).replace(/[.!?, ]+$/, '')
  for (const [pattern, answer] of TALK) if (pattern.test(whole) || pattern.test(said)) return [{ do: 'say', text: answer }]

  if (items.length) {
    const which = PICK.exec(said)?.groups.which
    const item = which ? items[PLACE[which] - 1] : PICK_BEST.test(said) ? items[0] : null
    if (item?.url) return [{ do: 'open', url: item.url }]
    if (item?.path) return [{ do: 'open-file', path: item.path, name: item.name ?? '' }]
  }
  if (JOBS.test(said) || JOBS.test(whole)) return [{ do: 'jobs' }]
  if (CAN.test(whole) || CAN.test(said)) return [{ do: 'abilities' }]
  const meeting = meetingSteps(text) ?? chatSteps(text, readCommand) ?? liveSteps(text) ?? ownSteps(text, { timeIn: (words) => timeIn(words, now) }) ?? reopen(said)
  if (meeting) return meeting
  for (const [pattern, step] of QUICK) if (pattern.test(said)) return [{ ...step }]
  if (!SECOND.test(said)) {
    const board = BOARD.exec(said)
    if (board) return [{ do: 'board', text: command.original(...board.indices.groups.text) }]
    const drawn = DRAWS.exec(said)
    if (drawn) return [{ do: 'draw', what: command.original(...drawn.indices.groups.what) }]
    const radio = RADIO.exec(said)
    if (radio) {
      const words = radio.groups.name.replace(/^(?:ال)?(?:راديو|اذاعه|محطه) /, '')
      if (/^(?:ال)?(?:راديو|اذاعه|محطه)$/.test(radio.groups.name)) return [{ do: 'radio', name: 'نجوم إف إم', english: 'Nogoum FM' }]
      const known = Object.entries(STATIONS).find(([name]) => radio.groups.name.includes(name) || name.includes(words))
      return [{ do: 'radio', name: known && /قران/.test(known[0]) ? 'إذاعة القرآن الكريم' : command.original(...radio.indices.groups.name).replace(/^(?:ال)?(?:راديو|إذاعة|اذاعة|محطة) (?=\S)/, ''), english: known?.[1] ?? '' }]
    }
  }
  if (said.includes(' ') && LIST_ALARMS.test(said)) return [{ do: 'reminders' }]
  if (DROP_ALARMS.test(said)) return [{ do: 'reminders-cancel' }]
  if (!SECOND.test(said)) {
    const play = PLAYS.exec(said) ?? PLAYS_KIND.exec(said) ?? PLAYS_THERE.exec(said)
    if (play) return [{ do: 'play', query: command.original(...play.indices.groups.query) }]
  }
  const weather = WEATHER.exec(said) ?? RAIN.exec(said)
  // "الجو في الغردقة والدولار بكام" are two questions.
  if (weather && !/ و\S+ (?:بكام|كام|عامل|امتي|ايه)|دولار|يورو|دهب/.test(weather.groups.place ?? '')) {
    const { day, later, place } = weather.groups
    const range = weather.indices.groups.place
    return [{ do: 'weather', place: place ? command.original(...range) : '', day: days[day ?? later] ?? 0 }]
  }
  const gold = GOLD.exec(said)
  if (gold) return [{ do: 'gold', karat: [24, 21, 18].includes(Number(gold.groups.karat ?? gold.groups.other)) ? Number(gold.groups.karat ?? gold.groups.other) : 21 }]
  const pray = PRAY.exec(said)
  if (pray) return [{ do: 'prayer', name: PRAYER[pray.groups.name ?? pray.groups.later] ?? '', place: '' }]
  const rate = RATE.exec(said)
  if (rate) {
    const from = coin(rate.groups.from)
    if (from && from !== 'EGP') return [{ do: 'money', from, to: '', amount: 1 }]
  }
  const change = CHANGE.exec(said)
  if (change) {
    const { amount: many, from: one, to: other } = change.groups
    const amount = /\d/.test(many) ? Number(many.replace(/,/g, '')) : wordNumber(many)
    const from = coin(one)
    const to = other ? coin(other) : ''
    if (amount > 0 && from && from !== to && (to || from !== 'EGP')) return [{ do: 'money', from, to, amount }]
  }
  return reminder(command, now)
}

/** "الف", "خمس تلاف", "ميه وخمسين", "الفين" */
export function wordNumber(text) {
  const s = normalizeArabic(text).trim()
  const small = arabicNumber(s)
  if (small !== undefined) return small
  const HUNDREDS = { ميه: 100, مايه: 100, مئه: 100, ميتين: 200, متين: 200, تلتميه: 300, ربعميه: 400, خمسميه: 500, ستميه: 600, سبعميه: 700, تمنميه: 800, تسعميه: 900 }
  // "تلاتة وعشرين ألف"
  const thousands = /^(.+?) (?:الف|تلاف|الاف)(?: و ?(.+))?$/.exec(s)
  const many = thousands && arabicNumber(thousands[1])
  if (many !== undefined && many !== null) return many * 1000 + (thousands[2] ? wordNumber(thousands[2]) ?? NaN : 0) || undefined
  let total = 0
  for (const part of s.split(/ و ?/)) {
    if (part === 'الف') total += 1000
    else if (part === 'الفين') total += 2000
    else if (Object.hasOwn(HUNDREDS, part)) total += HUNDREDS[part]
    else if (/^مليون$/.test(part)) total += 1_000_000
    else total += arabicNumber(part) ?? NaN
  }
  return total > 0 ? total : undefined
}

const TOGETHER = /[،, ]+(?:مع بعض|في نفس الوقت|كلهم(?: مع بعض)?|مره واحده|مرة واحدة|سوا)[.!؟ ]*$/u
/**
 * "افتحي زوم وكروم وإيدج على آخر صفحة": every part opens something, so they can all open at once.
 * null when there is only one, or when a part asks for more than that.
 */
export function openings(text, split) {
  const parts = split(String(text ?? '').replace(TOGETHER, ''))
  // "افتحي إيدج على آخر ملف وافتحي زوم والواتساب" comes in one piece: the first part is no program.
  const goals = parts.flatMap(({ goal, when }) => (when === 'always' ? goal.split(/\s*[،,]?\s+و\s?(?=افتح)/u).flatMap((piece) => split(piece)).map((piece) => piece.goal) : [null]))
  if (goals.length < 2 || goals.length > 8) return null
  const steps = goals.map((goal) => {
    if (!goal) return null
    const address = browserAddress(goal)
    if (address) return { do: 'open', url: address.url }
    const again = reopen(readCommand(goal).text)
    if (again) return again[0]
    const place = parseSystemCommand(goal)
    if (place) return ['folder', 'settings'].includes(place.op) ? { do: 'place', command: place, name: goal.replace(/^\S+\s+/, '') } : null
    const app = parseAppCommand(goal)
    return app?.op === 'open' ? { do: 'app', name: app.query } : null
  })
  return steps.every(Boolean) ? steps : null
}
