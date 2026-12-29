// Short orders for what goes on right now: subtitles, minutes of a meeting, a film of the screen, numbers on the
// buttons, windows side by side, the care of the computer. The whole sentence has to fit; the rest is for the mind.
import { arabicNumber, normalizeArabic, readCommand } from './arabic.mjs'

const COMPUTER = '(?:ال)?(?:جهاز|كمبيوتر|لاب|لابتوب|لاب توب)'
const MEETING = '(?:ال)?(?:ميتنج|ميتينج|اجتماع|محاضره|مكالمه|درس|حصه|كلام)'
const NOW = '(?: (?:ده|دي|دلوقتي|كده|كلها|كله|كلهم|بتاعي|بتاعتي|لوسمحتي|يلا))*'
const VIDEO = '(?:فيديو|فيلم|مسلسل|حلقه|ماتش|مقطع|لعبه|بث)'
const FORMS = [
  [`(?:(?:شغل|هات|اكتب|حط|اعمل)(?:لي)? (?:ال)?ترجمه(?: (?:ل ?)?(?:ال)?(?:فوريه|${VIDEO}))?|ترجم(?:لي)? (?:(?:ال)?${VIDEO}|اللي (?:بيتقال|شغال|بيقولوه|بيقوله)))(?: (?:ده|دي|فوري|فوريه|عربي|للعربي|بالعربي|تحت|علي الشاشه|قدامي|علي طول|تحت ال${VIDEO}|علي ال${VIDEO}))*`, { do: 'captions', to: 'ar' }],
  ['(?:وقف|اقفل|شيل|بطل|الغي|خلاص) (?:ال)?(?:ترجمه|سبتايتل|ترجمه الفوريه)(?: (?:ال)?(?:فوريه|فيديو))?', { do: 'captions-stop' }],
  [`(?:سجل|اكتب|اعمل|فرغ)(?:لي)? (?:(?:محضر|ملاحظات|ملخص|تفريغ)(?: (?:ل ?)?${MEETING})?|(?:ال)?(?:ميتنج|ميتينج|اجتماع|محاضره|مكالمه|درس|حصه)|كل اللي بيتقال(?: (?:في|من) ${MEETING})?|اللي بيتقال (?:في|من) ${MEETING})${NOW}(?: و ?(?:(?:بعد ما|لما) (?:ي|ت)?خلص(?:ي|وا|و)? )?(?:اعمل|اكتب|طلع|هات|لخص)(?:لي|يلي|ي)? ?(?:ه|ها)?(?: (?:ال)?(?:ملخص|محضر|تلخيص)(?: .{0,14})?)?)?`, { do: 'notes' }],
  [`(?:خلص|وقف|انهي|اقفل|هات|اديني|طلع)(?:لي)? (?:ال)?(?:محضر|ملاحظات|ملخص|تفريغ|تسجيل)(?: (?:ال)?(?:ميتنج|ميتينج|اجتماع|محاضره|مكالمه|درس|حصه))${NOW}|(?:خلص|انهي|هات|اديني)(?:لي)? (?:ال)?محضر|(?:ال)?(?:ميتنج|ميتينج|اجتماع|محاضره|مكالمه|درس|حصه) (?:خلص|خلصت|انتهي|انتهت)`, { do: 'notes-stop' }],
  ['(?:سجل|صور)(?:لي)? (?:فيديو (?:لل|ل ?)?(?:ال)?شاشه|(?:ال)?شاشه فيديو)|سجل(?:لي)? (?:ال)?(?:شاشه|سكرين)(?: (?:دي|فيديو))*|(?:ابدا|شغل) تسجيل (?:ال)?شاشه', { do: 'film' }],
  ['(?:وقف|خلص|انهي|اقفل|بطل) (?:ال)?(?:تسجيل|تصوير)(?: (?:ال)?(?:شاشه|فيديو))?', { do: 'film-stop' }],
  ['(?:(?:وريني|اظهر|اعرض|هات|شغل|حط|عايز) )?(?:ال)?(?:ارقام|نمر)(?: (?:علي |بتاعه )?(?:ال)?(?:زراير|شاشه|حاجات))?|رقم(?:لي)? (?:ال)?(?:زراير|شاشه)', { do: 'numbers' }],
  ['(?:(?:وريني|اظهر|اعرض|هات|شغل|حط) )?(?:ال)?(?:شبكه|مربعات)(?: علي (?:ال)?شاشه)?', { do: 'numbers', grid: true }],
  ['(?:شيل|اخفي|اقفل|امسح) (?:ال)?(?:ارقام|نمر|شبكه|مربعات)', { do: 'numbers-off' }],
  ['(?:انسخ|طلع|خد|استخرج|اكتب)(?:لي)? (?:ال)?(?:كلام|نص|كتابه|نصوص) (?:اللي )?(?:من|في|علي|مكتوب علي|مكتوب في) (?:ال)?(?:شاشه|صوره|فيديو|ملف|سكرين)(?: (?:دي|ده))?', { do: 'copy-text' }],
  [`${COMPUTER} (?:عامل ايه|حالته ايه|اخباره ايه|كويس)|(?:ايه )?حاله ${COMPUTER}|(?:ال)?بطاريه (?:كام|فيها كام|عامله كام|فاضل فيها كام)|(?:فاضل|فاضي) (?:كام|قد ايه) (?:علي|في) (?:ال)?(?:هارد|جهاز|سي)|(?:ال)?(?:مساحه|رام) (?:كام|فاضيه كام|فاضل فيها كام)`, { do: 'care', what: 'status' }],
  [`(?:ليه |هو )?${COMPUTER} (?:بطي|بطيء|تقيل|مهنج|بيهنج|بيعلق|بقي بطي|بقي بطيء)(?: (?:ليه|كده|اوي|جدا))*|(?:ايه )?اللي (?:مبطا|مبطي|مبطيء|متقل|واكل) ${COMPUTER}`, { do: 'care', what: 'slow' }],
  [`(?:نضف|فضي|سرع|خفف)(?:لي)? (?:ال)?(?:جهاز|كمبيوتر|لاب|لابتوب|هارد)${NOW}`, { do: 'care', what: 'clean' }],
  ['حدث(?:لي)? (?:كل )?(?:ال)?برامج(?: (?:كلها|اللي عندي))?', { do: 'care', what: 'update' }],
  [`(?:شغل|فعل|حول|اقلب|افتح|خلي)(?:لي)? (?:(?:ال)?وضع (?:ال)?(?:ليلي|داكن|غامق|اسود)|(?:${COMPUTER}|(?:ال)?(?:ويندوز|شاشه)) (?:علي )?(?:ال)?(?:غامق|غامقه|اسود|سوده|داكن|داكنه|ليلي))|(?:ال)?(?:دارك مود|وضع ليلي)`, { do: 'care', what: 'dark' }],
  [`(?:شغل|فعل|حول|اقلب|افتح|خلي)(?:لي)? (?:(?:ال)?وضع (?:ال)?(?:نهاري|فاتح|ابيض|عادي)|(?:${COMPUTER}|(?:ال)?(?:ويندوز|شاشه)) (?:علي )?(?:ال)?(?:فاتح|فاتحه|ابيض|بيضا|نهاري))|(?:اقفل|الغي|شيل) (?:(?:ال)?وضع (?:ال)?(?:ليلي|داكن|غامق)|(?:ال)?دارك مود)`, { do: 'care', what: 'light' }],
  ['(?:شغل|افتح|فعل)(?:لي)? (?:ال)?(?:بلوتوث|بلوتوس|bluetooth)', { do: 'care', what: 'bluetooth-on' }], ['(?:اقفل|اطفي|وقف) (?:ال)?(?:بلوتوث|بلوتوس|bluetooth)', { do: 'care', what: 'bluetooth-off' }],
  ['(?:شغل|افتح|فعل)(?:لي)? (?:ال)?(?:واي ?فاي|wifi)', { do: 'care', what: 'wifi-on' }], ['(?:اقفل|اطفي|وقف) (?:ال)?(?:واي ?فاي|wifi)', { do: 'care', what: 'wifi-off' }],
  ['رجع(?:لي)? (?:ال)?خلفيه(?: (?:القديمه|زي ما كانت|اللي كانت))?', { do: 'wallpaper', back: true }],
].map(([pattern, step]) => [new RegExp(`^(?:${pattern})$`, 'u'), step])

// "دوسي على حفظ". A sentence with more in it is for somebody who can look.
const PRESS = /^(?:دوس|اضغط|انقر|كليك)(?:ي|لي)? (?:علي |ع )?(?:(?:ال)?(?:زرار|زر|كلمه|لينك|خانه) )?(?:ال)?(?<name>(?!انتر|انترنت|مسافه|هنا|عليه|عليها|اول|اخر|تاني|\d)[^ ]+(?: [^ ]+){0,3})$/du
const SHE = /^(ترجم|سجل|خلص|غير|قسم|فرغ|صور|رقم|حول|اقلب|فعل|خفف|سرع|نضف|حدث|انسخ|استخرج|اظهر|انه|بطل|طلع|اكتب|شغل|اعمل|هات|رجع|ابدا|ابد|وقف|اقفل|شيل|امسح)ي(?=لي | )/
const COLOURS = { ازرق: 'blue', زرقا: 'blue', اخضر: 'green', خضرا: 'green', احمر: 'red', حمرا: 'red', بنفسجي: 'purple', موف: 'purple', دهبي: 'gold', ذهبي: 'gold', اصفر: 'gold', بمبي: 'pink', وردي: 'pink', روز: 'pink', برتقالي: 'orange', فضي: 'silver', ابيض: 'silver' }
const COLOUR = new RegExp(`^(?:خلي|غير|حول)(?:لي)? (?:لونك|شكلك|لون نطه|نفسك)(?: (?:ل ?|الي |علي |لون )?(?:ال)?(?<colour>${Object.keys(COLOURS).join('|')}))$`, 'u')

const SIDE = {
  يمين: 'right', شمال: 'left', يسار: 'left', فوق: 'top', تحت: 'bottom', النص: 'center', نص: 'center', الوسط: 'center', 'فوق يمين': 'top-right', 'فوق شمال': 'top-left', 'تحت يمين': 'bottom-right', 'تحت شمال': 'bottom-left',
}
const WHERE = '(?:علي |في |ناحيه |عال|ال)*(?:نص (?:ال)?شاشه (?:ال)?)?(?<side>(?:فوق|تحت) (?:ال)?(?:يمين|شمال)|(?:ال)?(?:يمين|شمال|يسار)|فوق|تحت|(?:في )?(?:النص|نص|الوسط))(?: (?:في )?(?:ال)?شاشه)?'
const PUT = '(?:حط|خلي|ودي|هات|زق|انقل)(?:لي)?'
const ONE = new RegExp(`^(?:${PUT} )?(?:برنامج |شباك |نافذه )?(?<name>.+?) ${WHERE}$`, 'du')
const FULL = new RegExp(`^${PUT} (?<name>.+?) (?:ملو|ملي|علي قد|بعرض|ماليه|مالي|مليان) (?:ال)?شاشه(?: كلها)?$`, 'du')
const OTHER = new RegExp(`^${PUT} (?<name>.+?) (?:علي |في |ل ?)*(?:ال)?شاشه (?:ال)?(?:تانيه|الثانيه|اللي بره|الخارجيه)$`, 'du')
const SPLIT = /^قسم(?:ي|لي|يلي)? (?:ال)?شاشه (?:بين |علي |ل ?|نصين )*(?<names>.+)$/du
const THIS = /^(?:(?:ال)?(?:نافذه|شباك|برنامج|صفحه)(?: (?:دي|ده))?|ده|دي)$/

function sideOf(words) {
  const said = words.replace(/^(?:في )/, '').replace(/(?:^| )ال(?=يمين|شمال|يسار)/g, (m) => m.replace('ال', '')).trim()
  return SIDE[said] ?? null
}
/** "حطي كروم يمين والوورد شمال", "قسمي الشاشة بين كروم والوورد". Two programs, or one that is named or in front. */
function arranged(command) {
  const said = command.text
  const own = (range) => command.original(...range).trim()
  const split = SPLIT.exec(said)
  if (split) {
    const names = own(split.indices.groups.names).split(/\s*[،,]\s*|\s+و\s?(?=\S{2})/u).map((name) => name.trim()).filter(Boolean)
    const places = { 2: ['right', 'left'], 3: ['third-3', 'third-2', 'third-1'], 4: ['top-right', 'top-left', 'bottom-right', 'bottom-left'] }[names.length]
    return places ? [{ do: 'arrange', windows: names.map((name, i) => ({ name, where: places[i] })) }] : null
  }
  const whole = FULL.exec(said) ?? OTHER.exec(said)
  if (whole) return [{ do: 'arrange', windows: [{ name: THIS.test(whole.groups.name) ? '' : own(whole.indices.groups.name), where: FULL.test(said) ? 'full' : 'other' }] }]
  if (!new RegExp(`^${PUT} `).test(said)) return null
  const windows = []
  let from = 0
  for (const cut of [...said.matchAll(/ و ?(?=\S)/g)].map(({ index }) => index).concat(said.length)) {
    const part = said.slice(from, cut).trim()
    const lead = from + /^ (?:و ?)?/.exec(said.slice(from))?.[0].length || from
    const found = ONE.exec(part)
    const where = found && sideOf(found.groups.side)
    if (!where) return null
    const [a, b] = found.indices.groups.name
    windows.push({ name: THIS.test(found.groups.name) ? '' : command.original(lead + a, lead + b).trim(), where })
    from = cut + (/^ و ?/.exec(said.slice(cut))?.[0].length ?? 0)
  }
  return windows.length && windows.length <= 4 ? [{ do: 'arrange', windows }] : null
}

export function liveSteps(text) {
  const command = readCommand(text)
  const said = command.text
  if (!said) return null
  const whole = normalizeArabic(text).replace(/[.!?؟، ]+$/, '')
  // "سجلي" and "سجل" are the same order.
  const plain = said.replace(SHE, '$1')
  for (const [pattern, step] of FORMS) if (pattern.test(plain) || pattern.test(whole)) return [{ ...step }]
  const press = PRESS.exec(said)
  if (press) return [{ do: 'press', name: command.original(...press.indices.groups.name).replace(/^[«"]|[»"]$/g, '') }]
  const colour = COLOUR.exec(plain)?.groups.colour
  if (colour) return [{ do: 'colour', name: COLOURS[colour] }]
  return arranged(command)
}

const ORDINAL = '(?:(?:رقم|نمره|علي|ع|زرار|مربع) )*'
/** A number that was said while numbers are on the screen: "٧", "دوسي على سبعة", "دوستين على ٧", "يمين على ٧". */
export function pickedNumber(text) {
  const said = normalizeArabic(String(text ?? '')).replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:يا )?نطه /, '')
  const found = new RegExp(`^(?:(?<how>دوس مرتين|دوسي مرتين|دوستين|دبل كليك|كليك يمين|يمين|زرار يمين) )?(?:(?:دوس|دوسي|اضغط|اضغطي|اختار|اختاري) )?${ORDINAL}(?<number>\\d{1,3}|[\\p{L} ]{3,24})$`, 'u').exec(said)
  if (!found) return null
  const { how = '', number } = found.groups
  const n = /^\d/.test(number) ? Number(number) : arabicNumber(number)
  return Number.isInteger(n) && n > 0 && n < 400 ? { n, ...(/مرتين|دوستين|دبل/.test(how) && { twice: true }), ...(/يمين/.test(how) && { right: true }) } : null
}
