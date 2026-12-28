// The app window: say something, connect keys, choose the microphone, a few settings. No lists of
// models, no technical words, and nothing here ever needs a scroll bar.
import { ago, doneText, engineText, keyState, MIC, PROVIDER, TRY } from './copy.mjs'
import { ICONS } from './icons.mjs'
import { mountOrb } from './orb.mjs'
import { readKey } from '../../src/keys.mjs'

const bridge = window.natta
const MARGIN = 26
const app = document.getElementById('app')
const make = (tag, className = '', props = {}, ...children) => {
  const { data, ...rest } = props
  const node = Object.assign(document.createElement(tag), rest)
  if (className) node.className = className
  Object.assign(node.dataset, data)
  node.append(...children.filter((child) => child !== null && child !== undefined))
  return node
}
const icon = (name) => Object.assign(document.createElement('span'), { innerHTML: ICONS[name] })
const button = (text, name, className, onclick) => make('button', 'button ' + className, { type: 'button', onclick }, name ? icon(name) : null, make('span', '', { textContent: text }))
const setText = (node, text) => {
  if (node.textContent !== text) node.textContent = text
}
let view = null
let page = 'home'
let asked = false

// ---- frame ---------------------------------------------------------------------------------------
const behind = make('div', 'behind')
const pages = {}
const tabs = {}
const PAGES = { home: ['البداية', 'home'], keys: ['المفاتيح', 'key'], mic: ['المايك', 'mic'], settings: ['الإعدادات', 'gear'] }
for (const [name, [text, picture]] of Object.entries(PAGES)) {
  tabs[name] = make('button', 'tab', { type: 'button', role: 'tab', onclick: () => go(name) }, icon(picture), make('span', '', { textContent: text }))
  pages[name] = make('section', 'page', { role: 'tabpanel', data: { page: name } })
  pages[name].setAttribute('aria-label', text)
}
const keyBadge = make('i', 'badge')
tabs.keys.append(keyBadge)
const foot = make('div', 'foot')
const updateButton = make('button', 'update', { type: 'button', hidden: true, onclick: () => bridge.call('apply-update') })
const brand = make('div', 'brand', {}, icon('logo'), 'نطّة')
const windowButtons = make('div', 'window', {},
  make('button', 'shut', { type: 'button', title: 'اقفل', innerHTML: ICONS.close, onclick: () => bridge.call('close') }),
  make('button', '', { type: 'button', title: 'صغّر', innerHTML: ICONS.minimize, onclick: () => bridge.call('minimize') }))
app.append(behind, make('div', 'tint'), make('div', 'aurora'), make('nav', 'rail', {}, brand, ...Object.values(tabs), make('div', 'space'), updateButton, foot),
  make('main', 'pages', {}, make('div', 'top'), windowButtons, ...Object.values(pages)), make('div', 'edge'))

function go(name) {
  page = PAGES[name] ? name : 'home'
  for (const key of Object.keys(PAGES)) {
    pages[key].dataset.open = key === page ? 'yes' : 'no'
    tabs[key].setAttribute('aria-selected', String(key === page))
  }
  orb.run(page === 'home' && !document.hidden)
}

// ---- home ----------------------------------------------------------------------------------------
const canvas = make('canvas')
const orbBox = make('div', 'orb', {}, canvas)
const orb = mountOrb(canvas)
orbBox.classList.toggle('plain', !orb.works)
canvas.hidden = !orb.works
const headline = make('h1', '', { textContent: 'قول «يا نطة»' })
const state = make('p', 'state', {}, make('i'), make('span'))
const askInput = make('input', '', { type: 'text', maxLength: 2500, autocomplete: 'off', spellcheck: false, placeholder: 'أو اكتب طلبك هنا', dir: 'rtl', oninput: () => (askSend.disabled = !askInput.value.trim()) })
askInput.setAttribute('aria-label', 'اكتب طلبك')
const askSend = make('button', '', { type: 'submit', title: 'ابعت', disabled: true, innerHTML: ICONS.send })
const askForm = make('form', 'ask', {
  onsubmit: (event) => {
    event.preventDefault()
    const text = askInput.value.trim()
    if (!text) return
    askInput.value = ''
    askSend.disabled = true
    void bridge.call('submit', text)
  },
}, askInput, askSend)
const chips = make('div', 'chips', {}, ...TRY.slice(0, 4).map((text) => make('button', '', { type: 'button', textContent: text, onclick: () => bridge.call('submit', text) })))
const callout = make('div', 'panel callout', { hidden: true }, make('p', '', {}, make('b', '', { textContent: 'فاضل خطوة واحدة' }), 'فتح البرامج والمواقع والصوت شغالين من دلوقتي. عشان أعمل أي حاجة تانية، حط مفتاح واحد مجاني من جوجل.'), button('حط المفتاح', 'key', 'main', () => go('keys')))
const recentList = make('ul')
const recent = make('div', 'panel recent', {}, recentList)
pages.home.append(make('div', 'hero', {}, orbBox, headline, state, askForm, chips), callout, recent)

function renderHome() {
  const { mic, ears, voice, task } = view
  const heard = mic.on && mic.state === 'on' && ears === 'ready'
  const working = ['thinking', 'running'].includes(task.phase)
  setText(headline, voice === 'awake' ? 'سامعاك…' : voice === 'understanding' ? 'بفهم كلامك…' : working ? 'بشتغل عليها…' : 'قول «يا نطة»')
  orb.wake(voice !== 'idle' || working)
  state.dataset.tone = heard ? 'good' : mic.on && ['starting', 'on'].includes(mic.state) ? 'warn' : 'bad'
  setText(state.lastChild, ears === 'missing' ? 'ملفات السمع ناقصة. ثبّت نطّة تاني.' : heard ? 'المايك مفتوح، وبسمعك في أي وقت' : mic.on && mic.state === 'on' ? 'بصحّي السمع…' : MIC[mic.on ? mic.state : 'off'])
  const connected = Object.values(view.keys.list).some((key) => key.connected)
  callout.hidden = connected
  const items = view.history.slice(0, connected ? 2 : 1)
  recent.hidden = !items.length
  recentList.replaceChildren(...items.map((item) => {
    const mark = make('i')
    mark.innerHTML = { done: ICONS.done, failed: ICONS.warn, stopped: ICONS.stop }[item.status] ?? ''
    const answer = item.status === 'working' ? 'بشتغل عليها…' : item.status === 'stopped' ? 'وقفت' : item.status === 'done' ? doneText({ text: item.answer }) : engineText(item.answer)
    return make('li', '', { data: { status: item.status } }, mark, make('b', '', { textContent: item.text, dir: 'auto' }), make('time', '', { textContent: ago(item.at) }), make('small', '', { textContent: answer, title: answer, dir: 'auto' }))
  }))
}

// ---- keys ----------------------------------------------------------------------------------------
const cards = {}
const keysBox = make('div', 'keys')
const keysNote = make('p', 'fine')
pages.keys.append(make('h1', '', { textContent: 'المفاتيح' }), make('p', 'lead', { textContent: 'جوجل لوحده كفاية. وكل ما تربط أكتر تبقى أسرع وأقوى: لو واحد خلص رصيده، التاني بيرد مكانه في ثانيتها. النموذج بيتحدد لوحده.' }), keysBox, keysNote)
for (const provider of Object.keys(PROVIDER)) {
  const { name, full, page: address, starts } = PROVIDER[provider]
  const tag = make('span', 'tag')
  const text = make('p')
  const problem = make('p', 'problem', { hidden: true })
  const input = make('input', '', { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: `الصق مفتاح ${name} هنا`, maxLength: 600 })
  input.setAttribute('aria-label', `مفتاح ${name}`)
  const box = make('div', 'secret', {}, input)
  const hint = make('span', 'hintkey')
  const get = button('هات المفتاح', 'out', '', () => bridge.call('key-page', provider))
  get.title = address
  const save = button('احفظ', 'done', 'main', () => submit())
  const again = button('جرّبه تاني', 'again', '', () => bridge.call('check-key', provider))
  const change = button('غيّره', null, 'quiet', () => {
    card.editing = true
    renderKeys()
    input.focus()
  })
  const remove = button('شيله', 'trash', 'quiet', () => bridge.call('remove-key', provider))
  const row = make('div', 'keyrow', {}, box, hint, get, save, again, change, remove)
  const node = make('article', 'panel keycard', { data: { key: provider } }, make('span', 'glyph', { textContent: full[0], data: { of: provider } }), make('h2', '', {}, name, make('small', '', { textContent: full })), tag, text, problem, row)
  keysBox.append(node)
  const card = (cards[provider] = { tag, text, problem, input, box, hint, get, save, again, change, remove, editing: false })

  async function submit() {
    const pasted = input.value
    const read = readKey(pasted)
    if (!pasted.trim()) return input.focus()
    if (read.other) return fail(`ده مفتاح ${read.other}. الخدمات اللي بشتغل بيها هي اللي قدامك هنا.`)
    if (!read.key) return fail(`ده مش شكل مفتاح. ${starts}.`)
    save.disabled = true
    const placed = await bridge.call('set-key', { provider, key: pasted })
    save.disabled = false
    if (placed?.error) return fail(placed.error === 'other' ? `ده مفتاح ${placed.other}.` : `ده مش شكل مفتاح. ${starts}.`)
    input.value = ''
    card.editing = false
    problem.hidden = true
    // Pasted under the wrong name: it went where it belongs, so say so.
    if (placed && placed.provider !== provider) fail(`ده مفتاح ${PROVIDER[placed.provider].name}، فحطيته في مكانه.`, true)
    renderKeys()
  }
  function fail(message, soft = false) {
    problem.textContent = message
    problem.style.setProperty('color', soft ? 'var(--blue)' : 'var(--coral)', 'important')
    problem.hidden = false
    renderKeys()
  }
  // Pasting is enough. Nobody has to look for a button.
  input.addEventListener('paste', () => setTimeout(() => readKey(input.value).key && void submit()))
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') return void submit()
    if (event.key !== 'Escape' || !card.editing) return
    // Changed their mind: the old key stays.
    input.value = ''
    card.editing = false
    problem.hidden = true
    renderKeys()
  })
  input.addEventListener('input', () => {
    problem.hidden = true
    renderKeys()
  })
}
function renderKeys() {
  const { list, canPersist, unreadable } = view.keys
  for (const [provider, card] of Object.entries(cards)) {
    const key = list[provider]
    const { tone, badge, text } = keyState(key, provider)
    const typing = !key.connected || card.editing
    card.tag.dataset.tone = tone
    setText(card.tag, badge)
    setText(card.text, text)
    // What went wrong takes the place of the ordinary sentence, so nothing moves.
    card.text.hidden = !card.problem.hidden
    card.box.hidden = !typing
    card.save.hidden = !typing || !card.input.value.trim()
    card.get.hidden = !typing || !card.save.hidden
    card.hint.hidden = card.change.hidden = card.remove.hidden = typing
    card.again.hidden = typing || key.checking || tone === 'good'
    setText(card.hint, key.hint ?? '')
  }
  setText(keysNote, unreadable ? 'مقدرتش أقرا المفاتيح المحفوظة. حطها تاني لو سمحت.' : canPersist ? 'المفاتيح متشفرة على جهازك ده بس، ومحدش بيشوفها غير الموقع صاحب المفتاح.' : 'الجهاز ده مش بيسمح بحفظ المفاتيح متشفرة، فهتفضل شغالة لحد ما تقفل نطّة.')
}

// ---- microphone and settings ---------------------------------------------------------------------
function choice(title, note, name) {
  const node = make('button', 'choice', { type: 'button', role: 'switch', data: { setting: name }, onclick: () => bridge.call('settings', { [name]: node.getAttribute('aria-checked') !== 'true' }) },
    make('div', '', {}, make('b', '', { textContent: title }), make('small', '', { textContent: note })), make('span', 'switch'))
  node.update = () => node.setAttribute('aria-checked', String(view.settings[name]))
  return node
}
function pick(title, options, name) {
  const node = make('div', 'pick', { role: 'radiogroup', data: { setting: name } }, make('b', '', { textContent: title }))
  let last = ''
  node.update = () => {
    const list = typeof options === 'function' ? options() : options
    const now = JSON.stringify([list, view.settings[name]])
    if (now === last) return
    last = now
    node.replaceChildren(node.firstChild, ...list.map(({ value, text, note }) => make('button', 'option', { type: 'button', role: 'radio', ariaChecked: String(view.settings[name] === value), onclick: () => bridge.call('settings', { [name]: value }) },
      make('span', '', { textContent: text }))), make('p', 'about', { textContent: list.find(({ value }) => value === view.settings[name])?.note ?? '' }))
  }
  return node
}
const micButton = make('button', '', { type: 'button', onclick: () => bridge.call('mic', !view.settings.mic) })
const micTitle = make('b')
const micText = make('p')
const bars = Array.from({ length: 32 }, () => make('i'))
const meter = make('div', 'panel meter', {}, micButton, make('div', '', {}, micTitle, micText, make('div', 'levels', {}, ...bars)))
const allow = make('div', 'keyrow', {}, button('افتح إذن المايك في ويندوز', 'out', 'main', () => bridge.call('mic-privacy')))
const needName = choice('ردّي بس لما أقول «يا نطة»', 'لو قفلتها هترد على أي أمر واضح تسمعه، حتى لو مش ليها.', 'needName')
const cloud = choice('اسمعي الجملة تاني بنموذج أدق', 'بعد ما تناديني، ببعت تسجيل الجملة دي بس لجوجل أو أوبن راوتر عشان أفهمها صح. أي كلام تاني في الأوضة مش بيخرج من جهازك.', 'cloud')
const device = pick('أنهي مايك؟', () => [{ value: '', text: 'أحسن واحد لوحدي', note: view.mic.label }, ...view.mic.devices.slice(0, 6).map(({ id, label }) => ({ value: id, text: label || 'مايك', note: 'هستخدمه طول ما هو متوصل.' }))], 'device')
pages.mic.append(make('h1', '', { textContent: 'المايك' }), make('p', 'lead', { textContent: 'مفتوح على طول، من أول ما الجهاز يفتح. اللي بيتقال في الأوضة بيتسمع على جهازك ده بس، ومش بيتسجل.' }), meter, allow, make('div', 'panel group', {}, needName, cloud, device))

const atLogin = choice('افتحي مع الجهاز', 'الشريط بس اللي بيظهر. النافذة دي مش بتفتح لوحدها أبدًا.', 'atLogin')
const hide = choice('اختفي وقت الألعاب والأفلام', 'لما برنامج يملا الشاشة كلها. لسه بسمعك، وأول ما تناديني أظهر.', 'hideInFullscreen')
const openPages = choice('افتحي صفحات أحسن الاختيارات', 'لما أقارن لك بين حاجات، بفتح صفحة الأحسن واتنين معاه في المتصفح.', 'openPages')
const policy = pick('أسألك إمتى قبل ما أعمل حاجة؟', [
  { value: 'turbo', text: 'في الخطير بس', note: 'اللي بتطلبه بعمله على طول. بسأل «متأكد؟» في الدفع، والمسح النهائي، وتثبيت البرامج، وكلمات السر، وترد عليا بصوتك.' },
  { value: 'smart', text: 'أكتر شوية', note: 'الحاجات الخطيرة، وكمان لما مبقاش متأكدة من الزرار.' },
  { value: 'always', text: 'قبل كل خطوة', note: 'هستنى موافقتك على كل ضغطة وكل كلمة.' },
], 'policy')
const updateText = make('small')
const updateCheck = button('دوّر على جديد', 'again', '', () => bridge.call('check-update'))
const quitButton = button('اقفل نطّة خالص', null, 'quiet', () => bridge.call('quit'))
const updateRow = make('div', 'choice', {}, make('div', '', {}, make('b', '', { textContent: 'التحديثات' }), updateText), updateCheck)
const quitRow = make('div', 'choice', {}, make('div', '', {}, make('b', '', { textContent: 'قفل البرنامج' }), make('small', '', { textContent: 'لو قفلت النافذة دي بس، أنا بفضل فوق وبسمعك.' })), quitButton)
const reportButton = make('button', 'link', { type: 'button', textContent: 'انسخ تقرير المشكلة', title: 'مفيهوش مفاتيحك ولا طلباتك', onclick: async () => {
  await bridge.call('copy-report')
  reportButton.textContent = 'اتنسخ. الصقه للي بيساعدك'
  setTimeout(() => (reportButton.textContent = 'انسخ تقرير المشكلة'), 4000)
} })
const legal = make('p', 'legal', {}, 'نطّة برنامج مفتوح المصدر برخصة Apache 2.0، مبني على open-skydive.', make('br'), make('span', '', { textContent: 'Powered by Moonshine AI', dir: 'ltr' }), ' · ', reportButton)
pages.settings.append(make('h1', '', { textContent: 'الإعدادات' }), make('div', 'panel group', {}, atLogin, hide, openPages, policy, updateRow, quitRow), legal)

function renderMic() {
  const { mic, settings, ears } = view
  meter.dataset.on = String(settings.mic)
  const picture = settings.mic ? ICONS.mic : ICONS.micOff
  if (micButton.dataset.on !== String(settings.mic)) {
    micButton.dataset.on = String(settings.mic)
    micButton.innerHTML = picture
  }
  micButton.title = settings.mic ? 'اقفل المايك' : 'افتح المايك'
  setText(micTitle, ears === 'missing' ? 'ملفات السمع ناقصة' : mic.on && mic.state === 'on' && ears === 'starting' ? 'بصحّي السمع…' : MIC[mic.on ? mic.state : 'off'])
  setText(micText, mic.on ? mic.label || (mic.state === 'missing' ? 'وصّل مايك وأنا هشوفه لوحدي.' : '') : 'مش بسمع أي حاجة دلوقتي.')
  allow.hidden = !(mic.on && ['blocked', 'silent'].includes(mic.state) && view.platform === 'win32')
  for (const node of [needName, cloud, device]) node.update()
}
function renderSettings() {
  for (const node of [atLogin, hide, openPages, policy]) node.update()
  const { update } = view
  const phase = update?.phase
  const words = {
    checking: 'بدوّر على نسخة جديدة…', downloading: `بنزّل النسخة الجديدة… ${Math.round(update?.progress ?? 0)}%`, available: `فيه نسخة جديدة: ${update?.latestVersion ?? ''}.`, ready: `النسخة ${update?.latestVersion ?? ''} جاهزة.`,
    restarting: 'بحدّث نفسي وراجعة…', 'up-to-date': `عندك أحدث نسخة، ${view.version}.`, error: 'مقدرتش أدوّر دلوقتي. جرّب بعد شوية.',
  }
  const undone = update?.lastUpgrade?.status === 'rolled-back' && ['idle', 'up-to-date', undefined].includes(phase)
  setText(updateText, undone ? `التحديث لـ ${update.lastUpgrade.toVersion} مكملش. دوس «دوّر على جديد» وجرّب تاني.` : words[phase] ?? `عندك النسخة ${view.version}، وبدوّر على الجديد لوحدي.`)
  const busy = ['checking', 'downloading', 'restarting'].includes(phase)
  updateCheck.hidden = ['available', 'ready'].includes(phase)
  updateCheck.disabled = busy
  updateButton.hidden = !['available', 'ready', 'downloading', 'restarting'].includes(phase)
  updateButton.disabled = busy
  setText(updateButton, phase === 'downloading' ? words.downloading : phase === 'restarting' ? words.restarting : 'فيه نسخة جديدة. حدّث دلوقتي')
  setText(foot, 'نسخة ' + view.version)
}

function render() {
  if (!view) return
  const keys = Object.entries(view.keys.list).map(([provider, key]) => ({ ...key, ...keyState(key, provider) }))
  keyBadge.hidden = keys.some(({ connected }) => connected) && !keys.some(({ tone }) => tone === 'bad')
  renderHome()
  renderKeys()
  renderMic()
  renderSettings()
}

// ---- glass ---------------------------------------------------------------------------------------
let glass = null
function place(bounds) {
  if (!bounds) return
  const zoom = bounds.zoom ?? 1
  app.style.zoom = zoom
  if (!glass) return
  // The picture is as big as the screen and stays still while the window moves over it.
  behind.style.backgroundSize = `${glass.width / zoom}px ${glass.height / zoom}px`
  behind.style.backgroundPosition = `${(glass.x - bounds.x) / zoom - MARGIN + 40}px ${(glass.y - bounds.y) / zoom - MARGIN + 40}px`
}
function frost(next, bounds) {
  if (next?.image) {
    glass = next
    behind.style.backgroundImage = `url(${next.image})`
  }
  document.body.dataset.glass = glass ? 'yes' : 'no'
  place(bounds)
}

let smooth = 0
const loudness = new Array(bars.length).fill(0)
function hear(value) {
  const loud = Math.min(1, Math.max(0, (20 * Math.log10(value + 1e-5) + 50) / 34))
  smooth = Math.max(loud, smooth * 0.7)
  orb.level(loud)
  if (page !== 'mic') return
  loudness.push(loud)
  loudness.shift()
  bars.forEach((bar, i) => bar.style.setProperty('--h', loudness[i].toFixed(2)))
  meter.style.setProperty('--level', smooth.toFixed(2))
}

bridge.on((op, value) => {
  if (op === 'state') {
    view = value
    render()
  } else if (op === 'level') hear(value)
  else if (op === 'moved') place(value)
  else if (op === 'open') {
    asked = true
    frost(value.glass, value.bounds)
    go(value.page)
    document.body.dataset.ready = 'yes'
    if (value.page === 'keys' && view && !view.keys.list.google.connected) cards.google.input.focus({ preventScroll: true })
  }
})
document.addEventListener('visibilitychange', () => orb.run(page === 'home' && !document.hidden))
window.addEventListener('keydown', (event) => event.key === 'Escape' && document.activeElement?.tagName !== 'INPUT' && bridge.call('close'))
window.addEventListener('contextmenu', (event) => event.target.tagName !== 'INPUT' && event.preventDefault())
setInterval(() => view && !document.hidden && renderHome(), 30_000)

const first = await bridge.call('ready')
view = first
if (!glass) frost(first.glass, first.bounds)
render()
// The page somebody asked for may already be open.
if (!asked) go('home')
await document.fonts.ready
document.body.dataset.ready = 'yes'
