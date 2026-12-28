// Whole-computer commands: power, sound, brightness, screenshots, folders, settings,
// starting with the computer. Pure parsing and wording. desktop/system-control.mjs runs them.
//
// The entire utterance must match. "افتح صفحة عن قفل الجهاز" is not a request to shut down,
// and a prohibition ("متقفليش الجهاز") never reaches this file as a command.

import { arabicAppNames, arabicNumber, commandText, hasArabic, normalizeArabic } from './arabic.mjs'

export const POWER_OPS = Object.freeze(['shutdown', 'restart', 'sleep', 'hibernate', 'logout'])
const powerOps = new Set(POWER_OPS)
// Unsaved work can be lost only by these.
export const DISRUPTIVE_OPS = Object.freeze(['shutdown', 'restart', 'logout'])
const LEVEL_OPS = new Set(['volume-set', 'brightness-set'])
export const FOLDERS = Object.freeze(['downloads', 'documents', 'desktop', 'pictures', 'music', 'videos', 'home', 'trash'])
export const WINDOW_OPS = Object.freeze(['window-close', 'window-minimize', 'window-maximize', 'window-restore', 'tab-close', 'app-close'])
export const SETTINGS_PAGES = Object.freeze([
  'home', 'wifi', 'bluetooth', 'display', 'sound', 'apps', 'update', 'power', 'language', 'time', 'printers', 'storage', 'background', 'accounts', 'mouse',
])
// What a model may ask for. Everything here still passes the approval gate.
export const MODEL_SYSTEM_OPS = Object.freeze([
  'volume-up', 'volume-down', 'volume-set', 'mute', 'unmute', 'play-pause', 'next-track', 'previous-track',
  'brightness-up', 'brightness-down', 'brightness-set', 'screenshot', 'show-desktop', 'folder', 'settings',
  'window-close', 'window-minimize', 'window-maximize', 'tab-close', 'app-close',
  'lock', 'sleep', 'hibernate', 'logout', 'shutdown', 'restart',
])
// Keys for the program in front. Only the person asks for them this way; a model has its own steps.
export const PRESSES = Object.freeze(['copy', 'cut', 'paste', 'save', 'enter', 'escape', 'space', 'refresh', 'back', 'forward', 'print', 'zoom-in', 'zoom-out', 'new-tab'])
const LOCAL_ONLY_OPS = ['press', 'window-restore', 'cancel-power', 'autostart-on', 'autostart-off', 'battery', 'clock', 'date']
const allOps = new Set([...MODEL_SYSTEM_OPS, ...LOCAL_ONLY_OPS])

export const isPowerOp = (op) => powerOps.has(op)
export const MAX_POWER_DELAY_MS = 24 * 60 * 60 * 1000

// Validate a command from any source. Unknown operations and values never get through.
export function systemCommand(input, { model = false } = {}) {
  const op = input?.op
  if (typeof op !== 'string' || !(model ? MODEL_SYSTEM_OPS.includes(op) : allOps.has(op))) throw Error('动作格式无效')
  const command = { op }
  if (LEVEL_OPS.has(op)) {
    if (!Number.isFinite(input.value) || input.value < 0 || input.value > 100) throw Error('动作坐标或数值超出范围')
    command.value = Math.round(input.value)
  }
  if (op === 'folder') {
    if (!FOLDERS.includes(input.folder)) throw Error('动作格式无效')
    command.folder = input.folder
  }
  if (op === 'settings') {
    const page = input.page ?? 'home'
    if (!SETTINGS_PAGES.includes(page)) throw Error('动作格式无效')
    command.page = page
  }
  if (op === 'press') {
    if (!PRESSES.includes(input.press)) throw Error('动作格式无效')
    command.press = input.press
  }
  if (op === 'app-close') {
    const app = typeof input.app === 'string' ? input.app.trim() : ''
    if (!app || app.length > 80 || /[\u0000-\u001f\u007f/\\]/.test(app)) throw Error('动作格式无效')
    command.app = app
  }
  // Only a person can schedule a shutdown. A model asks for one now or not at all.
  if (!model && powerOps.has(op) && input.delayMs != null) {
    if (!Number.isFinite(input.delayMs) || input.delayMs < 1000 || input.delayMs > MAX_POWER_DELAY_MS)
      throw Error('Choose a delay between one second and 24 hours.')
    command.delayMs = Math.round(input.delayMs)
  }
  return command
}

const OP_NAMES = {
  shutdown: 'Shut down the computer', restart: 'Restart the computer', sleep: 'Put the computer to sleep',
  hibernate: 'Hibernate the computer', logout: 'Sign out of the computer', lock: 'Lock the computer',
  'cancel-power': 'Cancel the scheduled shutdown', 'volume-up': 'Turn the volume up', 'volume-down': 'Turn the volume down',
  mute: 'Mute the sound', unmute: 'Unmute the sound', 'play-pause': 'Play or pause', 'next-track': 'Next track',
  'previous-track': 'Previous track', 'brightness-up': 'Turn the brightness up', 'brightness-down': 'Turn the brightness down',
  screenshot: 'Take a screenshot', 'show-desktop': 'Show the desktop', 'autostart-on': 'Start Natta with the computer',
  'autostart-off': 'Stop starting Natta with the computer', 'window-close': 'Close the window', 'window-minimize': 'Minimise the window',
  'window-maximize': 'Enlarge the window', 'window-restore': 'Bring the window back', 'tab-close': 'Close the tab', battery: 'Check the battery', clock: 'Tell the time', date: 'Tell the date',
}
const FOLDER_NAMES = {
  downloads: 'Open the Downloads folder', documents: 'Open the Documents folder', desktop: 'Open the Desktop folder', pictures: 'Open the Pictures folder',
  music: 'Open the Music folder', videos: 'Open the Videos folder', home: 'Open the home folder', trash: 'Open the Recycle Bin',
}
const PRESS_NAMES = {
  copy: 'Copy', cut: 'Cut', paste: 'Paste', save: 'Save', enter: 'Press Enter', escape: 'Press Escape', space: 'Press the space bar', refresh: 'Refresh the page', back: 'Go back', forward: 'Go forward',
  print: 'Print', 'zoom-in': 'Make the text larger', 'zoom-out': 'Make the text smaller', 'new-tab': 'Open a new tab',
}
export function describeSystem(command) {
  if (command.op === 'press') return PRESS_NAMES[command.press]
  if (command.op === 'folder') return FOLDER_NAMES[command.folder]
  if (command.op === 'settings') return 'Open the computer settings'
  if (command.op === 'app-close') return 'Close · ' + command.app
  if (command.op === 'volume-set') return `Set the volume to ${command.value}%`
  if (command.op === 'brightness-set') return `Set the brightness to ${command.value}%`
  return OP_NAMES[command.op]
}

// ---------------------------------------------------------------------------
// Arabic
// ---------------------------------------------------------------------------

const DEVICE = '(?:ال)?(?:جهاز|كمبيوتر|كومبيوتر|لابتوب|لاب توب|لاب|بي سي|حاسوب|ويندوز|pc)(?: (?:بتاعي|ده|دا|كله|خالص))?'
const FOR_DEVICE = `(?:لل|ل ?ال|ل)(?:جهاز|كمبيوتر|كومبيوتر|لابتوب|لاب توب|لاب|بي سي|حاسوب|ويندوز)(?: (?:بتاعي|ده|دا))?`
const RESTART = '(?:ريستارت|ري ستارت|رستارت|اعاده تشغيل|restart|ريبوت)'
const SOUND = '(?:ال)?(?:صوت|فوليوم|volume)(?: شويه)?'
const LIGHT = '(?:ال)?(?:اضاءه|سطوع|نور الشاشه|اضاءه الشاشه|سطوع الشاشه|برايتنس)(?: شويه)?'
const SELF = '(?:مع|اول ما|لما|عند|كل ما|في) ?'
const SHOW = '(?:افتح|افتحلي|وريني|اعرض|هات|هاتلي|روح علي|ادخل علي|خش علي)'
const ME = '(?:نطه|البرنامج|نفسك|انت|انتي|انتا)'
const THIS = '(?: (?:ده|دا|دي|اللي (?:مفتوح|مفتوحه|قدامي|قدامك|فاتح|فاتحه|علي الشاشه)))'
const WINDOW = '(?:ال)?(?:نافذه|شباك|ويندو|window)'
const PROGRAM = '(?:ال)?(?:برنامج|تطبيق|لعبه|فيلم|فيديو)'
const SHUT = '(?:اقفل|قفل|اغلق|سكر)'
const PART = '(?: (?:ده|دا|دي|(?:ال)?(?:كلام|نص|تحديد|حته|جزء)(?: (?:ده|دا|دي))?))'
const PUSH = '(?:دوس|اضغط|اعمل|انقر)(?: ?علي)? (?:زرار |زر )?(?:ال)?'

const ARABIC = [
  [`(?:اقفل|قفل|اطفي|طفي|سكر|اغلق|اعمل شات ?داون ل?|شات ?داون) ?(?:ل )?${DEVICE}`, 'shutdown'],
  [`(?:اعمل |اعمله |اعملي )?(?:شات ?داون|ايقاف تشغيل|shutdown)(?: ${FOR_DEVICE}| ${DEVICE})?`, 'shutdown'],
  [`اوقف تشغيل ${DEVICE}`, 'shutdown'],
  [`(?:اعمل |اعمله |اعملها |اعمللي |اعمل له )?${RESTART}(?: ${FOR_DEVICE}| ${DEVICE})?`, 'restart'],
  [`(?:رستر|ريستر|رستارت|اعد تشغيل|اعيد تشغيل|عيد تشغيل) ${DEVICE}`, 'restart'],
  [`(?:اقفل|اطفي|طفي) ${DEVICE} و(?:افتحه|شغله|افتحيه|شغليه)(?: تاني| من تاني| من جديد)?`, 'restart'],
  [`(?:نيم|خلي|حط) ${DEVICE}(?: (?:ينام|في وضع السكون|سليب))?|(?:اعمل )?(?:سليب|وضع السكون|sleep)(?: ${FOR_DEVICE}| ${DEVICE})?`, 'sleep'],
  [`(?:اعمل )?(?:هايبرنيت|سبات|اسبات)(?: ${FOR_DEVICE}| ${DEVICE})?`, 'hibernate'],
  [`(?:اعمل )?(?:تسجيل (?:ال)?خروج|سجل خروج|لوج اوت|logout|log out)(?: من (?:${DEVICE}|الويندوز|الحساب))?`, 'logout'],
  ['(?:اقفل|قفل|لوك) (?:ال)?شاشه|(?:اعمل )?(?:لوك|lock)(?: للشاشه| للجهاز)?|(?:اقفل|قفل) (?:ال)?(?:جهاز|شاشه) (?:بالباسورد|بكلمه السر|بالباس)', 'lock'],
  ['(?:الغي|وقف|بلاش|سيبك من) (?:ال)?(?:قفل|شات ?داون|ايقاف التشغيل|ريستارت|اعاده التشغيل|المؤقت|تايمر القفل)(?: الجهاز| المجدول)?', 'cancel-power'],
  [`(?:علي|ارفع|زود|كبر)(?: ل?ي)? ${SOUND}`, 'volume-up'],
  [`(?:وطي|اخفض|قلل|نزل|هدي) ${SOUND}`, 'volume-down'],
  [`(?:اكتم|اسكت|اقفل|اطفي|كتم|ميوت|mute) ${SOUND}|(?:اعمل )?(?:ميوت|mute)`, 'mute'],
  [`(?:افتح|شغل|رجع|الغي كتم|فك كتم|شيل كتم) ${SOUND}`, 'unmute'],
  [`(?:خلي|حط|ظبط|اضبط|علي|وطي|ارفع|اخفض) ${SOUND} (?:علي |ل |لحد |ل)?(?<level>[\\p{L}\\d ]{1,16}?) ?(?:%|في الميه|بالميه|في المايه)?`, 'volume-set'],
  [`(?:خلي|حط|ظبط|اضبط|علي|وطي|ارفع|اخفض) ${LIGHT} (?:علي |ل |لحد |ل)?(?<level>[\\p{L}\\d ]{1,16}?) ?(?:%|في الميه|بالميه|في المايه)?`, 'brightness-set'],
  [`(?:علي|ارفع|زود|كبر) ${LIGHT}`, 'brightness-up'],
  [`(?:وطي|اخفض|قلل|نزل|هدي) ${LIGHT}`, 'brightness-down'],
  ['(?:شغل|كمل|وقف|ايقاف|بوز|وقف موقتا) (?:ال)?(?:اغنيه|موسيقي|فيديو|ميوزك|مزيكا|اغاني)', 'play-pause'],
  ['(?:هات|شغل|حط)? ?(?:ال)?(?:اغنيه|تراك|مقطع) (?:التاليه|اللي بعدها|الجايه|اللي بعد كده|التالي|اللي بعده)', 'next-track'],
  ['(?:هات|شغل|رجع|حط)? ?(?:ال)?(?:اغنيه|تراك|مقطع) (?:السابقه|اللي قبلها|اللي فاتت|السابق|اللي قبله)', 'previous-track'],
  ['(?:خد|اعمل|التقط|صور|هات)(?:لي)? ?(?:(?:ال)?سكرين ?شوت|لقطه(?: شاشه)?|صوره (?:لل|ل ?ال)?شاشه|(?:ال)?شاشه|screenshot)(?: (?:لل|ل ?ال)شاشه)?', 'screenshot'],
  ['(?:وريني|اظهر|اعرض|روح علي|ارجع ل?) ?(?:سطح المكتب|الديسكتوب|ديسكتوب)|(?:صغر|نزل|اخفي) (?:كل )?(?:النوافذ|الشبابيك|البرامج|كل حاجه)(?: كلها)?', 'show-desktop'],
  [`(?:البطاريه|الشحن) (?:كام|فيها كام|فاضل كام|عامله ايه)|(?:فاضل كام في |كام في )(?:البطاريه|الشحن)|نسبه (?:البطاريه|الشحن)(?: كام)?`, 'battery'],
  ['(?:الساعه|الوقت) (?:كام|كم)(?: دلوقتي| الان)?|كم الساعه(?: الان)?', 'clock'],
  ['(?:النهارده|اليوم) (?:كام|ايه|يوم ايه|كام في الشهر)|(?:تاريخ (?:النهارده|اليوم)|التاريخ)(?: (?:ايه|كام|النهارده))?|ايه (?:تاريخ النهارده|التاريخ)', 'date'],
  [`(?:افتح|اشتغل|شغل|تفتح|تشتغل|ابدا|قوم)(?: ${ME})?(?: لوحدك)? ${SELF}(?:${DEVICE}|الويندوز)(?: (?:ي|ت)?(?:فتح|يفتح|يشتغل|يقوم|يبدا))?`, 'autostart-on'],
  [`(?:افتح|اشتغل|شغل|تفتح|تشتغل|ابدا)(?: ${ME})?(?: لوحدك)? (?:مع|عند) (?:بدايه|فتح|تشغيل|بدء) (?:تشغيل )?(?:${DEVICE}|الويندوز)`, 'autostart-on'],
  [`(?:م(?:ا ?)?ت(?:فتح|شتغل|بدا)ي?ش|لا ت(?:فتح|عمل|شتغل|بدا)ي?|بطل ت(?:فتح|شتغل)ي?)(?: ${ME})?(?: لوحدك)? (?:${SELF}|مع (?:بدايه|فتح|تشغيل) )(?:${DEVICE}|الويندوز)(?: (?:ي|ت)?(?:فتح|يفتح|يشتغل|يقوم))?`, 'autostart-off'],
  [`(?:انسخ|كوبي|اعمل (?:كوبي|نسخ))${PART}?`, { op: 'press', press: 'copy' }],
  [`(?:قص|كات|اعمل (?:كات|قص))${PART}?`, { op: 'press', press: 'cut' }],
  [`(?:الصق|لزق|بيست|اعمل (?:بيست|لصق))${PART}?(?: هنا)?`, { op: 'press', press: 'paste' }],
  [`(?:احفظ|سيف|اعمل (?:سيف|حفظ))(?:${PART}| (?:ال)?(?:ملف|شغل|تغييرات|تعديلات))?`, { op: 'press', press: 'save' }],
  [`${PUSH}(?:انتر|enter|ادخال)`, { op: 'press', press: 'enter' }],
  [`${PUSH}(?:اسكيب|ايسكيب|esc|escape)`, { op: 'press', press: 'escape' }],
  [`${PUSH}(?:مسافه|سبيس|space)`, { op: 'press', press: 'space' }],
  ['(?:اعمل )?(?:ريفرش|رفرش|ريلود|refresh)(?: (?:لل|ل ?ال)?صفحه)?|(?:حدث|اعد تحميل|عيد تحميل) (?:ال)?صفحه(?: (?:دي|تاني))?', { op: 'press', press: 'refresh' }],
  ['(?:ارجع|رجعني|رجعيني|رجع) (?:لورا|ورا|خطوه لورا|(?:لل|ل ?ال)صفحه (?:اللي (?:قبلها|فاتت|قبل كده)|السابقه))', { op: 'press', press: 'back' }],
  ['(?:روح|اطلع) (?:لقدام|قدام|(?:لل|ل ?ال)صفحه (?:اللي بعدها|التاليه))', { op: 'press', press: 'forward' }],
  [`اطبع(?:${PART}| (?:ال)?(?:صفحه|ملف|ورقه))?`, { op: 'press', press: 'print' }],
  ['(?:كبر|زود) (?:ال)?(?:خط|كلام|زوم|صفحه)(?: شويه)?|(?:اعمل )?زوم ان', { op: 'press', press: 'zoom-in' }],
  ['(?:صغر|قلل) (?:ال)?(?:خط|كلام|زوم|صفحه)(?: شويه)?|(?:اعمل )?زوم اوت', { op: 'press', press: 'zoom-out' }],
  ['(?:افتح |اعمل |هات )?(?:تاب|تبويب|صفحه) (?:جديد|جديده)', { op: 'press', press: 'new-tab' }],
  [`${SHUT} (?:(?:ال)?(?:تاب|تابه|صفحه|تبويب|موقع)|علامه التبويب)${THIS}?`, 'tab-close'],
  [`(?:${SHUT}|شيل) (?:${WINDOW}${THIS}?|${PROGRAM}${THIS}|اللي (?:مفتوح|قدامي|قدامك))`, 'window-close'],
  [`(?:صغر|نزل|اخفي) ${WINDOW}${THIS}?|صغر (?:${PROGRAM}${THIS}?|(?:ال)?شاشه)`, 'window-minimize'],
  [`(?:كبر|وسع|افرد) (?:${WINDOW}${THIS}?|${PROGRAM}${THIS}?|(?:ال)?شاشه)|(?:خلي|حط) (?:${WINDOW}|${PROGRAM})${THIS}? (?:ملو|مالي|ماليه|علي|تملا|يملا) (?:ال)?شاشه(?: كلها)?`, 'window-maximize'],
  [`(?:رجع|ارجع) ${WINDOW}${THIS}?(?: (?:تاني|زي الاول|زي ما كانت|لحجمها))?`, 'window-restore'],
  [`${SHOW} (?:فولدر |مجلد |ملف )?(?:ال)?(?:تنزيلات|داونلودز|داون لودز|دونلودز|التحميلات|تحميلات|downloads)`, { op: 'folder', folder: 'downloads' }],
  [`${SHOW} (?:فولدر |مجلد )?(?:ال)?(?:مستندات|دوكيومنتس|documents)`, { op: 'folder', folder: 'documents' }],
  [`${SHOW} (?:فولدر |مجلد )(?:ال)?(?:صور|pictures)`, { op: 'folder', folder: 'pictures' }],
  [`${SHOW} (?:فولدر |مجلد )(?:ال)?(?:اغاني|موسيقي|music)`, { op: 'folder', folder: 'music' }],
  [`${SHOW} (?:فولدر |مجلد )(?:ال)?(?:فيديوهات|فيديو|videos)`, { op: 'folder', folder: 'videos' }],
  [`${SHOW} (?:فولدر |مجلد )(?:سطح المكتب|الديسكتوب)`, { op: 'folder', folder: 'desktop' }],
  [`${SHOW} (?:سله المحذوفات|السله|سله المهملات|الريسيكل بن|ريسايكل بن)`, { op: 'folder', folder: 'trash' }],
  [`${SHOW} (?:(?:ال)?اعدادات |ضبط |سيتنج )?(?:ال)?(?:واي فاي|وايفاي|wifi|wi-fi|شبكه|نت)`, { op: 'settings', page: 'wifi' }, 'settings-word'],
  [`${SHOW} (?:(?:ال)?اعدادات |ضبط )?(?:ال)?(?:بلوتوث|bluetooth)`, { op: 'settings', page: 'bluetooth' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:شاشه|عرض)`, { op: 'settings', page: 'display' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?صوت`, { op: 'settings', page: 'sound' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:تحديث|تحديثات|ابديت|ويندوز ابديت)`, { op: 'settings', page: 'update' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:بطاريه|طاقه)`, { op: 'settings', page: 'power' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:لغه|لغات|كيبورد)`, { op: 'settings', page: 'language' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:وقت|ساعه|تاريخ)`, { op: 'settings', page: 'time' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:طابعه|طابعات|برنتر)`, { op: 'settings', page: 'printers' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:خلفيه|الخلفيه|شكل)`, { op: 'settings', page: 'background' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:ماوس|فاره)`, { op: 'settings', page: 'mouse' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:ال)?(?:تخزين|مساحه|هارد)`, { op: 'settings', page: 'storage' }],
  [`${SHOW} (?:ال)?(?:اعدادات|ضبط) (?:${DEVICE}|الويندوز)|${SHOW} (?:ال)?(?:اعدادات|ضبط|سيتنج)`, { op: 'settings', page: 'home' }],
].map(([source, target]) => [new RegExp(`^(?:${source})$`, 'u'), target])

// "بعد نص ساعة", "بعد 10 دقايق", "بعد ساعتين"
const UNIT_MS = { second: 1000, minute: 60_000, hour: 3_600_000 }
const DELAY = /^(?<before>.+?)? ?(?:كمان|بعد) (?<amount>.{1,24}?)$/u
export function arabicDuration(text) {
  const s = normalizeArabic(text)
  const fixed = {
    'نص ساعه': 30, 'نصف ساعه': 30, 'ربع ساعه': 15, 'تلت ساعه': 20, 'ثلث ساعه': 20, ساعه: 60, 'ساعه ونص': 90, 'ساعه ونصف': 90, 'ساعه وربع': 75,
    ساعتين: 120, دقيقه: 1, دقيقتين: 2,
  }
  if (Object.hasOwn(fixed, s)) return fixed[s] * UNIT_MS.minute
  const match = /^(.+?) ?(ثانيه|ثواني|ثوان|دقيقه|دقايق|دقيقة|ساعه|ساعات)$/u.exec(s)
  if (!match) return undefined
  const n = arabicNumber(match[1])
  if (!n) return undefined
  return n * UNIT_MS[/^ث/.test(match[2]) ? 'second' : /^د/.test(match[2]) ? 'minute' : 'hour']
}

const SHUT_APP = new RegExp(`^${SHUT} (?:(?:ال)?(?:برنامج|تطبيق|لعبه) )?(?<app>[\\p{L}\\d][\\p{L}\\d .+-]{1,40})$`, 'u')
/** The program named in "اقفلي كروم" or "close Steam", as it was said. Not checked against anything. */
export function closingApp(text) {
  if (typeof text !== 'string' || text.length > 80) return null
  if (hasArabic(text)) return SHUT_APP.exec(commandText(text))?.groups.app ?? null
  return /^(?:please )?(?:close|quit|exit) (?:the )?([\p{L}\d][\p{L}\d .+-]{1,40}?)(?: please)?[.!]?$/iu.exec(text.trim())?.[1] ?? null
}

function arabicSystem(text) {
  const s = commandText(text)
  if (!s) return null
  // "الساعة كام؟" is a real command with a question mark, so questions are not refused here.
  for (const [pattern, target] of ARABIC) {
    const match = pattern.exec(s)
    if (!match) continue
    if (typeof target === 'object') return { ...target }
    if (LEVEL_OPS.has(target)) {
      const word = match.groups.level.trim()
      const value = /^(?:الاخر|اخر|الاخر خالص|اعلي حاجه|ماكس|full)$/.test(word) ? 100
        : /^(?:النص|نص|نصف|النصف)$/.test(word) ? 50 : /^(?:ميه|مايه|مئه)$/.test(word) ? 100 : arabicNumber(word)
      if (value === undefined || value > 100) continue
      return { op: target, value }
    }
    return { op: target }
  }
  const [app] = arabicAppNames(closingApp(text) ?? '')
  if (app) return { op: 'app-close', app }
  const later = DELAY.exec(s)
  if (later?.groups.before) {
    const command = arabicSystem(later.groups.before)
    const delayMs = arabicDuration(later.groups.amount)
    if (command && isPowerOp(command.op) && !command.delayMs && delayMs >= 1000 && delayMs <= MAX_POWER_DELAY_MS) return { ...command, delayMs }
  }
  return null
}

// ---------------------------------------------------------------------------
// English
// ---------------------------------------------------------------------------

const PC = '(?:(?:the|my|this) )?(?:computer|pc|laptop|machine|mac|system)'
const ENGLISH = [
  [`(?:shut ?down|turn off|power off)(?: ${PC})?`, 'shutdown', (s) => s !== 'turn off'],
  [`(?:restart|reboot)(?: ${PC})?`, 'restart'],
  [`(?:put ${PC} to sleep|sleep ${PC})`, 'sleep'],
  [`hibernate(?: ${PC})?`, 'hibernate'],
  [`(?:log ?out|sign ?out)(?: of (?:${PC}|windows))`, 'logout'],
  [`lock (?:${PC}|(?:the )?screen)`, 'lock'],
  ['cancel (?:the )?(?:scheduled )?(?:shut ?down|restart)', 'cancel-power'],
  ['(?:turn (?:the )?volume up|turn up the volume|volume up)', 'volume-up'],
  ['(?:turn (?:the )?volume down|turn down the volume|volume down)', 'volume-down'],
  ['set (?:the )?volume to (?<level>\\d{1,3}) ?%?', 'volume-set'],
  ['mute(?: (?:the )?(?:sound|volume|computer|pc))?', 'mute'],
  ['unmute(?: (?:the )?(?:sound|volume|computer|pc))?', 'unmute'],
  ['(?:turn (?:the )?brightness up|brightness up)', 'brightness-up'],
  ['(?:turn (?:the )?brightness down|brightness down)', 'brightness-down'],
  ['set (?:the )?brightness to (?<level>\\d{1,3}) ?%?', 'brightness-set'],
  ['take a screenshot', 'screenshot'],
  ['close (?:the |this )?window', 'window-close'],
  ['close (?:the |this )?tab', 'tab-close'],
  ['minimi[sz]e (?:the |this )?window', 'window-minimize'],
  ['maximi[sz]e (?:the |this )?window', 'window-maximize'],
  ['restore (?:the |this )?window', 'window-restore'],
  ['(?:show (?:the )?desktop|minimi[sz]e all(?: windows)?)', 'show-desktop'],
  ['next (?:track|song)', 'next-track'],
  ['previous (?:track|song)', 'previous-track'],
  [`(?:start|open|launch) (?:natta |yourself )?(?:with|when) ${PC}(?: starts| turns on)?`, 'autostart-on'],
  [`(?:do not|don't|stop) (?:start|open|launch|starting|opening)(?: natta| yourself)? (?:with|when) ${PC}(?: starts)?`, 'autostart-off'],
  ['open (?:the |my )?downloads(?: folder)?', { op: 'folder', folder: 'downloads' }],
  ['open (?:the |my )?documents(?: folder)?', { op: 'folder', folder: 'documents' }],
  ['open (?:the )?recycle bin', { op: 'folder', folder: 'trash' }],
  ['open (?:the )?(?:wi-?fi|network) settings', { op: 'settings', page: 'wifi' }],
  ['open (?:the )?bluetooth settings', { op: 'settings', page: 'bluetooth' }],
].map(([source, target, check]) => [new RegExp(`^(?:please )?(?:${source})(?: please)?$`), target, check])
const ENGLISH_DELAY = /^(.+?) (?:in|after) (?:(\d{1,4}|an?|half an) )(second|minute|min|hour)s?$/

function englishSystem(text) {
  const s = text.trim().toLowerCase().replace(/[’]/g, "'").replace(/[.!?]+$/, '').replace(/\s+/g, ' ')
  for (const [pattern, target, check] of ENGLISH) {
    const match = pattern.exec(s)
    if (!match || (check && !check(s))) continue
    if (typeof target === 'object') return { ...target }
    if (LEVEL_OPS.has(target)) return Number(match.groups.level) <= 100 ? { op: target, value: Number(match.groups.level) } : null
    return { op: target }
  }
  const later = ENGLISH_DELAY.exec(s)
  if (!later) return null
  const command = englishSystem(later[1])
  const n = later[2] === 'half an' ? 0.5 : /^an?$/.test(later[2]) ? 1 : Number(later[2])
  const delayMs = n * UNIT_MS[later[3] === 'min' ? 'minute' : later[3]]
  return command && isPowerOp(command.op) && !command.delayMs && delayMs >= 1000 && delayMs <= MAX_POWER_DELAY_MS ? { ...command, delayMs } : null
}

export function parseSystemCommand(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 200) return null
  return hasArabic(text) ? arabicSystem(text) : englishSystem(text)
}
