// Every sentence of the new interface, in plain Egyptian Arabic. Natta speaks as a woman.
import { t } from '../language.mjs'
import { engineArabic, errorCode } from './engine-ar.mjs'

export const PROVIDER = {
  google: { name: 'جوجل', full: 'Google AI Studio', about: 'ليه رصيد مجاني كل يوم. ابدأ بيه.', page: 'aistudio.google.com', starts: 'المفتاح بيبدأ بـ AIza' },
  deepseek: { name: 'ديب سيك', full: 'DeepSeek', about: 'رخيص جدًا وسريع. محتاج شحن رصيد بسيط.', page: 'platform.deepseek.com', starts: 'المفتاح بيبدأ بـ sk-' },
  openrouter: { name: 'أوبن راوتر', full: 'OpenRouter', about: 'هو اللي بيختار النموذج المناسب لوحده.', page: 'openrouter.ai', starts: 'المفتاح بيبدأ بـ sk-or-' },
}

// Why a model did not answer. `who` is the provider, when it is known.
const REASON = {
  'no-key': () => 'محتاجة مفتاح واحد على الأقل. افتح نطّة وحط مفتاح جوجل.',
  key: (who) => `مفتاح ${who} مش صحيح. انسخه تاني كامل وحطه.`,
  'blocked-key': (who) => `المفتاح ده مقفول على خدمات تانية. اعمل مفتاح جديد من موقع ${who}.`,
  disabled: (who) => `الخدمة مش مفعّلة في حساب ${who}. اعمل مفتاح جديد من موقعهم.`,
  region: (who) => `${who} رافض المكان اللي بتدخل منه. لو فاتح VPN اقفله وجرّب تاني.`,
  credit: (who) => `رصيد ${who} خلص.`,
  offline: () => 'مش قادرة أوصل للنت. راجع الاتصال.',
  'quota-day': (who) => `حد ${who} المجاني لليوم خلص. بيرجع بكرة.`,
  'not-free': (who) => `النماذج دي مش مجانية على مفتاح ${who}.`,
  quota: (who) => `طلبات كتير ورا بعض على ${who}. استنى دقيقة.`,
  denied: (who) => `${who} رفض الطلب.`,
  busy: (who) => `${who} زحمة دلوقتي.`,
  slow: (who) => `${who} بطيء دلوقتي.`,
}
export const reason = (code, provider) => (REASON[code] ?? REASON.busy)(PROVIDER[provider]?.name ?? 'المزود')

/** The state of one key, as a short badge and a sentence. */
export function keyState({ connected, checking, checked, state, ms }, provider) {
  if (!connected) return { tone: 'none', badge: 'مش مربوط', text: PROVIDER[provider].about }
  if (checking) return { tone: 'wait', badge: 'بجرّبه…', text: 'لحظة واحدة، بتأكد إنه شغال.' }
  const code = state === 'unknown' ? checked?.code ?? 'unknown' : state
  if (code === 'ok') return { tone: 'good', badge: 'شغال', text: ms || checked?.ms ? `رد في ${((ms ?? checked.ms) / 1000).toFixed(1)} ثانية.` : 'جاهز.' }
  if (code === 'unknown') return { tone: 'good', badge: 'محفوظ', text: 'هستخدمه أول ما تطلب حاجة.' }
  if (['key', 'blocked-key', 'disabled'].includes(code)) return { tone: 'bad', badge: 'مش شغال', text: reason(code, provider) }
  // The key itself is right. It stays connected and is used again as soon as it can.
  const later = ['busy', 'slow', 'quota', 'invalid', 'empty', 'length', 'gone', 'blocked', 'refused', 'denied', 'lost'].includes(code)
  return { tone: 'warn', badge: later ? 'مربوط · زحمة' : 'محتاج انتباه', text: later ? `المفتاح سليم، بس ${PROVIDER[provider].name} زحمة دلوقتي. هستخدمه أول ما يهدى.` : reason(code, provider) }
}

const HAN = /\p{Script=Han}/u
/** Text from the task engine. Whatever happens, nobody ever sees Chinese or a raw code here. */
export function engineText(text, { fromModel = false } = {}) {
  const raw = String(text ?? '').trim()
  if (!raw) return ''
  const code = /^natta:([\w-]+)$/.exec(raw)?.[1]
  if (code) return code === 'no-key' ? REASON['no-key']() : code === 'offline' ? REASON.offline() : ['key', 'credit', 'region'].includes(code) ? `${reason(code).replace('المزود', 'النموذج')} شوف صفحة المفاتيح.` : 'النماذج كلها زحمة دلوقتي. استنى شوية وقولي تاني.'
  if (fromModel && !HAN.test(raw)) return raw
  const mine = engineArabic(raw)
  if (mine) return mine
  const done = t(raw)
  return HAN.test(done) ? `حصلت حاجة مش متوقعة. قولي الطلب تاني. (رمز ${errorCode(raw)})` : done
}

const KEY = { enter: 'إنتر', escape: 'خروج', tab: 'تاب', space: 'المسافة', backspace: 'المسح', delete: 'المسح', 'primary+a': 'تحديد الكل', 'primary+c': 'نسخ', 'primary+v': 'لصق', 'primary+s': 'حفظ', 'primary+f': 'البحث', 'primary+w': 'قفل التاب', 'primary+t': 'تاب جديد' }
const NOW = {
  'Shut down the computer': 'بقفل الجهاز…', 'Restart the computer': 'بعمل ريستارت…', 'Put the computer to sleep': 'بنيّم الجهاز…', 'Hibernate the computer': 'بنيّم الجهاز…', 'Sign out of the computer': 'بسجّل خروج…', 'Lock the screen': 'بقفل الشاشة…',
  'Turn the volume up': 'بعلّي الصوت…', 'Turn the volume down': 'بوطّي الصوت…', 'Mute the sound': 'بكتم الصوت…', 'Unmute the sound': 'برجّع الصوت…', 'Turn the brightness up': 'بعلّي الإضاءة…', 'Turn the brightness down': 'بوطّي الإضاءة…',
  'Close the window': 'بقفلها…', 'Minimise the window': 'بصغّرها…', 'Enlarge the window': 'بكبّرها…', 'Bring the window back': 'برجّعها…', 'Close the tab': 'بقفل التاب…',
  Copy: 'بنسخ…', Cut: 'بقص…', Paste: 'بلصق…', Save: 'بحفظ…', 'Press Enter': 'بدوس إنتر…', 'Press Escape': 'بدوس خروج…', 'Press the space bar': 'بدوس مسافة…', 'Refresh the page': 'بحدّث الصفحة…', 'Go back': 'برجع لورا…', 'Go forward': 'بروح لقدام…', Print: 'بفتح الطباعة…', 'Make the text larger': 'بكبّر الكلام…', 'Make the text smaller': 'بصغّر الكلام…', 'Open a new tab': 'بفتح تاب جديد…',
  'Take a screenshot': 'بصوّر الشاشة…', 'Show the desktop': 'بوريك سطح المكتب…', '正在打开网址': 'بفتح الموقع…', '正在核对目标…': 'بتأكد من المكان…',
}
const site = (text) => text.replace(/https?:\/\/(?:www\.)?([^/\s]+)\S*/g, '$1')
const short = (text, limit = 26) => ([...text].length > limit ? [...text].slice(0, limit).join('') + '…' : text)
/** What she is doing right now, said the way a person would say it. */
const PROGRAM = /^(打开|切换)应用：(.+)$/
export function workText(raw) {
  const text = String(raw ?? '')
  if (NOW[text]) return NOW[text]
  const program = PROGRAM.exec(text)
  if (program) return `${program[1] === '打开' ? 'بفتح' : 'بروح على'} ${short(program[2])}…`
  const opened = /^Open · (.+)$/.exec(text)
  if (opened) return `بفتح ${short(site(opened[1]))}…`
  const closed = /^Close · (.+)$/.exec(text)
  if (closed) return `بقفل ${short(closed[1])}…`
  const typed = /^输入 “([\s\S]*)”$/.exec(text)
  if (typed) return `بكتب «${short(typed[1], 22)}»`
  const pressed = /^按下 (\S+)/.exec(text)
  if (pressed) return KEY[pressed[1]] ? `بدوس ${KEY[pressed[1]]}…` : 'بدوس على الكيبورد…'
  const clicked = /^(?:点击|双击|右击)(?: \([^)]*\))?(?: · (.+))?$/.exec(text)
  if (clicked) return clicked[1] ? `بدوس على «${short(clicked[1], 22)}»` : 'بدوس في المكان المطلوب…'
  if (/滚动$/.test(text)) return text.startsWith('向上') ? 'بطلع لفوق…' : 'بنزل لتحت…'
  if (/^拖动/.test(text)) return 'بسحبها لمكانها…'
  const other = engineText(text)
  return other ? short(site(other), 40) : 'بشتغل عليها…'
}

const POWER = { 'Shut down the computer': ['أقفل الجهاز؟', 'هيقفل'], 'Restart the computer': ['أعمل ريستارت؟', 'هيعمل ريستارت'], 'Put the computer to sleep': ['أنيّم الجهاز؟', 'هينام'], 'Hibernate the computer': ['أنيّم الجهاز؟', 'هينام'], 'Sign out of the computer': ['أسجّل خروج؟', 'هيخرج من حسابك'] }
/** The question she asks before a step that needs a yes. */
export function askText(task) {
  // The engine has no description for opening a program, only the reason why it asks.
  const raw = String(task.text && task.text !== 'undefined' ? task.text : task.review ?? '')
  const reasonText = engineText(task.review)
  if (task.message) return { title: 'أبعتها؟', text: '', why: '', yes: 'أيوه، ابعتيها' }
  if (POWER[raw]) return { title: POWER[raw][0], text: task.until ? `${POWER[raw][1]} لوحده بعد {n}. لو مش عايز قول «لأ».` : reasonText || 'احفظ شغلك الأول.', why: '', yes: 'دلوقتي' }
  const program = PROGRAM.exec(raw)
  if (program) return { title: program[1] === '打开' ? 'أفتح ده؟' : 'أروح على ده؟', text: program[2], why: '', yes: program[1] === '打开' ? 'أيوه، افتحيه' : 'أيوه، روحي' }
  const opened = /^Open · (.+)$/.exec(raw)
  if (opened) return { title: 'أفتح ده؟', text: site(opened[1]), why: reasonText === raw ? '' : reasonText, yes: 'أيوه، افتحيه' }
  const typed = /^输入 “([\s\S]*)”$/.exec(raw)
  if (typed) return { title: 'أكتب ده؟', text: typed[1], why: reasonText, yes: 'أيوه، اكتبيه' }
  const clicked = /^(?:点击|双击|右击)(?: \([^)]*\))?(?: · (.+))?$/.exec(raw)
  if (clicked) return { title: 'أدوس هنا؟', text: clicked[1] ? `على «${clicked[1]}»` : reasonText || 'في المكان اللي متعلّم على الشاشة.', why: clicked[1] ? reasonText : '', yes: 'أيوه، دوسي' }
  return { title: 'أعملها؟', text: engineText(raw), why: reasonText, yes: 'أيوه، اعمليها' }
}
export const secondsText = (n) => (n <= 1 ? 'ثانية' : n === 2 ? 'ثانيتين' : n < 11 ? `${n} ثواني` : `${n} ثانية`)

/** What she says at the end. Short, always. */
export function doneText(task) {
  const text = engineText(task.text, task)
  return !text || /^(?:تم|خلصت|اتعملت|Done)\.?$/.test(text) ? 'تمام، خلصت.' : text
}

export const NOTE = {
  lost: 'مسمعتش كويس. قول تاني؟',
  'need-key': 'الطلب ده محتاج مفتاح جوجل أو غيره. قول «يا نطة افتحي المفاتيح» وحطه هناك.',
  'mic-off': 'قفلت المايك. دوس على المايك هنا عشان أسمعك تاني.',
  closed: 'تمام، قفلته.',
  here: 'أنا هنا.',
  queued: 'تمام، هعملها بعد ما أخلص.',
}

export const NOTE_TITLE = { 'need-key': 'محتاجة مفتاح', 'mic-off': 'قفلت المايك' }

export const MIC = {
  starting: 'بفتح المايك…',
  on: 'المايك مفتوح',
  off: 'المايك مقفول',
  blocked: 'ويندوز مانع المايك عني.',
  missing: 'مفيش مايك متوصل.',
  busy: 'برنامج تاني ماسك المايك.',
  silent: 'المايك مفتوح بس مفيش صوت واصل.',
}

export const TRY = ['افتحي يوتيوب', 'وطي الصوت للنص', 'خدي سكرين شوت', 'الساعة كام؟', 'دوري على سعر الدهب في جوجل', 'افتحي الواتساب', 'اقفلي الجهاز بعد ساعة', 'افتحي النوت باد واكتبي قايمة طلبات']

export const ago = (at, now = Date.now()) => {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'دلوقتي'
  if (minutes === 1) return 'من دقيقة'
  if (minutes === 2) return 'من دقيقتين'
  if (minutes < 11) return `من ${minutes} دقايق`
  if (minutes < 60) return `من ${minutes} دقيقة`
  const hours = Math.floor(minutes / 60)
  return hours === 1 ? 'من ساعة' : hours === 2 ? 'من ساعتين' : hours < 11 ? `من ${hours} ساعات` : hours < 24 ? `من ${hours} ساعة` : 'من يوم أو أكتر'
}
