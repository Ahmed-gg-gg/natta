// The requests Natta understands by herself, as they are usually said. The listener compares
// sounds with this list, so "يا نقفت حي جوجل" still opens Google.
import { arabicNames, hasArabic, normalizeArabic } from './arabic.mjs'

const SAID = {
  'volume-up': ['علي الصوت', 'علي الصوت شوية', 'ارفعي الصوت', 'زودي الصوت'],
  'volume-down': ['وطي الصوت', 'وطي الصوت شوية', 'قللي الصوت', 'نزلي الصوت'],
  mute: ['اكتمي الصوت', 'اقفلي الصوت'],
  unmute: ['افتحي الصوت', 'شغلي الصوت'],
  'brightness-up': ['علي الاضاءة', 'زودي الاضاءة'],
  'brightness-down': ['وطي الاضاءة', 'قللي الاضاءة'],
  screenshot: ['خدي سكرين شوت', 'صوري الشاشة', 'اعملي سكرين شوت'],
  desktop: ['وريني سطح المكتب', 'نزلي كل النوافذ'],
  'play-pause': ['وقفي الفيديو', 'شغلي الفيديو', 'وقفي الاغنية', 'كملي الاغنية'],
  next: ['الاغنية اللي بعدها', 'شغلي الاغنية اللي بعدها'],
  previous: ['الاغنية اللي قبلها'],
  clock: ['الساعة كام', 'الساعة كام دلوقتي'],
  date: ['النهاردة كام', 'النهاردة ايه'],
  battery: ['البطارية كام', 'الشحن كام'],
  downloads: ['افتحي التنزيلات', 'افتحي الداونلودز'],
  wifi: ['افتحي الواي فاي'],
  bluetooth: ['افتحي البلوتوث'],
  'pc-settings': ['افتحي اعدادات الجهاز', 'افتحي الاعدادات'],
  down: ['انزلي تحت', 'انزلي شوية'],
  up: ['اطلعي فوق', 'اطلعي شوية'],
  'new-tab': ['افتحي تاب جديد', 'تاب جديد'],
  copy: ['انسخي', 'انسخي ده', 'اعملي كوبي'],
  paste: ['الصقي', 'الصقي هنا', 'اعملي بيست'],
  save: ['احفظي', 'اعملي سيف'],
  enter: ['دوسي انتر', 'اضغطي انتر'],
  escape: ['دوسي اسكيب'],
  refresh: ['اعملي ريفرش', 'حدثي الصفحة'],
  back: ['ارجعي لورا', 'ارجعي للصفحة اللي قبلها'],
  print: ['اطبعي الصفحة'],
  'zoom-in': ['كبري الخط', 'كبري الكلام'],
  'zoom-out': ['صغري الخط', 'صغري الكلام'],
  'close-window': ['اقفلي النافذة', 'اقفلي الشباك', 'اقفلي البرنامج ده'],
  'close-tab': ['اقفلي التاب', 'اقفلي الصفحة'],
  minimize: ['صغري النافذة', 'نزلي النافذة', 'صغري البرنامج'],
  maximize: ['كبري النافذة', 'كبري الشاشة'],
  restore: ['رجعي النافذة'],
  open: ['افتحي التطبيق', 'افتحي نفسك', 'افتحي البرنامج'],
  settings: ['افتحي اعداداتك', 'افتحي الاعدادات بتاعتك'],
  keys: ['افتحي المفاتيح'],
  'mic-off': ['اقفلي المايك', 'بطلي تسمعي'],
  hide: ['اختفي'],
  write: ['اكتبي ورايا', 'اكتبي اللي هقوله', 'ابدئي كتابة', 'افتحي وورد واكتبي ورايا'],
  can: ['بتعرفي تعملي ايه'],
}
// These lose work or leave the desk. A resemblance is not enough for them.
const CAREFUL = {
  shutdown: ['اقفلي الجهاز', 'اطفي الجهاز', 'اقفلي الكمبيوتر', 'اقفلي اللاب'],
  restart: ['اعملي ريستارت', 'اعملي ريستارت للجهاز', 'ريستارت'],
  sleep: ['نيمي الجهاز', 'خلي الجهاز ينام'],
  lock: ['اقفلي الشاشة'],
  logout: ['اعملي تسجيل خروج'],
}

const LATIN = [['tion', 'شن'], ['ch', 'تش'], ['sh', 'ش'], ['ph', 'ف'], ['ck', 'ك'], ['th', 'ث'], ['oo', 'و'], ['ee', 'ي'], ['ou', 'او'], ['ai', 'ي'],
  ...Object.entries({ a: 'ا', b: 'ب', c: 'ك', d: 'د', e: 'ي', f: 'ف', g: 'ج', h: 'ه', i: 'ي', j: 'ج', k: 'ك', l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'ب', q: 'ك', r: 'ر', s: 'س', t: 'ت', u: 'و', v: 'ف', w: 'و', x: 'كس', y: 'ي', z: 'ز' })]
/** How an Egyptian would roughly write an English program name: Roblox → روبلوكس. */
export function arabicSpelling(name) {
  let rest = String(name).toLowerCase().replace(/[^a-z ]+/g, ' ').trim()
  let out = ''
  while (rest) {
    const [latin, arabic] = LATIN.find(([latin]) => rest.startsWith(latin)) ?? [rest[0], ' ']
    out += arabic
    rest = rest.slice(latin.length)
  }
  return out.replace(/(.)\1+/gu, '$1').replace(/\s+/g, ' ').trim()
}

const VERBS = ['افتحي', 'شغلي']
const SHUT = 'اقفلي'
const cache = new WeakMap()

/** @param {{apps?: {name: string}[]}|null} installed the scanned programs of this computer */
export function phrasesFor(installed) {
  const key = installed?.apps ?? SAID
  const old = cache.get(key)
  if (old) return old
  const list = []
  const add = (means, texts, extra) => texts.forEach((text) => list.push({ text, means, ...extra }))
  for (const [means, texts] of Object.entries(SAID)) add(means, texts)
  for (const [means, texts] of Object.entries(CAREFUL)) add(means, texts, { careful: true })
  const { sites, apps } = arabicNames()
  const opened = (name, means) => add(means, VERBS.map((verb) => `${verb} ${name}`))
  const closed = (name, means) => add(means, [`${SHUT} ${name}`])
  for (const name of sites) opened(name, 'open ' + name.replace(/^ال/, ''))
  const folded = (name) => (hasArabic(name) ? normalizeArabic(name) : String(name).toLowerCase())
  const here = new Set((installed?.apps ?? []).map(({ name }) => folded(name)))
  for (const { name, installed: names } of apps) if (names.some((one) => here.has(one))) {
    opened(name, 'open ' + names[0])
    closed(name, 'close ' + names[0])
  }
  const covered = new Set(apps.flatMap(({ installed: names }) => names))
  for (const { name } of (installed?.apps ?? []).slice(0, 400)) {
    if (covered.has(folded(name))) continue
    if (hasArabic(name)) {
      opened(name, 'open ' + normalizeArabic(name))
      closed(name, 'close ' + normalizeArabic(name))
    }
    else {
      const said = arabicSpelling(name)
      // Two letters sound like everything.
      if (said.replace(/ /g, '').length >= 4) for (const verb of [...VERBS, SHUT]) list.push({ text: `${verb} ${name}`, sound: `${verb} ${said}`, means: (verb === SHUT ? 'close ' : 'open ') + name })
    }
  }
  cache.set(key, list)
  return list
}
