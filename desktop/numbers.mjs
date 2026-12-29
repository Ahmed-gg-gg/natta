// A mouse for the voice: small numbers on everything that can be pressed, and "سبعة" presses it. Where the
// computer cannot tell what there is, the screen is divided into nine parts, and the chosen part again.
import { pauseFor } from './hands.mjs'
import { normalizeArabic } from '../src/arabic.mjs'

const MOST = 120
const CLOSE = 11
const NOTHING = new Set(['text', 'image', 'group', 'pane', 'window', 'document'])
// What a button is called in the program, for what people call it.
const SAME = [
  ['حفظ', 'save', 'احفظ', 'سيف'], ['تمام', 'ok', 'okay', 'موافق', 'اوك', 'اوكي'], ['الغاء', 'cancel', 'كانسل', 'الغي'], ['التالي', 'next', 'نكست', 'اللي بعده'], ['السابق', 'previous', 'back', 'رجوع', 'ارجع', 'باك'], ['ارسال', 'send', 'ابعت', 'سيند', 'submit'],
  ['دخول', 'sign in', 'log in', 'login', 'تسجيل الدخول', 'تسجيل دخول'], ['بحث', 'search', 'سيرش', 'ابحث'], ['قبول', 'accept', 'accept all', 'اقبل', 'موافق على الكل'], ['اغلاق', 'close', 'اقفل', 'كلوز'], ['تحميل', 'download', 'داونلود', 'تنزيل', 'نزل'],
  ['تثبيت', 'install', 'انستول'], ['نعم', 'yes', 'ايوه', 'يس'], ['لا', 'no', 'نو'], ['تحديث', 'refresh', 'reload', 'update', 'ريفرش'], ['لصق', 'paste', 'بيست'], ['نسخ', 'copy', 'كوبي'], ['تشغيل', 'play', 'run', 'start', 'بلاي', 'ابدا', 'ستارت'], ['ايقاف', 'stop', 'pause', 'وقف', 'ستوب', 'بوز'],
  ['متابعه', 'continue', 'كمل', 'كونتينيو', 'استمرار'], ['انهاء', 'finish', 'done', 'خلص', 'تم', 'دن'], ['فتح', 'open', 'افتح', 'اوبن'], ['ملف', 'file', 'فايل'], ['الاعدادات', 'settings', 'اعدادات', 'سيتنجز'], ['مشاركه', 'share', 'شير', 'شارك'], ['حذف', 'delete', 'remove', 'امسح', 'ديليت'],
  ['طباعه', 'print', 'اطبع', 'برنت'], ['جديد', 'new', 'نيو'], ['مزيد', 'more', 'المزيد', 'مور'], ['تخطي', 'skip', 'skip ad', 'skip ads', 'سكيب', 'عدي', 'تخطي الاعلان'], ['اعجاب', 'like', 'لايك'], ['اشتراك', 'subscribe', 'سبسكرايب', 'اشترك'],
]
const plain = (text) => normalizeArabic(String(text ?? '')).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/(^| )ال(?=\p{L}{3})/gu, '$1').replace(/\s+/g, ' ').trim()
const GROUPS = SAME.map((list) => list.map(plain))

/** The control people mean by a word: the same name first, then a name that begins with it. */
export function controlNamed(list, wanted) {
  const said = plain(wanted)
  if (!said) return null
  const words = GROUPS.find((group) => group.includes(said)) ?? [said]
  const usable = list.filter(({ role, name }) => name && !NOTHING.has(role))
  const exact = usable.filter(({ name }) => words.includes(plain(name)))
  if (exact.length) return exact[0]
  const starts = usable.filter(({ name }) => words.some((word) => word.length > 2 && (plain(name) + ' ').startsWith(word + ' ')))
  // Two different things that begin alike: that is for somebody who can look.
  return new Set(starts.map(({ name }) => plain(name))).size === 1 ? starts[0] : null
}
const parts = ({ left, top, right, bottom }) => Array.from({ length: 9 }, (_, i) => {
  const [w, h] = [(right - left) / 3, (bottom - top) / 3]
  const [column, row] = [i % 3, Math.floor(i / 3)]
  return { x: left + w * (column + 0.5), y: top + h * (row + 0.5), box: { left: left + w * column, right: left + w * (column + 1), top: top + h * row, bottom: top + h * (row + 1) } }
})

export function createNumbers({ engine, board, pause = pauseFor, now = Date.now, forMs = 25_000 }) {
  let list = []
  let until = 0
  let depth = 0
  const active = () => list.length > 0 && now() < until
  async function put(next) {
    list = next
    until = now() + forMs
    await board.numbers(list, { ms: forMs })
    return list.length
  }
  function hide() {
    const was = active()
    list = []
    if (was) board.clear()
    return was
  }
  return {
    active, hide,
    has: (n) => active() && n <= list.length,
    async show({ grid = false, signal } = {}) {
      hide()
      depth = 0
      const found = grid ? [] : (await engine.controls(signal)).filter(({ role, x, y }) => !NOTHING.has(role) && x > 0 && x < 1000 && y > 0 && y < 1000)
      const apart = []
      // From the top to the bottom, and nothing on top of another number.
      for (const it of found.sort((a, b) => Math.round(a.y / 14) - Math.round(b.y / 14) || a.x - b.x)) if (apart.length < MOST && !apart.some(({ x, y }) => Math.abs(x - it.x) < CLOSE && Math.abs(y - it.y) < CLOSE)) apart.push(it)
      if (apart.length > 1) return put(apart)
      await put(parts({ left: 0, top: 0, right: 1000, bottom: 1000 }))
      return 0
    },
    /** @returns {Promise<boolean>} true when something was pressed, false when she only went closer */
    async choose({ n, twice = false, right = false }, signal) {
      const chosen = list[n - 1]
      if (!chosen) return false
      if (chosen.box && ++depth < 3) {
        await put(parts(chosen.box))
        return false
      }
      hide()
      await pause(120, signal)
      await engine.clickAt(chosen.x, chosen.y, signal, { ...(right && { button: 'right' }), ...(twice && { times: 2 }) })
      return true
    },
    async press(name, signal) {
      const it = controlNamed(await engine.controls(signal), name)
      if (it) await engine.clickAt(it.x, it.y, signal)
      return Boolean(it)
    },
  }
}
