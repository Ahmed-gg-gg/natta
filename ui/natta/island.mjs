// The island: a face, a wave that follows the voice, and a card when there is something to say.
import { doneText, engineText, facts, MIC, secondsText } from './copy.mjs'
import { faceOf } from './face.mjs'
import { ICONS } from './icons.mjs'
import { createMic } from './mic.mjs'

const bridge = window.natta
// "لما البطارية توصل ٢٠٪": only a page can read the battery without starting another program.
navigator.getBattery?.().then((battery) => {
  const tell = () => bridge.call('battery', { percent: Math.round(battery.level * 100), charging: battery.charging })
  for (const change of ['levelchange', 'chargingchange']) battery.addEventListener(change, tell)
  tell()
}, () => {})
const WINDOW = 480
const TOP = 8
const WIDTH = { pill: 176, wide: 324, card: 408 }
const BAR = { pill: 38, wide: 48, card: 48 }
const MOST = 440
const BUTTONS_MS = 6000
let askedAt = 0
const root = document.getElementById('island')

const make = (tag, className = '', props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  if (className) node.className = className
  node.append(...children)
  return node
}
const icon = (name) => {
  const span = make('span')
  span.innerHTML = ICONS[name]
  return span
}

const marks = { logo: icon('logo'), done: icon('done'), warn: icon('warn') }
const title = make('span', 'title', { dir: 'auto' })
const step = make('span', 'step', { hidden: true })
const wave = make('span', 'wave', {}, ...Array.from({ length: 5 }, () => make('i')))
wave.setAttribute('aria-hidden', 'true')
const face = make('button', 'face', { type: 'button', onclick: () => toggle() }, make('span', 'mark', {}, ...Object.values(marks)), title, step)
const mic = make('button', 'round mic', { type: 'button', onclick: () => bridge.call('mic', !view?.mic.on) })
const halt = make('button', 'round halt', { type: 'button', title: 'وقّفي', onclick: () => bridge.call('stop') })
halt.innerHTML = ICONS.stop
const close = make('button', 'round', { type: 'button', title: 'اقفلي', onclick: () => dismiss() })
close.innerHTML = ICONS.close
const say = make('p', 'say', { dir: 'auto' })
const why = make('p', 'why', { dir: 'auto' })
const message = make('div', 'message', { dir: 'auto' })
const yes = make('button', 'big yes', { type: 'button', onclick: () => bridge.call('answer', true) }, make('span'))
const no = make('button', 'big', { type: 'button', onclick: () => bridge.call('answer', false) })
const row = make('div', 'row', {}, yes, no)
const input = make('input', '', { type: 'text', maxLength: 2500, autocomplete: 'off', spellcheck: false, placeholder: 'اكتب طلبك…', dir: 'rtl', oninput: () => (send.disabled = !input.value.trim()) })
input.setAttribute('aria-label', 'اكتب طلبك')
const send = make('button', '', { type: 'submit', disabled: true, title: 'ابعت' })
send.innerHTML = ICONS.send
const ask = make('form', 'ask', { onsubmit: (event) => (event.preventDefault(), submit()) }, input, send)
const dot = make('i', 'dot')
const hintText = make('span')
const hint = make('p', 'hint', {}, dot, hintText)
const list = make('ul', 'list')
// The answer of a comparison: the best one large, the others below it, and where it was read.
const best = make('button', 'best', { type: 'button' })
const points = make('ul', 'points')
const others = make('div', 'others')
const sources = make('div', 'sources')
const heard = make('button', 'big yes', { type: 'button', onclick: () => bridge.call('hush') }, make('span', '', { textContent: 'تمام' }))
const card = make('div', 'card', {}, best, say, points, others, sources, message, why, row, heard, ask, list, hint)
const live = make('span', 'live')
live.setAttribute('aria-live', 'polite')
const glass = make('div', 'glass', {}, make('div', 'bar', {}, face, wave, mic, halt, close), card)
const around = make('div', 'ring', { hidden: true })
root.append(make('div', 'aura'), glass, make('div', 'rim'), around, live)

let view = null
let open = false
let speaking = false
let hover = false
let dismissed = null
let shown = null
let level = 0
let glow = 0
let frame = 0
let timer = null
let sent = ''

function toggle() {
  if (!view) return
  if (shown?.size === 'card' && shown.kind !== 'open') return
  setOpen(!open)
}
function setOpen(value) {
  if (open === value) return
  open = value
  dismissed = shown?.key ?? null
  void bridge.call('open', value)
  render()
  if (value) setTimeout(() => input.focus({ preventScroll: true }), 60)
}
function dismiss() {
  dismissed = shown?.key ?? null
  if (open) setOpen(false)
  else render()
}
function submit() {
  const text = input.value.trim()
  if (!text) return
  input.value = ''
  send.disabled = true
  setOpen(false)
  void bridge.call('submit', text)
}

const setText = (node, text) => {
  if (node.textContent !== text) node.textContent = text
}
function render() {
  if (!view) return
  const now = faceOf({ view, open, speaking, dismissed, ...(hover && shown?.result && { now: Math.min(Date.now(), shown.until - 1) }) })
  const before = shown
  shown = now
  root.dataset.kind = now.kind
  root.dataset.size = now.size
  document.documentElement.dataset.colour = view.settings.colour
  if (now.live) root.dataset.live = now.live
  else delete root.dataset.live
  around.hidden = now.live !== 'timer'
  if (now.live === 'timer') around.style.setProperty('--part', now.part.toFixed(4))
  if (title.textContent !== now.title) {
    title.textContent = now.title
    title.classList.remove('swap')
    void title.offsetWidth
    if (before) title.classList.add('swap')
  }
  setText(step, now.step ?? '')
  step.hidden = !now.step
  marks.done.dataset.off = String(now.kind !== 'done')
  marks.warn.dataset.off = String(!['error', 'review', 'ringing'].includes(now.kind))
  marks.logo.dataset.off = String(['done', 'error', 'review', 'ringing'].includes(now.kind))

  // A question is answered by voice. Its buttons only come when nobody said anything for a while, or at once
  // when a clock is running.
  const byVoice = now.kind === 'review' && !now.spoken && !view.task.until && view.mic.on && view.mic.state === 'on'
  if (byVoice && before?.key !== now.key) askedAt = Date.now()
  const early = byVoice && Date.now() - askedAt < BUTTONS_MS
  const working = now.kind === 'working'
  const asking = ['review', 'held', 'paused'].includes(now.kind)
  const pill = now.size === 'pill'
  halt.hidden = !(working || ['understanding', 'writing'].includes(now.kind) || asking || (pill && hover && now.busy))
  const micSeen = now.quiet || now.kind === 'open' || (pill && hover)
  mic.hidden = !micSeen
  mic.classList.toggle('off', !view.mic.on)
  mic.innerHTML = view.mic.on && !now.quiet ? ICONS.mic : ICONS.micOff
  mic.title = view.mic.on ? 'اقفل المايك' : 'افتح المايك'
  wave.hidden = micSeen || working || ['done', 'error', 'note', 'review', 'held', 'paused', 'open', 'ringing'].includes(now.kind) && !now.spoken && !early
  close.hidden = !(now.kind === 'open' || (now.size === 'card' && (['done', 'error', 'note'].includes(now.kind) || now.quietly)))

  // The card.
  const { task, queue } = view
  setText(say, now.kind === 'open' ? lastWords() : counted(now.text ?? ''))
  say.hidden = !say.textContent || now.size !== 'card'
  const reasonText = now.kind === 'review' ? now.why : now.kind === 'held' ? queue.held.goal ?? '' : now.kind === 'paused' && task.uncertain ? 'آخر خطوة ممكن تكون اتعملت. بص على الشاشة الأول.' : ''
  setText(why, reasonText === say.textContent ? '' : reasonText)
  why.hidden = !why.textContent
  message.hidden = !(now.kind === 'review' && task.message?.text)
  if (!message.hidden) message.replaceChildren(...(task.message.recipient ? [make('b', '', { textContent: 'لـ ' + task.message.recipient })] : []), task.message.text)
  showResult(now.size === 'card' ? now.result : null)
  heard.hidden = now.kind !== 'ringing' || now.quietly === true
  if (now.kind === 'ringing' && before?.key !== now.key) void ring(now.key, now.quietly ? 1 : 3)
  row.hidden = !asking || now.spoken === true || early
  setText(yes.firstChild, now.kind === 'review' ? now.yes : 'كمّلي')
  setText(no, now.kind === 'review' ? now.no ?? 'لأ' : now.kind === 'held' && queue.held.reason === 'condition' ? 'عدّيها' : 'خلاص كده')
  ask.hidden = hint.hidden = now.kind !== 'open'
  const micOk = view.mic.on && view.mic.state === 'on'
  dot.classList.toggle('off', !micOk)
  setText(hintText, view.ears === 'missing' ? 'ملفات السمع ناقصة. ثبّت نطّة تاني.' : micOk ? 'قول «نطة» في أي وقت' : MIC[view.mic.on ? view.mic.state : 'off'])
  const items = now.kind === 'open' && queue?.active ? queue.items : []
  list.hidden = !items.length
  list.replaceChildren(...items.map((item) => {
    const mark = make('i')
    if (item.status === 'done') mark.innerHTML = ICONS.done
    const node = make('li', '', {}, mark, make('span', '', { textContent: item.goal, dir: 'auto' }))
    node.dataset.status = item.status
    return node
  }))

  if (now.key !== before?.key && now.size !== 'pill') live.textContent = say.hidden || say.textContent === now.title ? now.title : `${now.title.replace(/[.؟]$/, '')}. ${say.textContent}`
  // The whole sentence appears on hover only when a part of it is cut off.
  title.title = title.scrollWidth > title.clientWidth + 1 ? now.title : ''
  layout(now)
  clearTimeout(timer)
  if (early) timer = setTimeout(render, BUTTONS_MS - (Date.now() - askedAt) + 20)
  else if (now.live) timer = setTimeout(render, 1005 - (Date.now() % 1000))
  else if (now.until) timer = setTimeout(render, Math.max(50, now.until - Date.now() + 20))
  animate()
}

const chip = (text, className = '') => make('span', className, { textContent: text, dir: 'auto' })
// Nothing was drawn yet, not even an empty result: the first card starts with these parts hidden.
let drawn
function showResult(result) {
  if (drawn === (result?.id ?? null)) return
  drawn = result?.id ?? null
  const go = (it) => ({ type: 'button', disabled: it.n === undefined, onclick: () => bridge.call('link', { id: result.id, n: it.n }) })
  best.hidden = !result?.best
  if (result?.best) {
    Object.assign(best, go(result.best))
    best.replaceChildren(make('b', '', { textContent: result.best.name, dir: 'auto' }), make('span', 'facts', {}, ...facts(result.best).map((text, i) => chip(text, i ? '' : 'price'))), ...(result.best.why ? [make('small', '', { textContent: result.best.why, dir: 'auto' })] : []))
  }
  points.replaceChildren(...(result?.points ?? []).map((text) => make('li', '', { textContent: text, dir: 'auto' })))
  points.hidden = !points.children.length
  others.replaceChildren(...(result?.others ?? []).map((it) => make('button', '', { ...go(it), title: it.why ?? '' }, make('b', '', { textContent: it.name, dir: 'auto' }), make('span', '', { textContent: facts(it).filter((_, i) => i !== 1 || !it.stars).join(' · '), dir: 'auto' }))))
  others.hidden = !others.children.length
  sources.replaceChildren(...(result?.sources ?? []).slice(0, 5).map((it) => make('button', '', { ...go(it), textContent: it.site, title: it.title ?? it.site, dir: 'ltr' })))
  sources.hidden = !sources.children.length
}
/** A soft bell, three times. Reminders are the only thing Natta makes a sound for. */
async function ring(key, times = 3) {
  const sound = new AudioContext()
  for (let n = 0; n < times && shown?.key === key; n++) {
    for (const [i, tone] of [880, 1174.7, 1568].entries()) {
      const at = sound.currentTime + i * 0.16
      const bell = new OscillatorNode(sound, { frequency: tone })
      const loud = new GainNode(sound, { gain: 0 })
      loud.gain.linearRampToValueAtTime(0.16, at + 0.02)
      loud.gain.exponentialRampToValueAtTime(0.0008, at + 1.1)
      bell.connect(loud).connect(sound.destination)
      bell.start(at)
      bell.stop(at + 1.2)
    }
    await new Promise((next) => setTimeout(next, 2200))
  }
  await sound.close()
}

const left = () => (view?.task.until ? Math.max(0, view.task.until - Date.now()) : 0)
const counted = (text) => text.replace('{n}', secondsText(Math.max(1, Math.ceil(left() / 1000))))

// Opening the card shows the last thing she did, so a missed answer is one click away.
function lastWords() {
  const last = view.history.find(({ answer }) => answer)
  return last ? (last.status === 'done' ? doneText({ text: last.answer }) : engineText(last.answer)) : ''
}

function layout(now) {
  const width = now.size === 'pill' ? WIDTH.pill + (hover && !now.quiet ? 6 : 0) : WIDTH[now.size]
  const height = BAR[now.size] + (now.size === 'card' ? Math.min(MOST, card.offsetHeight) : 0)
  root.style.width = width + 'px'
  root.style.height = height + 'px'
  const shape = { x: (WINDOW - width) / 2, y: TOP, width, height }
  const text = JSON.stringify(shape)
  if (text !== sent) {
    sent = text
    void bridge.call('shape', shape)
  }
}

// ---- light -------------------------------------------------------------------------------------
const PARTS = [0.55, 0.85, 1, 0.8, 0.5]
function animate() {
  if (!frame) frame = requestAnimationFrame(tick)
}
function tick(time) {
  frame = 0
  if (!shown) return
  const target = { speaking: 0.32 + level * 0.68, writing: 0.42 + level * 0.5, awake: 0.8 + level * 0.2, understanding: 0.72, working: 0.6, review: 0.85, ringing: 0.9, held: 0.5, paused: 0.4, done: 0.55, error: 0.75 }[shown.kind] ?? 0
  glow += (target - glow) * (target > glow ? 0.22 : 0.07)
  level *= 0.88
  root.style.setProperty('--glow', glow.toFixed(3))
  if (!wave.hidden) {
    const lively = ['speaking', 'awake', 'writing'].includes(shown.kind)
    ;[...wave.children].forEach((bar, i) => {
      const wobble = 0.62 + 0.38 * Math.sin(time / 92 + i * 1.7)
      const calm = shown.kind === 'understanding' ? 0.28 + 0.24 * Math.sin(time / 210 + i * 0.9) : 0
      bar.style.setProperty('--h', Math.min(1, Math.max(calm, lively ? level * PARTS[i] * wobble : 0)).toFixed(3))
    })
  }
  if (shown.kind === 'review' && view.task.until) {
    yes.style.setProperty('--left', (left() / view.task.countdownMs).toFixed(3))
    setText(say, counted(shown.text))
    if (left()) return animate()
  } else yes.style.setProperty('--left', 0)
  if (level > 0.004 || Math.abs(target - glow) > 0.004 || ['speaking', 'awake', 'understanding', 'writing'].includes(shown.kind)) animate()
}
/** Loudness of one packet as 0..1. An ordinary quiet room stays near zero. */
function loudness(samples) {
  let sum = 0
  for (const value of samples) sum += value * value
  return Math.min(1, Math.max(0, (10 * Math.log10(sum / samples.length + 1e-9) + 50) / 32))
}

const ears = createMic({
  onSound(samples) {
    const now = loudness(samples)
    if (now > 0.05) {
      level = Math.max(level, now)
      animate()
    }
    bridge.sound(samples)
  },
  onState: (state) => void bridge.call('mic-state', state),
})

bridge.on((op, value) => {
  if (op === 'state') {
    view = value
    render()
  } else if (op === 'speaking') {
    speaking = value
    render()
  } else if (op === 'hover') {
    hover = value
    render()
  } else if (op === 'mic') ears.set(value.on, value.device)
  else if (op === 'type') setOpen(true)
  // Clicking anywhere else puts the card away.
  else if (op === 'blur' && open) setOpen(false)
})
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') dismiss()
})
window.addEventListener('contextmenu', (event) => event.preventDefault())
new ResizeObserver(() => shown?.size === 'card' && layout(shown)).observe(card)

view = await bridge.call('ready')
await document.fonts.ready
render()
