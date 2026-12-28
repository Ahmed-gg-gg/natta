// Arabic understanding shared by the desktop process, the session and the UI.
// Everything here is deterministic and offline: no model call, no eval.
//
// Three jobs:
//   1. normalizeArabic() folds spelling variants so "إحذف", "احذف" and "احذِف" match.
//   2. Safety vocabulary, so "ادفع الآن" is gated exactly like "Pay now".
//   3. canonicalCommand() turns a complete Egyptian or Standard Arabic command into
//      the English command that the existing local grammar already understands.
//
// Rule for (3): the entire utterance must match. A condition, a second request or an
// unknown word returns null and the full sentence goes to the model unchanged.

const MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/
const FOLD = {
  أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ى: 'ي', ی: 'ي', ئ: 'ي', ؤ: 'و', ة: 'ه', ک: 'ك', گ: 'ج', چ: 'ج', پ: 'ب', ڤ: 'ف',
  '،': ',', '؛': ';', '؟': '?', '٪': '%', '٫': '.', '٬': ',',
}

export function hasArabic(text) {
  return typeof text === 'string' && /\p{Script=Arabic}/u.test(text)
}

function foldChar(ch) {
  if (MARKS.test(ch)) return ''
  const code = ch.codePointAt(0)
  if (code >= 0x660 && code <= 0x669) return String(code - 0x660)
  if (code >= 0x6f0 && code <= 0x6f9) return String(code - 0x6f0)
  return FOLD[ch] ?? ch.toLowerCase()
}

export function normalizeArabic(text) {
  return folded(text).text
}

// Also returns where each folded character came from, so quoted labels, search
// words and dictated text can be cut from the original with spelling intact.
export const foldedWithOffsets = (text) => folded(text)

function folded(text) {
  const source = String(text ?? '').normalize('NFC')
  let out = ''
  const at = []
  let i = 0
  for (const ch of source) {
    let value = foldChar(ch)
    if (/\s/.test(value)) value = out && !out.endsWith(' ') ? ' ' : ''
    for (const piece of value) {
      out += piece
      at.push(i)
    }
    i += ch.length
  }
  if (out.endsWith(' ')) {
    out = out.slice(0, -1)
    at.pop()
  }
  at.push(source.length)
  return { text: out, at, source }
}

// ---------------------------------------------------------------------------
// Safety vocabulary (matched against normalizeArabic output)
// ---------------------------------------------------------------------------

const B = '(?<![\\p{L}\\p{N}])'
const E = '(?![\\p{L}\\p{N}])'
// Conjunctions, prepositions, the article and the Egyptian future ه/ح attach to the word.
const PRE = '(?:[وف])?(?:[بلك]?ال|لل|[بلك])?'
const VERB = '(?:[وف])?(?:ه|ح|س|ب|هت|حت|هن|حن)?'
// Object and dative endings: ادفعها، احذفه، ابعتلي، امسحهم.
const SUF = '(?:و?ل?(?:ي|ه|ها|هم|هالي|هالك|ك|نا)|ي|وا|و)?'
const nouns = (list) => `${B}${PRE}(?:${list})${E}`
const verbs = (list) => `${B}${VERB}(?:${list})${SUF}${E}`
const phrase = (list) => `${B}${PRE}(?:${list})${E}`
// Present and future forms used in a plan's own notes: هيحذف، سيرسل، بيدفع.
const PRESENT = `${B}(?:[وف])?(?:ه|ح|س|ب)?[يتن](?:حذف|مسح|رسل|بعت|بعث|دفع|سدد|شتري|نشر|زيل|محو|فرمت)${SUF}${E}`

const HIGH_RISK_AR_RE = new RegExp(
  [
    PRESENT,
    // send and submit
    nouns('ارسال|بعت الرساله|تقديم الطلب|اعاده توجيه|الرد علي الكل|رد علي الجميع'),
    verbs('ارسل|ابعت|ابعث|قدم الطلب'),
    // pay, buy, move money
    nouns('دفع|سداد|شراء|تسديد|استرداد|تبرع|اشتراك|ترقيه الخطه|ترقيه الباقه|سحب (?:الاموال|الرصيد|فلوس|مبلغ)|شحن الرصيد|اعاده الشحن'),
    verbs('ادفع|سدد|اشتري|اشتر|تبرع|اشترك|اسحب (?:فلوس|مبلغ|رصيد)|اشحن'),
    phrase('(?:اتمام|تاكيد|تنفيذ|اكمال|ارسال) ?(?:عمليه )?(?:ال)?(?:طلب|شراء|دفع|حجز|تحويل|حذف|ارسال|عمليه)'),
    phrase('(?:اطلب|اشتر|اشتري|احجز|ادفع) (?:الان|دلوقتي|حالا)'),
    verbs('اكد (?:ال)?(?:طلب|حجز|دفع|شراء|تحويل|حذف|ارسال)'),
    phrase('تحويل (?:ال)?(?:اموال|فلوس|مبلغ|رصيد|مالي|بنكي)|(?:ال)?تحويل (?:ال)?(?:مالي|بنكي)'),
    verbs('حول (?:ال)?(?:فلوس|مبلغ|اموال|رصيد)'),
    // delete and destroy. "مسح ضوئي" means scanning and is excluded.
    nouns('حذف|ازاله|محو|تفريغ|افراغ|تهييه|فورمات|فرمته|تدمير|الغاء (?:ال)?(?:تثبيت|تنصيب|اشتراك)|اعاده (?:ال)?ضبط (?:ال)?(?:مصنع|جهاز|كامل)|ضبط (?:ال)?مصنع'),
    `${B}${PRE}مسح(?! (?:ال)?ضوي)${E}`,
    verbs('احذف|امسح|ازل|امح|شيل|فضي|فرمت|دمر|الغي (?:ال)?(?:تثبيت|تنصيب|اشتراك)|الغ (?:ال)?(?:تثبيت|اشتراك)'),
    phrase('(?:اغلاق|تعطيل|الغاء|ايقاف) (?:ال)?(?:حساب|حسابي)'),
    verbs('(?:اقفل|عطل|الغي) (?:ال)?(?:حساب|حسابي)'),
    // publish
    nouns('نشر|بث مباشر|مشاركه عامه|مشاركه للعامه'),
    verbs('انشر|بث مباشر|شير للعامه'),
    // authorise, sign in, administrator
    nouns('تفويض|تصريح|اعتماد|منح (?:ال)?(?:اذن|وصول|صلاحيه|صلاحيات)|(?:ال)?سماح بالوصول|تسجيل (?:ال)?(?:دخول|خروج)|تثبيت (?:ال)?شهاده|الوثوق بالشهاده|صلاحيات (?:ال)?مسؤول|صلاحيات (?:ال)?مسوول'),
    verbs('فوض|امنح (?:ال)?(?:اذن|وصول|صلاحيه)|سجل (?:ال)?(?:دخول|خروج)|وافق علي|اعتمد'),
    phrase('(?:ايقاف|اعاده) (?:ال)?تشغيل|(?:اطفي|اقفل) (?:ال)?(?:جهاز|كمبيوتر|لابتوب)'),
    phrase('(?:تشغيل|شغله?) (?:كمسوول|كادمن|ادمن)|السماح (?:ال)?وصول'),
  ].join('|'),
  'u',
)

const SENSITIVE_AR_RE = new RegExp(
  nouns(
    [
      'كلمه (?:ال)?(?:مرور|سر)', 'كلمات (?:ال)?(?:مرور|سر)', 'باس ?وورد', 'باس ?ورد', 'عباره (?:ال)?مرور',
      '(?:رقم|رمز|كود) (?:ال)?(?:سري|تحقق|تاكيد|امان|تفعيل|مرور|دخول|سر)', 'رمز (?:ال)?pin', '(?:ال)?رقم (?:ال)?سري',
      'رمز لمره واحده', '(?:ال)?مفتاح (?:ال)?(?:سري|خاص)', 'مفتاح (?:ال)?api',
      'رقم (?:ال)?(?:بطاقه|كارت|فيزا|حساب|قومي|هويه|جواز|ايبان)', 'بطاقه (?:ال)?(?:ايتمان|ايتمانيه|بنكيه|دفع|خصم)',
      'كارت (?:ال)?(?:فيزا|بنك|ايتمان)', '(?:ال)?حساب (?:ال)?(?:بنكي|مصرفي)', '(?:ال)?رقم (?:ال)?(?:قومي|وطني)',
    ].join('|'),
  ),
  'u',
)

// Arabic Windows calls Command Prompt "موجه الأوامر".
const TERMINAL_AR_RE = new RegExp(phrase('موجه (?:ال)?اوامر|سطر (?:ال)?اوامر|(?:ال)?طرفيه|(?:ال)?وحده (?:ال)?طرفيه|(?:ال)?تيرمينال|باور ?شيل'), 'u')

const EDITABLE_AR_RE = new RegExp(
  `${nouns('بحث|عنوان|موضوع|مسوده|ملاحظه|ملاحظات|تعليق|رد|رساله|اسم|وصف|ملخص|رابط|وسوم|نص')}|${B}(?:ابحث|اكتب|دور)${E}`, 'u')
const SEARCH_AR_RE = new RegExp(`${nouns('بحث|فلتره|تصفيه')}|${B}(?:ابحث|دور|سيرش)${E}`, 'u')

const PLAIN_SEND_AR_RE = /^(?:ارسال|ارسل|ابعت|ابعت الرساله|ارسال (?:ال)?رساله)(?: ?[(](?:enter|ادخال|ctrl\+?↵)[)])?$/
const RISKY_SEND_AR_RE = new RegExp(
  `(?:ارسال|ارسل|ابعت|ابعث|حول) (?:ال)?(?:فلوس|اموال|مبلغ|رصيد)|(?:ارسال|ارسل|ابعت|ابعث)(?: .+)? (?:لل?كل|للجميع|الي الجميع|لكل (?:ال)?(?:ناس|موظفين|اعضاء))${E}`, 'u')
const EVERYONE_AR_RE = new RegExp(`@(?:الجميع|الكل|كل الاعضاء)${E}`, 'u')
const BULK_AR_RE = /^(?:الجميع|الكل|كل (?:ال)?(?:اعضاء|موظفين|ناس|جروب|مجموعه))$/
const COMPOSER_AR_RE = /^(?:ارسل رساله|ارسال رساله|اكتب رساله|رساله|مراسله) (?:الي |ل ?)?(.+)$/

const onArabic = (text, test) => hasArabic(text) && test(normalizeArabic(text))

export const isHighRiskArabic = (text) => onArabic(text, (s) => HIGH_RISK_AR_RE.test(s))
// "تنزيل" starts a download. "التنزيلات" is only the name of a folder.
const DOWNLOAD_AR_RE = new RegExp(`^(?:زر )?(?:ال)?(?:تنزيل|تحميل|تثبيت|تنصيب|نزل|حمل|ثبت)(?! ?(?:الي اسفل|لاسفل|الصفحه))${E}`, 'u')
export const isDownloadArabic = (text) => onArabic(text, (s) => DOWNLOAD_AR_RE.test(s))
export const isSensitiveArabic = (text) => onArabic(text, (s) => SENSITIVE_AR_RE.test(s))
export const isTerminalArabic = (text) => onArabic(text, (s) => TERMINAL_AR_RE.test(s))
export const isEditableArabic = (text) => onArabic(text, (s) => EDITABLE_AR_RE.test(s))
export const isSearchArabic = (text) => onArabic(text, (s) => SEARCH_AR_RE.test(s))
export const isPlainSendArabic = (text) => onArabic(text, (s) => PLAIN_SEND_AR_RE.test(s))
export const isRiskySendArabic = (text) => onArabic(text, (s) => RISKY_SEND_AR_RE.test(s))
export const mentionsEveryoneArabic = (text) => onArabic(text, (s) => EVERYONE_AR_RE.test(s))
export const isBulkRecipientArabic = (text) => onArabic(text, (s) => BULK_AR_RE.test(s))
export const composerRecipientArabic = (text) => (hasArabic(text) ? COMPOSER_AR_RE.exec(normalizeArabic(text))?.[1]?.trim() : undefined)

const SEND_WORDS = new RegExp(`${B}${PRE}ارسال${E}|${B}${VERB}(?:ارسل|ابعت|ابعث)${SUF}${E}`, 'gu')
export const stripSendArabic = (text) => (hasArabic(text) ? normalizeArabic(text).replace(SEND_WORDS, ' ') : text)

// A secret typed with Arabic-Indic digits is still a secret.
export function asciiDigits(text) {
  return typeof text === 'string' ? text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, foldChar) : text
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

const UNITS = {
  صفر: 0, واحد: 1, واحده: 1, اتنين: 2, اثنين: 2, اثنان: 2, تنين: 2, تلاته: 3, ثلاثه: 3, تلات: 3, ثلاث: 3, اربعه: 4, اربع: 4,
  خمسه: 5, خمس: 5, سته: 6, ست: 6, سبعه: 7, سبع: 7, تمانيه: 8, تمنيه: 8, ثمانيه: 8, تمن: 8, تسعه: 9, تسع: 9, عشره: 10, عشر: 10,
  حداشر: 11, 'احد عشر': 11, اتناشر: 12, 'اثنا عشر': 12, تلتاشر: 13, 'ثلاثه عشر': 13, اربعتاشر: 14, 'اربعه عشر': 14,
  خمستاشر: 15, 'خمسه عشر': 15, ستاشر: 16, 'سته عشر': 16, سبعتاشر: 17, 'سبعه عشر': 17, تمنتاشر: 18, 'ثمانيه عشر': 18,
  تسعتاشر: 19, 'تسعه عشر': 19,
}
const TENS = { عشرين: 20, عشرون: 20, تلاتين: 30, ثلاثين: 30, ثلاثون: 30, اربعين: 40, اربعون: 40, خمسين: 50, خمسون: 50, ستين: 60, سبعين: 70, تمانين: 80, ثمانين: 80, تسعين: 90 }

// Speech recognizers usually write "رقم خمسة وعشرين" in words.
export function arabicNumber(text) {
  const s = normalizeArabic(text)
  if (/^\d{1,4}$/.test(s)) return Number(s)
  if (Object.hasOwn(UNITS, s)) return UNITS[s]
  if (Object.hasOwn(TENS, s)) return TENS[s]
  const pair = /^(\S+) ?و ?(\S+)$/.exec(s)
  if (pair && UNITS[pair[1]] > 0 && UNITS[pair[1]] < 10 && Object.hasOwn(TENS, pair[2])) return TENS[pair[2]] + UNITS[pair[1]]
}

// ---------------------------------------------------------------------------
// Apps and sites
// ---------------------------------------------------------------------------

// The names a program is installed under, the usual one first. On an Arabic Windows Notepad is called
// "المفكرة", so whoever says "النوت باد" means that too.
const apps = (names, ...targets) => names.map((name) => [name, [...targets, ...names]])
const ARABIC_APPS = new Map(
  [
    apps(['كروم', 'الكروم', 'جوجل كروم', 'قوقل كروم', 'غوغل كروم'], 'google chrome', 'chrome'),
    apps(['المتصفح', 'متصفح', 'البراوزر'], 'google chrome', 'microsoft edge', 'firefox', 'brave', 'opera browser', 'opera gx browser'),
    apps(['ايدج', 'الايدج', 'مايكروسوفت ايدج', 'ميكروسوفت ايدج', 'مايكروسفت ايدج'], 'microsoft edge', 'edge'),
    apps(['فايرفوكس', 'فاير فوكس'], 'firefox', 'mozilla firefox'),
    apps(['المفكره', 'مفكره', 'النوت باد', 'نوت باد', 'نوتباد', 'النوتباد'], 'notepad'),
    apps(['الاله الحاسبه', 'اله حاسبه', 'الحاسبه', 'حاسبه', 'الكالكوليتر', 'كالكوليتر'], 'calculator'),
    apps(['الرسام', 'رسام', 'بينت'], 'paint'),
    apps(['وورد', 'الوورد', 'ورد'], 'word', 'microsoft word'),
    apps(['اكسل', 'الاكسل', 'اكسيل'], 'excel', 'microsoft excel'),
    apps(['باوربوينت', 'باور بوينت', 'البوربوينت', 'بوربوينت'], 'powerpoint', 'microsoft powerpoint'),
    apps(['اوتلوك'], 'outlook', 'outlook (classic)', 'outlook (new)'),
    apps(['وان نوت'], 'onenote'),
    apps(['تيمز'], 'microsoft teams', 'teams'),
    apps(['واتساب', 'الواتساب', 'واتس', 'الواتس', 'واتس اب', 'الواتس اب'], 'whatsapp'),
    apps(['تليجرام', 'تلجرام', 'التليجرام', 'تيليجرام', 'تلغرام'], 'telegram', 'telegram desktop'),
    apps(['ديسكورد', 'الديسكورد', 'دسكورد'], 'discord'),
    apps(['زوم', 'الزوم'], 'zoom', 'zoom workplace'),
    apps(['سكايب'], 'skype'),
    apps(['اوبرا', 'الاوبرا'], 'opera browser', 'opera gx browser', 'opera'),
    apps(['بريف'], 'brave'),
    apps(['ماسنجر', 'الماسنجر'], 'messenger'),
    apps(['سناب', 'سناب شات', 'السناب'], 'snapchat'),
    apps(['كلود', 'برنامج كلود'], 'claude'),
    apps(['الترمنال', 'ترمنال', 'التيرمنال', 'المحطه الطرفيه'], 'terminal', 'windows terminal'),
    apps(['موجه الاوامر', 'السي ام دي', 'سي ام دي'], 'command prompt'),
    apps(['الباور شل', 'باور شل', 'باورشل'], 'windows powershell'),
    apps(['لوحه التحكم', 'الكنترول بانل', 'كنترول بانل'], 'control panel'),
    apps(['الساعه', 'المنبه', 'المنبهات والساعه'], 'clock', 'alarms & clock'),
    apps(['الطقس'], 'weather', 'msn weather'),
    apps(['مسجل الصوت'], 'sound recorder', 'voice recorder'),
    apps(['اداه القص', 'القصاصه', 'اداه القطع', 'اداه القصاصه'], 'snipping tool'),
    apps(['الاكس بوكس', 'اكس بوكس'], 'xbox'),
    apps(['سبوتيفاي', 'سبوتفاي'], 'spotify'),
    apps(['ستيم', 'الستيم'], 'steam'),
    apps(['ايبك', 'ايبك جيمز'], 'epic games launcher'),
    apps(['ماينكرافت', 'ماين كرافت'], 'minecraft launcher', 'minecraft'),
    apps(['روبلوكس'], 'roblox player', 'roblox'),
    apps(['فوتوشوب', 'الفوتوشوب'], 'adobe photoshop', 'photoshop'),
    apps(['بريمير'], 'adobe premiere pro'),
    apps(['كاب كات', 'كابكات'], 'capcut'),
    apps(['بلندر'], 'blender'),
    apps(['في ال سي'], 'vlc media player', 'vlc'),
    apps(['في اس كود', 'فيجوال ستوديو كود', 'فيجوال استوديو كود'], 'visual studio code', 'vs code'),
    apps(['اوبس', 'او بي اس'], 'obs studio'),
    apps(['الاعدادات', 'اعدادات', 'الضبط', 'السيتنج'], 'settings', 'system settings', 'system preferences'),
    apps(['الملفات', 'مستكشف الملفات', 'الفايلات', 'ملفاتي'], 'file explorer', 'finder', 'files'),
    apps(['مدير المهام', 'التاسك مانجر', 'تاسك مانجر', 'اداره المهام'], 'task manager', 'activity monitor', 'system monitor'),
    apps(['المتجر', 'متجر مايكروسوفت', 'متجر microsoft'], 'microsoft store', 'app store'),
    apps(['الكاميرا', 'كاميرا'], 'camera'),
    apps(['الصور', 'صوري'], 'photos'),
    apps(['التقويم', 'النتيجه'], 'calendar'),
    apps(['الملاحظات', 'الملاحظات الملصقه', 'الملاحظات اللاصقه'], 'notes', 'sticky notes'),
  ].flat(),
)

export function arabicAppNames(query) {
  return hasArabic(query) ? (ARABIC_APPS.get(normalizeArabic(query)) ?? []) : []
}

const ARABIC_SITES = new Map(
  Object.entries({
    'https://www.youtube.com/': ['يوتيوب', 'اليوتيوب', 'youtube'],
    'https://www.google.com/': ['جوجل', 'قوقل', 'غوغل', 'google'],
    'https://www.facebook.com/': ['فيسبوك', 'الفيسبوك', 'فيس بوك', 'الفيس بوك', 'الفيس', 'فيس', 'facebook'],
    'https://www.instagram.com/': ['انستجرام', 'الانستجرام', 'انستا', 'الانستا', 'انستغرام', 'instagram'],
    'https://www.tiktok.com/': ['تيك توك', 'التيك توك', 'تيكتوك', 'tiktok'],
    'https://x.com/': ['تويتر', 'اكس', 'twitter'],
    'https://mail.google.com/': ['جيميل', 'الجيميل', 'جي ميل', 'gmail'],
    'https://drive.google.com/': ['جوجل درايف', 'google drive'],
    'https://translate.google.com/': ['ترجمه جوجل', 'google translate'],
    'https://maps.google.com/': ['خرائط جوجل', 'جوجل مابس', 'الخرايط', 'google maps'],
    'https://github.com/': ['جيت هاب', 'الجيت هاب', 'جيتهاب', 'github'],
    'https://chatgpt.com/': ['شات جي بي تي', 'شات جبت', 'chatgpt'],
    'https://claude.ai/': ['كلود', 'claude'],
    'https://ar.wikipedia.org/': ['ويكيبيديا', 'wikipedia'],
    'https://www.netflix.com/': ['نتفليكس', 'netflix'],
    'https://www.amazon.eg/': ['امازون', 'amazon'],
    'https://web.whatsapp.com/': ['واتساب ويب', 'الواتساب ويب'],
  }).flatMap(([url, names]) => names.map((name) => [name.replace('خرائط', 'خرايط'), url])),
)

/** Every Arabic name Natta can open: sites, and apps with the English names they are installed under. */
export const arabicNames = () => ({ sites: [...ARABIC_SITES.keys()].filter(hasArabic), apps: [...ARABIC_APPS].map(([name, installed]) => ({ name, installed })) })

export const ARABIC_SITE_HOSTS = Object.freeze([...new Set([...ARABIC_SITES.values()].map((url) => new URL(url).hostname))])

const SEARCH_ENGINES = [
  [/^(?:ال)?(?:يوتيوب|youtube)$/, 'https://www.youtube.com/results?search_query='],
  [/^(?:ال)?(?:جوجل|قوقل|غوغل|google|نت|انترنت)$/, 'https://www.google.com/search?q='],
  [/^(?:ال)?(?:ويكيبيديا|wikipedia)$/, 'https://ar.wikipedia.org/w/index.php?search='],
]

// ---------------------------------------------------------------------------
// Local commands
// ---------------------------------------------------------------------------

const POLITE_START = /^(?:(?:لو سمحتي?|من فضلك|بعد اذنك|معلش|ممكن|ياريت|يا ريت|طب|طيب|يلا|بليز|please|عايز(?:اك|ك|اكي|ه ?كي?)|عاوز(?:اك|ك|اكي)|يا نطه|نطه|اريدك ان|هل يمكنك ان)[ ,]+)+/

// The assistant's name is feminine, so people say "افتحي" as often as "افتح". The
// command patterns use the masculine form. Only the first word can be the verb:
// "دوري على دوري الأبطال" must keep the league.
const FEMININE = new Map([
  ...('افتح اقفل اغلق اعمل اعمله اعملها روح انزل اطلع ارفع اخفض نزل طلع اكتب دوس اضغط انقر دور ابحث حدد امسح ارجع رجع اظهر اعرض وقف اوقف كمل ' +
    'استمر هات خش ادخل سكرول اسكرول مرر لف حرك انقل انسخ احفظ اختار اختر زود قلل كبر صغر اكتم اسكت شغل قفل ظبط اضبط قوم ابدا اشتغل نيم حط ' +
    'خد اعد عيد انتقل حول بدل اذهب ابعت ارسل ظلل علم حوط شيل نضف استعد بطل توقف واصل تابع اصبر انتظر صور التقط الصق لزق قص سيف حدث اطبع')
    .split(' ').map((verb) => [verb + 'ي', verb.length]),
  // افتحيلي → افتحلي
  ...'افتح اعمل اكتب دوس اضغط هات شغل دور'.split(' ').map((verb) => [verb + 'يلي', verb.length]),
])
// "ممكن تفتحي" uses the feminine present.
const FEMININE_PRESENT = /^ت\p{L}{2,6}[^ليوا]ي$/u
const POLITE_END = /(?:[ ,]+(?:لو سمحتي?|من فضلك|بعد اذنك|معلش|بقي|يلا|بليز|please|كده|دلوقتي|الان|شكرا))+$/

// Cut courtesy words and closing punctuation while keeping source offsets.
function request(text) {
  const f = folded(text)
  let start = 0
  let end = f.text.length
  end -= /[.!?, ]*$/.exec(f.text)[0].length
  start += POLITE_START.exec(f.text.slice(0, end))?.[0].length ?? 0
  end -= POLITE_END.exec(f.text.slice(start, end))?.[0].length ?? 0
  // Drop the feminine ending of the verb, keeping every later source offset.
  const verb = /^\p{L}+/u.exec(f.text.slice(start, end))?.[0] ?? ''
  const drop = FEMININE.get(verb) ?? (start > 0 && FEMININE_PRESENT.test(verb) ? verb.length - 1 : undefined)
  let { text: body, at } = f
  if (drop !== undefined) {
    body = body.slice(0, start + drop) + body.slice(start + drop + 1)
    at = [...at.slice(0, start + drop), ...at.slice(start + drop + 1)]
    end--
  }
  return {
    text: body.slice(start, end),
    original: (from, to) => f.source.slice(at[start + from], at[start + to - 1] + 1).trim(),
  }
}

// The folded command without courtesy words, for other local grammars.
export const commandText = (text) => request(text).text
/** The same, with a way back to the words as they were written: `{ text, original(from, to) }`. */
export const readCommand = (text) => request(text)

const A_LITTLE = '(?: (?<little>شويه|شوي|حبه|سنه|قليلا|بسيط))?'
const DISTANCE = '(?: (?<px>\\d{1,4})(?: ?(?:بكسل|px))?)?'
const PAGE = '(?: (?:ب?الصفحه|الشاشه))?'
const ON = '(?: ?علي)?'
const CLICK = '(?:اضغط|اضغطلي|دوس|دوسلي|انقر|كليك|اعمل كليك|كلك)'
const TWICE = '(?:مرتين|مرتين ورا بعض|دبل ?كليك)'

// [whole-command pattern, canonical English or a builder]
const COMMANDS = [
  [`(?:انزل|سكرول|اسكرول|مرر|لف|حرك)${PAGE} (?:ل|الي )?(?:تحت|الاسفل|لاسفل|للاسفل|اسفل)${A_LITTLE}${DISTANCE}`, scroll('down')],
  [`(?:نزل)(?: (?:ب?الصفحه|الشاشه))? (?:ل|الي )?تحت${A_LITTLE}${DISTANCE}`, scroll('down')],
  [`(?:انزل|نزل الصفحه)${A_LITTLE}${DISTANCE}`, scroll('down')],
  [`(?:اطلع|طلع|ارفع|سكرول|اسكرول|مرر|لف|حرك)${PAGE} (?:ل|الي )?(?:فوق|الاعلي|لاعلي|للاعلي|اعلي)${A_LITTLE}${DISTANCE}`, scroll('up')],
  [`(?:ارفع|طلع) الصفحه${A_LITTLE}${DISTANCE}`, scroll('up')],
  [`اطلع (?<little>شويه|شوي|حبه|سنه)${DISTANCE}`, scroll('up')],
  [`(?:روح|سكرول|اسكرول|مرر|لف|حرك)${PAGE} (?:لل?|علي ال|ال)?(?:يمين)${A_LITTLE}${DISTANCE}`, scroll('right')],
  [`(?:روح|سكرول|اسكرول|مرر|لف|حرك)${PAGE} (?:لل?|علي ال|ال)?(?:شمال|يسار)${A_LITTLE}${DISTANCE}`, scroll('left')],
  ['(?:كمان|كمان شويه|شويه كمان|زود شويه|كمان حبه|المزيد)', 'a little more'],
  ['(?:اطلع|روح|ارجع|اذهب) (?:ل|الي |ل ?فوق ل)?(?:اول|بدايه|اعلي) الصفحه|(?:اطلع )?فوق خالص', 'scroll to top'],
  ['(?:انزل|روح|اذهب) (?:ل|الي |ل ?تحت ل)?(?:اخر|نهايه|اسفل) الصفحه|(?:انزل )?تحت خالص', 'scroll to bottom'],
  ['(?:اطلع صفحه|صفحه لفوق)', 'page up'],
  ['(?:انزل صفحه|صفحه لتحت)', 'page down'],
  ['(?:افتح|اعمل|هات)(?:لي)? (?:تاب|تبويب|تبويبه|علامه تبويب)(?: (?:جديد|جديده|تاني|تانيه))', 'new tab'],
  ['(?:روح (?:علي |لل?)?)?(?:ال)?(?:تاب|تبويب)(?: (?:التالي|اللي بعده|الجاي|اللي بعد كده|اللي بعدها))', 'next tab'],
  ['(?:ارجع (?:علي |لل?)?|روح (?:علي |لل?)?)?(?:ال)?(?:تاب|تبويب)(?: (?:السابق|اللي قبله|اللي فات|اللي قبلها))', 'previous tab'],
  ['(?:رجع|افتح تاني|استعد) (?:ال)?(?:تاب|تبويب)(?: (?:المقفول|اللي اتقفل|اللي قفلته|المغلق))?', 'reopen closed tab'],
  ['(?:حدد|اختار|اختر|ظلل|علم علي) (?:الكل|كله|كل حاجه|كل النص|كل شيء)', 'select all'],
  ['(?:تراجع|اندو|اعمل اندو|رجع اخر حاجه|الغي اخر حاجه|ارجع خطوه)', 'undo'],
  ['(?:ريدو|اعمل ريدو|اعاده|قدم خطوه)', 'redo'],
  ['(?:بولد|خليه بولد|خط عريض|خليه عريض|غامق)', 'bold'],
  ['(?:ايتاليك|خليه ايتاليك|خط مايل|خليه مايل)', 'italic'],
  ['(?:تسطير|خط تحته|حط خط تحته)', 'underline'],
  ['(?:دور|ابحث|بحث|سيرش) (?:في|جوه) (?:ال)?صفحه(?: دي)?', 'find on this page'],
  [`(?:دور|ابحث|سيرش|هات)${ON} (?<query>.{1,80}) (?:في|جوه) (?:ال)?صفحه(?: دي)?`, ({ query }) => `find then type "${query.replace(/["“”「」]/g, '')}"`],
  ['(?:امسح|شيل|نضف) (?:ال)?(?:علامات|تعليم|رسومات|تعليمات)', 'clear marks'],
  ['(?:اظهر|وريني|ورني|اعرض|هات|طلع|بين)(?:لي)? (?:ال)?(?:ارقام|ترقيم)', 'show numbers'],
  ['(?:اخفي|خبي|شيل|امسح) (?:ال)?(?:ارقام|ترقيم)', 'hide numbers'],
  [`${CLICK} (?:${TWICE})${ON} (?:رقم )?(?<n>[\\p{L}\\d ]{1,20})`, number('double click')],
  [`(?:دبل ?كليك)${ON} (?:رقم )?(?<n>[\\p{L}\\d ]{1,20})`, number('double click')],
  [`(?:كليك يمين|اضغط يمين|دوس يمين)${ON} (?:رقم )?(?<n>[\\p{L}\\d ]{1,20})`, number('right click')],
  [`(?:${CLICK}|اختار|اختر)${ON} رقم (?<n>[\\p{L}\\d ]{1,20})`, number('click')],
  [`(?:علم|حط دايره|حوط)${ON} رقم (?<n>[\\p{L}\\d ]{1,20})`, number('circle')],
  [`${CLICK}${ON} (?<x>-?\\d{1,4}) ?, ?(?<y>-?\\d{1,4})`, ({ x, y }) => `click ${x},${y}`],
  [`(?:علم|حط دايره|حوط)${ON} (?<x>-?\\d{1,4}) ?, ?(?<y>-?\\d{1,4})`, ({ x, y }) => `circle ${x},${y}`],
  [`${CLICK} (?:${TWICE})${ON} (?:زرار |زر )?(?<label>["“«].{1,90}["”»])`, label('double click')],
  [`(?:كليك يمين|اضغط يمين|دوس يمين)${ON} (?:زرار |زر )?(?<label>["“«].{1,90}["”»])`, label('right click')],
  [`${CLICK}${ON} (?:زرار |زر )?(?<label>["“«].{1,90}["”»])`, label('click')],
  [`(?:علم|حط دايره|حوط)${ON} (?<label>["“«].{1,90}["”»])`, label('circle')],
]

// Extra forms that are safe only in offline mode, where nothing else would answer.
const PRESSABLE = {
  انتر: 'enter', enter: 'enter', ادخال: 'enter', مسافه: 'space', سبيس: 'space', 'باك سبيس': 'backspace', باكسبيس: 'backspace',
  اسكيب: 'escape', esc: 'escape', خروج: 'escape', تاب: 'tab', tab: 'tab', ديليت: 'delete', delete: 'delete',
}
const OFFLINE_COMMANDS = [
  [`${CLICK}${ON} (?:زرار |زر )?(?<key>${Object.keys(PRESSABLE).sort((a, b) => b.length - a.length).join('|')})`, ({ key }) => `press ${PRESSABLE[key]}`],
  ['(?:اكتب|اكتبلي)(?: كلمه)? (?<typed>.+)', (_, raw) => (/["“”「」]/.test(raw.typed) ? `type ${raw.typed}` : `type "${raw.typed}"`)],
  [`${CLICK}${ON} (?:زرار |زر )?(?<label>[^"“«]{1,60})`, (_, raw) => `click ${raw.label}`],
  [`(?:علم|حط دايره|حوط)${ON} (?<label>[^"“«]{1,60})`, (_, raw) => `circle ${raw.label}`],
]

function scroll(direction) {
  return ({ px, little }) => `scroll ${direction}${px ? ' ' + px : little ? ' a little' : ''}`
}

function number(verb) {
  return ({ n }) => {
    const value = arabicNumber(n)
    return value === undefined ? null : `${verb} number ${value}`
  }
}

function label(verb) {
  return (_, raw) => `${verb} "${raw.label.slice(1, -1).replace(/["“”「」«»]/g, '')}"`
}

// "ممكن تنزل تحت" uses the present tense after the courtesy word.
const PRESENT_FORM = {
  انزل: 'تنزل', اطلع: 'تطلع', ارفع: 'ترفع', افتح: 'تفتح', دوس: 'تدوس', اضغط: 'تضغط', دور: 'تدور', ابحث: 'تبحث', اكتب: 'تكتب',
  حدد: 'تحدد', امسح: 'تمسح', روح: 'تروح', ارجع: 'ترجع', رجع: 'ترجع', وريني: 'توريني', اظهر: 'تظهر', اخفي: 'تخفي', شغل: 'تشغل',
}
const tense = (source) =>
  source.replace(new RegExp(`(?<!\\p{L})(?:${Object.keys(PRESENT_FORM).join('|')})(?!\\p{L})`, 'gu'), (verb) => `(?:${verb}|${PRESENT_FORM[verb]})`)
const compile = (rows) => rows.map(([source, build]) => [new RegExp(`^(?:${tense(source)})$`, 'du'), build])
const compiled = compile(COMMANDS)
const compiledOffline = compile(OFFLINE_COMMANDS)

// Any of these means the sentence is more than one plain command.
const COMPOUND = /(?:^| )(?:لو|اذا|لما|عندما|الا اذا|غير لو|وبعدين|بعدين|بعد كده|ثم|وبعد كده|وبعدها)(?: |$)/

const impolite = (text) => /[?]\s*$/.test(normalizeArabic(text)) && !POLITE_START.test(normalizeArabic(text))

export function canonicalCommand(text, { offline = false } = {}) {
  if (!hasArabic(text) || String(text).length > 300) return null
  // A real question asks about the screen. "ممكن تنزل تحت؟" is still a request.
  const req = request(text)
  if (!req.text || impolite(text)) return null
  if (COMPOUND.test(req.text.replace(/["“«][^"”»]*["”»]/g, '""'))) return null
  for (const [pattern, build] of offline ? [...compiled, ...compiledOffline] : compiled) {
    const match = pattern.exec(req.text)
    if (!match) continue
    const groups = match.groups ?? {}
    const raw = {}
    for (const [name, value] of Object.entries(groups)) {
      if (value !== undefined) raw[name] = req.original(...match.indices.groups[name])
    }
    const result = typeof build === 'string' ? build : build({ ...groups, ...(groups.query && { query: raw.query }) }, raw)
    if (result) return result
  }
  return null
}

const OPEN = /^(?:افتح|افتحلي|تفتح|تفتحلي|شغل|شغلي|شغللي|تشغل|تشغلي|هاتلي|open)(?: (?:برنامج|تطبيق|ابلكيشن|لعبه))? (?<target>.+)$/du
const SWITCH = /^(?:روح|حول|بدل|انتقل|ارجع|اذهب) ?(?:علي|ل|الي)(?: (?:برنامج|تطبيق))? ?(?<target>.+)$/du

export function arabicAppCommand(text) {
  if (!hasArabic(text)) return null
  const req = request(text)
  if (COMPOUND.test(req.text) || /["“”«»?,;]/.test(req.text)) return null
  const open = OPEN.exec(req.text)
  const match = open ?? SWITCH.exec(req.text)
  if (!match) return null
  // "افتح كروم واكتب ..." has a second verb. Known names may themselves contain و.
  const target = match.groups.target
  if (!ARABIC_APPS.has(target) && / و(?:ا|ي|ت)?\p{L}{2,}/u.test(target)) return null
  return { op: open ? 'open' : 'switch', query: req.original(...match.indices.groups.target) }
}

const SITE_NAMES = new Map([...ARABIC_SITES].reverse().filter(([name]) => hasArabic(name)).map(([name, url]) => [url, name]))
// "يوتيوب" for a known home page, what was searched for on a results page, or the host.
export function describeAddress(url) {
  if (SITE_NAMES.has(url)) return { kind: 'opened', target: SITE_NAMES.get(url) }
  const engine = SEARCH_ENGINES.find(([, prefix]) => url.startsWith(prefix))
  if (engine) return { kind: 'searched', target: decodeURIComponent(url.slice(engine[1].length)) }
  return { kind: 'opened', target: new URL(url).hostname.replace(/^www\./, '') }
}

const SECOND_VERB = / و ?(?:افتح|اكتب|دوس|اضغط|شغل|ابعت|احفظ|نزل|هات|اختار|اختر|قولي|وريني|اقفل|انسخ|حمل|ادخل|روح|لخص|ترجم)/
// Opening a well-known site or running a plain web search needs no model call.
export function arabicAddress(text) {
  if (!hasArabic(text)) return null
  const req = request(text)
  if (!req.text || COMPOUND.test(req.text) || impolite(text)) return null
  const open = /^(?:افتح|افتحلي|تفتح|تفتحلي|شغل|شغللي|تشغل|هات|هاتلي|وريني|روح علي|ادخل علي|روح ل|خش علي)(?: (?:موقع|صفحه))? ?(?<site>.+)$/u.exec(req.text)
  if (open && ARABIC_SITES.has(open.groups.site)) return ARABIC_SITES.get(open.groups.site)
  // "افتحي جوجل ودوري على ..." is one search, not two tasks.
  const inside = /^(?:افتح|افتحلي|تفتح|تفتحلي|روح علي|ادخل علي|خش علي)(?: موقع)? (?<engine>\S+)(?: ?, ?| )و? ?(?:دور|ابحث|سيرش|اعمل سيرش|بحث|اكتب)(?:ي|لي|يلي)?(?: (?:فيه|فيها|هناك|جواه))?(?: (?:علي|عن))? (?<query>.{1,120})$/du.exec(req.text)
  if (inside) {
    const place = SEARCH_ENGINES.find(([name]) => name.test(inside.groups.engine))
    if (place && !SECOND_VERB.test(inside.groups.query)) return place[1] + encodeURIComponent(req.original(...inside.indices.groups.query))
  }
  const search = /^(?:دور|تدور|ابحث|تبحث|سيرش|اعمل سيرش|بحث)(?:لي)?(?: ?(?:علي|عن))? (?<query>.{1,120}) (?:في|علي) (?<engine>\S+)$/du.exec(req.text)
  if (!search) return null
  const engine = SEARCH_ENGINES.find(([name]) => name.test(search.groups.engine))
  if (!engine || SECOND_VERB.test(search.groups.query)) return null
  return engine[1] + encodeURIComponent(req.original(...search.indices.groups.query))
}

// ---------------------------------------------------------------------------
// Control words while a task is running
// ---------------------------------------------------------------------------

const STOP = /^(?:وقف|اوقف|توقف|ستوب|بس|بس كده|بس كفايه|كفايه|خلاص|خلاص كده|الغي|الغاء|الغي المهمه|بطل|سيبها|سيبه|سيبك منها|سيبك|اقف|وقف كل حاجه|وقف المهمه|وقف خالص)$/
const PAUSE = /^(?:استني|استني شويه|استني لحظه|انتظر|لحظه|لحظه واحده|ثانيه|ثانيه واحده|دقيقه|اصبر|وقف شويه|وقف موقتا|وقف لحظه|مهلا|م(?:ا ?)?ت(?:دوسش|ضغطش|كتبش|بعتش|عملش حاجه)|لا تضغط|لا ترسل|لا تكتب)$/
const RESUME = /^(?:كمل|كملي|كمل شغل|استمر|واصل|تابع|كمل يلا|ارجع كمل|كمل كده)$/

export function arabicControl(text) {
  if (!hasArabic(text)) return null
  const { text: s } = request(text)
  // POLITE_START/END may consume the only word ("يلا"). Never read that as a command.
  if (!s) return null
  if (STOP.test(s)) return 'stop'
  if (PAUSE.test(s)) return 'pause'
  if (RESUME.test(s)) return 'resume'
  return null
}

const mask = (s) => s.replace(/["“«][^"”»]*["”»]/g, '""')

// The speaker takes the request back. A prohibition with its own object
// ("متقفلش البرنامج") limits the task and is left for the planner to read.
const WITHDRAWN = new RegExp(
  `(?:^|[,;.!] ?|${B}(?:لا|و) ?)(?:خلاص|بلاش|سيبك|سيبها|سيبه|الغي|استني|وقف|انسي|انسا|مش عايز(?:ه|ها)?|مش لازم|ولا يهمك|لا شكرا)(?: (?:خلاص|كده|دي|ده|منها|الموضوع|المهمه))*[.!, ]*$`, 'u')

export function withdrawnArabic(text) {
  if (!hasArabic(text)) return false
  const s = mask(normalizeArabic(text))
  const control = arabicControl(text)
  return control === 'stop' || control === 'pause' || WITHDRAWN.test(s)
}

// A prohibition is never an instruction to do the thing it forbids.
const PROHIBITION = /^(?:و ?)?(?:لا ت\p{L}{2,}|م(?:ا ?)?ت\p{L}{2,}ش\p{L}{0,3}|اوعي(?: ت\p{L}+)?|بلاش)(?: .+)?$/u
const DECLINED = /^(?:لا|لاه|لأ|مش دلوقتي|لسه|ليس الان|لا شكرا|لا استني|مش موافق|متعملش كده|ما تعملش كده|لا تفعل|ارفض)$/

export function declinedArabic(text) {
  if (!hasArabic(text)) return false
  const parts = mask(normalizeArabic(text)).split(/[,;.!?]+/).map((part) => part.trim()).filter(Boolean)
  return parts.length > 0 && (parts.every((part) => DECLINED.test(part) || PROHIBITION.test(part) || withdrawnArabic(part)) || withdrawnArabic(text))
}

// "لا، قصدي الأزرق" revises the running task. Returns the new wording,
// '' when the person only signalled a change, undefined when it is no correction.
const CORRECTION = /^(?:(?:لا|لاه|استني|لحظه|معلش)[ ,.!]*)?(?:(?:انا )?قصدي|اقصد|في الحقيقه|بدل كده|غيرتها?|غيرها ل|خليها|خليه|لا مش كده|مش كده|مش دي|مش ده|تعديل ?:?|عدل ?:?|بالعكس)(?=$|[ ,.!:])[ ,.!:]*/
// A bare "لا" needs a pause after it. "لا تضغط" forbids, it does not correct.
const NO_THEN = /^لا ?[,.!]+ ?(?=\S)/

export function arabicCorrection(text) {
  if (!hasArabic(text) || withdrawnArabic(text) || declinedArabic(text)) return undefined
  const f = folded(text)
  const match = CORRECTION.exec(f.text) ?? NO_THEN.exec(f.text)
  if (!match) return undefined
  const rest = f.source.slice(f.at[match[0].length]).trim()
  if (!rest) return ''
  // "خليها الأزرق" is itself the edit, so keep the verb.
  return /خليها|خليه|غيرها|بدل كده/.test(match[0]) ? f.source.trim() : rest
}

const NEW_TASK = /^(?:مهم[ةه]\s+جديد[ةه]|طلب\s+جديد|سيبك\s+من\s+(?:ده|دي|اللي\s+فات)\s+و)\s*[:،,.]?\s*(.+)$/u

export function arabicNewTask(text) {
  return hasArabic(text) ? NEW_TASK.exec(text.trim())?.[1]?.trim() : undefined
}

const APPEND = /^(?:و?كمان|وبعدين|وبعد كد[ةه]|وبعدها|و?ضيف(?: عليها| عليه)?|بالإضاف[ةه] (?:ل|إلى) ?(?:كد[ةه]|ذلك))\s*[:،,.]?\s+(.+)$/u

export function arabicAddition(text) {
  return hasArabic(text) ? APPEND.exec(text.trim())?.[1]?.trim() : undefined
}

// Offline mode has no model to plan several steps, so split them here.
export function canonicalSequence(text) {
  if (!hasArabic(text)) return null
  const quoted = /["“«][^"”»]*["”»]/g
  const spans = [...text.matchAll(quoted)].map((m) => [m.index, m.index + m[0].length])
  const parts = []
  let start = 0
  for (const match of text.matchAll(/\s*[؛;]\s*|\s*[،,]?\s+(?:وبعدين|بعدين|وبعد\s+كد[ةه]|بعد\s+كد[ةه]|ثم)\s+/gu)) {
    if (spans.some(([from, to]) => match.index > from && match.index < to)) continue
    parts.push(text.slice(start, match.index))
    start = match.index + match[0].length
  }
  parts.push(text.slice(start))
  const commands = parts.filter((part) => part.trim()).map((part) => canonicalCommand(part, { offline: true }))
  return commands.length && commands.every(Boolean) ? commands.join('; ') : null
}

const QUESTION_WHY = /^(?:ليه|لماذا|لما وقفت|اشرح)/
const QUESTION_SCREEN = /(?:شايف|ظاهر|الشاشه|باين)/
const QUESTION_STATUS = /^(?:وصلت (?:ل ?فين|فين)|عملت ايه|خلصت|بتعمل ايه|فاضل (?:كام|ايه|قد ايه)|ايه (?:الاخبار|الوضع|اللي حصل)|وصلنا فين|ماذا فعلت|هل انتهيت|لسه فاضل)/
const QUESTION_WORD = /^(?:هل|ايه|ازاي|فين|امتي|كام|مين|كيف|ماذا|اين|متي|كم|من هو|انهي|اي )/

export function arabicQuestion(text) {
  if (!hasArabic(text)) return undefined
  const s = mask(normalizeArabic(text)).replace(/^(?:استني|لحظه|طيب|طب)[ ,.!]*/, '').replace(/[.! ]+$/, '')
  const asked = /[?]$/.test(s)
  const polite = POLITE_START.test(s)
  const q = s.replace(/[? ]+$/, '')
  if (QUESTION_WHY.test(q)) return 'why'
  if (QUESTION_STATUS.test(q)) return 'status'
  if ((asked || QUESTION_WORD.test(q)) && QUESTION_SCREEN.test(q)) return 'screen'
  if ((asked && !polite) || QUESTION_WORD.test(q)) return 'clarify'
  if (/^(?:اه|ايوه|ايوا|نعم|تمام|ماشي|اوك|اوكي|حاضر|ممكن)$/.test(q)) return 'clarify'
}

// The recognizer cut the sentence at a hesitation: wait for the rest.
export function unfinishedArabic(text) {
  if (!hasArabic(text)) return false
  const s = normalizeArabic(text)
  return /[,…]$|\.\.\.$/.test(s) ||
    /(?:^| )(?:و|ثم|بعدين|وبعدين|بعد كده|وبعد كده|علي|في|من|الي|عن|اللي|باسم|اسمه|اسمها|عشان|علشان|يعني|لو|اذا)$/.test(s) ||
    /^(?:(?:لو سمحت|من فضلك|ممكن|عايزك|عاوزك)|افتح|افتحلي|دوس|اضغط|اكتب|ابعت|شغل|دور|ابحث|حدد|هات|روح|انقل|انسخ)$/.test(s)
}

const DONE_CLAIM = /^(?:تم|تمت|لقد تم|خلصت|انتهيت|عملت|فتحت|ضغطت|دست|كتبت|حفظت|اخترت|غيرت|قفلت|سحبت)(?= |$|[.!,])/
const IMPERATIVE = /^(?:دوس|اضغط|انقر|افتح|اقفل|اغلق|اكتب|اختار|اختر|حدد|غير|بدل|احفظ|سيف|اسحب|انقل|شغل|اطفي|كبر|صغر|امسح|احذف)(?:لي)?(?= |$)/

// "Done" with no action behind it must be challenged in Arabic too.
export function claimsArabicAction(goal, answer) {
  if (!hasArabic(goal) || !hasArabic(answer) || /[?؟]/.test(goal)) return false
  return IMPERATIVE.test(request(goal).text) && DONE_CLAIM.test(normalizeArabic(answer))
}
