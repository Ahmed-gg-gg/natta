// "نطة اكتبي ورايا": from then on everything that is said is written into the program in front, until "خلاص كتابة".
// What sounds like an instruction about the text itself is done instead of written.
import { commandText, normalizeArabic } from './arabic.mjs'

const WRITING = '(?:ال)?(?:كتابه|كتابة|املا|املاء|تفريغ)'
const START = new RegExp(`^(?:(?:اكتب|اكتبي|اكتبيلي|اكتبلي) (?:ورا(?:يا|ي|يه)|معايا|بصوتي|(?:كل )?(?:اللي|ال|اي حاجه|كل حاجه|كلام)(?: انا)? ?(?:هقول|بقول|اقول|هاقول)(?:ه|ها|هولك|لك|لكي|هولكي)?|(?:كل )?(?:كلامي|اللي بقوله))|(?:ابدا|ابداي|ابديي|ابدي|شغل|شغلي|افتح|افتحي|اعملي) (?:وضع )?${WRITING}|(?:وضع )${WRITING}|(?:انا )?(?:ه|ها)?ا?مل(?:ي|ا)(?:كي|ك)?(?: (?:عليكي|عليك))|(?:عايز|عاوز|خليني) (?:املي|املا)(?: (?:عليكي|عليك))?)$`)
const STOP = new RegExp(`^(?:نطه )?(?:خلاص|وقف|وقفي|كفايه|بطل|بطلي|خلصت|خلصنا|اقفل|اقفلي|انهي|بس|بلاش)(?: وضع)? ${WRITING}(?: خلاص)?$|^(?:نطه )(?:خلاص|وقف|وقفي|كفايه|بس|خلصت|خلصنا)$|^(?:خلاص|وقفي) يا نطه$`)
const plain = (text) => normalizeArabic(text).replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim()

const TONGUES = [['en', /(?:ال)?(?:انجليزي|انجليزيه|انكليزي|english)/], ['fr', /(?:ال)?(?:فرنساوي|فرنسي|فرنسيه)/], ['de', /(?:ال)?(?:الماني|المانيه)/], ['es', /(?:ال)?(?:اسباني|اسبانيه)/], ['it', /(?:ال)?(?:ايطالي|ايطاليه)/], ['tr', /(?:ال)?(?:تركي|تركيه)/]]
// "اكتبي ورايا بالإنجليزي", "اكتبي ورايا وترجميه إنجليزي"
const INTO = /(?: (?:و ?)?(?:ترجم|ترجمي|ترجميه|ترجمه|ترجمي الكلام|ترجميها))?(?: (?:ل ?|لل ?|الي |ب ?|بال ?))?(?:ال)?(?:انجليزي|انجليزيه|انكليزي|english|فرنساوي|فرنسي|فرنسيه|الماني|المانيه|اسباني|اسبانيه|ايطالي|ايطاليه|تركي|تركيه)(?= |$)/
/** Where the words should go: "word", "powerpoint", "notepad" or the program in front. null: this is something else. */
export function startsWriting(text) {
  const all = plain(text).replace(/^(?:يا )?نطه /, '')
  const to = INTO.test(all) ? TONGUES.find(([, name]) => name.test(all))?.[0] ?? '' : ''
  const said = all.replace(INTO, '').trim()
  const more = to ? { to } : {}
  if (START.test(said) || (!to && START.test(commandText(text)))) return { app: '', ...more }
  // "افتحي وورد واكتبي ورايا", "اكتبي ورايا في الوورد"
  const APP = '(?<app>(?:ال)?(?:وورد|ورد|word|باور ?بوينت|بور ?بوينت|powerpoint|نوت ?باد|المفكره|مفكره|notepad))'
  const opened = new RegExp(`^(?:افتح|افتحي|افتحلي|افتحيلي) (?:برنامج )?${APP} (?:و ?|عشان |علشان )(?<rest>.+)$`).exec(said)
  const inside = new RegExp(`^(?<rest>.+?) (?:في|علي|جوه) (?:ملف |برنامج )?${APP}$`).exec(said)
  const match = opened ?? inside
  if (!match || !START.test(match.groups.rest.trim())) return null
  const app = match.groups.app
  return { app: /باور|بور|power/.test(app) ? 'powerpoint' : /نوت|مفكر|note/.test(app) ? 'notepad' : 'word', ...more }
}
export const stopsWriting = (text) => STOP.test(plain(text))

// Her own name sounds so much like a full stop that, while she writes, it is one.
const MARKS = { نقطه: '.', نطه: '.', فاصله: '،', 'علامه استفهام': '؟', 'علامه تعجب': '!', نقطتين: ':', 'فاصله منقوطه': '؛', شرطه: ' -', 'افتحي قوس': ' (', 'افتح قوس': ' (', 'اقفلي قوس': ')', 'اقفل قوس': ')' }
// [what is said, what is done]. Windows key codes; `held` are kept down.
const DO = [
  [/^(?:سطر جديد|انزلي سطر|انزل سطر|سطر تاني|اللي بعده)$/, { text: '\n' }],
  [/^(?:فقره جديده|فقره تانيه|سيبي سطر|سيب سطر)$/, { text: '\n\n' }],
  [/^(?:امسح|امسحي|شيل|شيلي)(?: (?:ده|دي|اخر جمله|الجمله دي|الجمله|اللي فات|اللي قلته|اخر حاجه))?$/, { undo: 'last' }],
  [/^(?:امسح|امسحي|شيل|شيلي) (?:اخر كلمه|الكلمه دي|كلمه)$/, { keys: [0x08], held: [0x11], drop: 'word' }],
  [/^(?:تراجع|ارجعي|رجعي)$/, { keys: [0x5a], held: [0x11] }],
  [/^(?:احفظ|احفظي)(?: (?:الملف|المستند|العرض))?$/, { keys: [0x53], held: [0x11], say: 'حفظت الملف' }],
  [/^(?:شريحه|سلايد|سلايده|صفحه) (?:جديده|جديد|تانيه|تاني)$|^(?:اللي بعدها|الشريحه اللي بعدها)$/, { slide: true }],
  [/^(?:الخانه اللي بعدها|المربع اللي بعده|انزلي تحت العنوان|تحت العنوان|المحتوي)$/, { next: true }],
  [/^(?:خط عريض|بولد|خليه عريض)$/, { keys: [0x42], held: [0x11] }],
  [/^(?:خط عادي|شيلي العريض)$/, { keys: [0x42], held: [0x11] }],
  [/^(?:كبري|كبر) (?:الخط|الكلام)$/, { keys: [0xdd, 0xdd, 0xdd, 0xdd], held: [0x11] }],
  [/^(?:صغري|صغر) (?:الخط|الكلام)$/, { keys: [0xdb, 0xdb, 0xdb, 0xdb], held: [0x11] }],
  [/^(?:في النص|في الوسط|وسطيه|وسطي الكلام)$/, { keys: [0x45], held: [0x11] }],
  [/^(?:علي اليمين|يمين)$/, { keys: [0x52], held: [0x11] }],
  [/^(?:علي الشمال|شمال)$/, { keys: [0x4c], held: [0x11] }],
  [/^(?:تحته خط|خط تحته|حطي خط تحته|اندر ?لاين)$/, { keys: [0x55], held: [0x11] }],
  [/^(?:مايل|خط مايل|ايتاليك)$/, { keys: [0x49], held: [0x11] }],
  [/^(?:حدد|حددي) (?:الكل|كله|كل حاجه|الكلام كله)$/, { keys: [0x41], held: [0x11] }],
  [/^(?:حدد|حددي) (?:السطر|السطر ده|الجمله)$/, { keys: [0x24], held: [0x10] }],
  [/^(?:حدد|حددي) (?:الكلمه|اخر كلمه)$/, { keys: [0x25], held: [0x11, 0x10] }],
  [/^(?:عنوان|عنوان كبير|خليه عنوان|عنوان رئيسي)$/, { keys: [0x31], held: [0x11, 0x12] }],
  [/^(?:عنوان فرعي|عنوان صغير)$/, { keys: [0x32], held: [0x11, 0x12] }],
  [/^(?:كلام عادي|رجعي الكلام عادي|نص عادي|مش عنوان)$/, { keys: [0x4e], held: [0x11, 0x10] }],
  [/^(?:نقاط|نقط|قايمه نقاط|اعملي نقاط|وقفي النقاط)$/, { keys: [0x4c], held: [0x11, 0x10] }],
  [/^(?:صفحه جديده)$/, { keys: [0x0d], held: [0x11] }],
  [/^(?:انسخ|انسخي)(?: (?:ده|الكلام))?$/, { keys: [0x43], held: [0x11], say: 'نسختها' }],
  [/^(?:الصق|الصقي)(?: (?:ده|الكلام|هنا))?$/, { keys: [0x56], held: [0x11] }],
]

/**
 * One spoken sentence while she is writing.
 * @returns {{stop: true}|{text: string}|{undo: 'last'}|{keys: number[], held: number[], say?: string}|{slide: true}|{next: true}}
 */
export function writes(sentence, { before = '' } = {}) {
  if (stopsWriting(sentence)) return { stop: true }
  const said = plain(sentence)
  for (const [pattern, action] of DO) if (pattern.test(said)) return { ...action }
  if (Object.hasOwn(MARKS, said)) return { text: MARKS[said] }
  let text = String(sentence).replace(/\s+/g, ' ').trim()
  // "... نقطة" at the end of a sentence is the mark and not the word.
  const last = new RegExp(`[ ،,.]+(?<mark>نقطة|نقطه|نطة|نطه|فاصلة|فاصله|علامة استفهام|علامه استفهام|علامة تعجب|علامه تعجب|نقطتين|سطر جديد)[.،,؟!]*$`).exec(text)
  if (last && last.index > 0) {
    const mark = normalizeArabic(last.groups.mark)
    text = text.slice(0, last.index) + (mark === 'سطر جديد' ? '\n' : MARKS[mark])
  }
  if (!text) return { text: '' }
  return { text: (before && !/[\s(]$/.test(before) ? ' ' : '') + text }
}
