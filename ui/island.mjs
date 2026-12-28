// The black island at the top of the screen: listens, shows what is happening, asks for approval.
// Everything detailed stays in the full app, one click away. Pure DOM, no Node access.
import { deriveCapsuleState } from './capsule.mjs'

// Room around the black shape for its glow. The window is exactly this much larger.
export const ISLAND_PADDING = Object.freeze({ x: 22, top: 7, bottom: 26 })
const WIDTH = Object.freeze({ idle: 156, busy: 318, card: 388 })
const BAR = Object.freeze({ idle: 34, busy: 42 })
const MAX_CARD = 336
const SETTLE_MS = 340
// A short answer fits in the bar. Anything longer opens the card.
const INLINE_ANSWER = 34

const ICONS = {
  logo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.5c-5.2 0-9.2 3.4-9.5 7.9 1-.8 2.1-1.1 3.2-.9 1 .1 1.9.6 2.6 1.4.9-1 2.2-1.6 3.7-1.6s2.8.6 3.7 1.6c.7-.8 1.6-1.3 2.6-1.4 1.1-.2 2.2.1 3.2.9-.3-4.5-4.3-7.9-9.5-7.9Z"/><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="m4 11 7 8.2M20 11l-7 8.2M8.6 11.8l2.7 7M15.4 11.8l-2.7 7"/><rect fill="currentColor" x="10" y="18.6" width="4" height="3.2" rx="1.2"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2.4" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5.5 12.5 4.3 4.3 8.7-9.3"/></svg>',
}
const TASK_MARKS = { done: '✓', missing: '–', skipped: '–', failed: '!', cancelled: '×' }

export function islandLabels(copy) {
  return {
    name: copy('Natta', 'Natta', 'Natta'),
    idle: copy('Ask me anything', '随时吩咐', 'Pídeme algo'),
    listening: copy('Listening', '正在听', 'Te escucho'),
    preparing: copy('Getting the voice ready', '正在准备语音', 'Preparando la voz'),
    hearing: copy('Working out what you said', '正在识别', 'Entendiendo lo que dijiste'),
    planning: copy('Thinking', '思考中', 'Pensando'),
    running: copy('Working', '执行中', 'Trabajando'),
    review: copy('Go ahead?', '可以执行吗？', '¿Continúo?'),
    takeover: copy('Paused for you', '已为你暂停', 'En pausa para ti'),
    done: copy('Done', '已完成', 'Listo'),
    error: copy('That did not work', '未能完成', 'No funcionó'),
    listen: copy('Start listening', '开始聆听', 'Empezar a escuchar'),
    mute: copy('Stop listening', '停止聆听', 'Dejar de escuchar'),
    stop: copy('Stop', '停止', 'Detener'),
    open: copy('Show more', '显示更多', 'Mostrar más'),
    close: copy('Close', '关闭', 'Cerrar'),
    app: copy('Open the app', '打开应用', 'Abrir la app'),
    hide: copy('Hide', '隐藏', 'Ocultar'),
    placeholder: copy('Type a request', '输入指令', 'Escribe un pedido'),
    send: copy('Send', '发送', 'Enviar'),
    allow: copy('Do it', '执行', 'Hazlo'),
    deny: copy('Cancel', '取消', 'Cancelar'),
    revise: copy('Change it', '修改', 'Cambiar'),
    resume: copy('Continue', '继续', 'Continuar'),
    skip: copy('Skip it', '跳过', 'Omitir'),
    clear: copy('Cancel the rest', '取消剩余任务', 'Cancelar el resto'),
    recipient: copy('To: ', '收件人：', 'Para: '),
    uncertain: copy('The last step may have gone through. Check the screen first.', '上一步可能已生效，请先检查屏幕。', 'El último paso pudo aplicarse. Revisa la pantalla.'),
    countdown: (seconds) => copy(`Starts in ${seconds}`, `${seconds} 秒后开始`, `Empieza en ${seconds}`),
    condition: copy('I could not tell whether it was found. Continue with the next task?', '无法确认是否找到。继续下一个任务吗？', 'No sé si se encontró. ¿Continúo con la siguiente tarea?'),
    failed: copy('That task did not work. Continue with the rest?', '该任务未完成。继续其余任务吗？', 'Esa tarea no funcionó. ¿Continúo con el resto?'),
  }
}

/** Which face the island shows. Kept pure so the rules can be tested without a window. */
export function islandFace({ view, open = false, queue = null, hearing = false, preparing = false, dismissed = false, rested = false }) {
  const { state } = view
  const held = Boolean(queue?.held)
  if (state === 'review') return { size: 'card', kind: 'review' }
  if (held && !view.micActive) return { size: 'card', kind: 'held' }
  if (state === 'takeover') return { size: 'card', kind: 'takeover' }
  if (open) return { size: 'card', kind: 'open' }
  if (state === 'planning' || state === 'running') return { size: 'busy', kind: state }
  if (state === 'error' && !dismissed) return { size: 'card', kind: 'error' }
  if (state === 'done' && !dismissed && !rested) {
    return [...view.replyText].length > INLINE_ANSWER ? { size: 'card', kind: 'done' } : { size: 'busy', kind: 'done' }
  }
  if (view.micActive) return { size: 'busy', kind: preparing ? 'preparing' : hearing ? 'hearing' : 'listening' }
  return { size: 'idle', kind: 'idle' }
}

/** Loudness of one microphone packet as 0..1, with quiet rooms close to zero. */
export function voiceLevel(samples) {
  if (!samples?.length) return 0
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const db = 10 * Math.log10(sum / samples.length + 1e-9)
  return Math.min(1, Math.max(0, (db + 52) / 34))
}

export function mountIsland(root, callbacks = {}, options = {}) {
  const doc = root.ownerDocument
  const win = doc.defaultView
  const labels = islandLabels(options.copy ?? ((english) => english))
  const prefs = { mode: options.mode === 'capsule' ? 'capsule' : 'panel', reducedMotion: options.reducedMotion === true }
  let view = deriveCapsuleState({})
  let queue = null
  let open = false
  let dismissed = null
  let rested = null
  let hearing = false
  let preparing = false
  let heardAt = 0
  let quietAt = 0
  let level = 0
  let shown = 0
  let frame = 0
  let restTimer, hearTimer, shrinkTimer, countdownTimer
  let deadline = null
  let lastSize = null
  let hover = false
  let disposed = false

  const make = (tag, className, props = {}, ...children) => {
    const node = Object.assign(doc.createElement(tag), props)
    if (className) node.className = className
    node.append(...children.filter(Boolean))
    return node
  }
  const button = (className, label, icon, onclick) => {
    const node = make('button', className, { type: 'button', title: label, onclick })
    if (icon) node.innerHTML = icon
    else node.textContent = label
    node.setAttribute('aria-label', label)
    return node
  }

  const logo = make('span', 'islandLogo')
  logo.innerHTML = ICONS.logo
  const title = make('span', 'islandTitle', { dir: 'auto' })
  const count = make('span', 'islandCount', { hidden: true })
  const main = make('button', 'islandMain', { type: 'button', onclick: () => toggle() }, logo, title, count)
  const wave = make('span', 'islandWave', { hidden: true }, ...Array.from({ length: 5 }, () => make('b')))
  wave.setAttribute('aria-hidden', 'true')
  const mic = button('islandMic', labels.listen, ICONS.mic, () => callbacks.onMicToggle?.(!view.micActive))
  const stop = button('islandStop', labels.stop, ICONS.stop, () => callbacks.onStop?.('island'))
  const close = button('islandClose', labels.close, ICONS.close, () => dismiss())
  const bar = make('div', 'islandBar', {}, main, wave, mic, stop, close)

  const body = make('p', 'islandText', { dir: 'auto' })
  const note = make('p', 'islandNote', { dir: 'auto' })
  const allow = button('islandAction islandAllow solid', labels.allow, null, () => callbacks.onApprove?.({ id: view.reviewId }))
  const deny = button('islandAction islandDeny', labels.deny, null, () => callbacks.onDeny?.({ id: view.reviewId }))
  const resume = button('islandAction islandResume solid', labels.resume, null, () => (queue?.held ? callbacks.onQueue?.('queueResume') : callbacks.onResume?.()))
  const revise = button('islandAction islandRevise', labels.revise, null, () => callbacks.onRevise?.())
  const skip = button('islandAction', labels.skip, null, () => callbacks.onQueue?.('queueSkip'))
  const halt = button('islandAction', labels.stop, null, () => (queue?.held && view.state !== 'takeover' ? callbacks.onQueue?.('queueClear') : callbacks.onStop?.('island')))
  const actions = make('div', 'islandActions', {}, allow, resume, revise, skip, deny, halt)
  const field = make('input', 'islandField', { type: 'text', maxLength: 2500, autocomplete: 'off', spellcheck: false, placeholder: labels.placeholder, dir: 'auto' })
  field.setAttribute('aria-label', labels.placeholder)
  const send = button('islandSend', labels.send, ICONS.send, null)
  send.type = 'submit'
  const form = make('form', 'islandForm', {
    onsubmit: (event) => {
      event.preventDefault()
      const text = field.value.trim()
      if (!text) return
      field.value = ''
      open = false
      callbacks.onSubmit?.(text)
      render()
    },
  }, field, send)
  const tasks = make('ol', 'islandTasks')
  const clear = button('islandLink', labels.clear, null, () => callbacks.onQueue?.('queueClear'))
  const app = button('islandLink', labels.app, null, () => expand())
  const hide = button('islandLink', labels.hide, null, () => callbacks.onHideToTray?.('island'))
  const footer = make('div', 'islandFooter', {}, app, clear, hide)
  const card = make('div', 'islandCard', {}, body, note, actions, form, tasks, footer)
  const shape = make('div', 'islandShape', {}, bar, card)
  const shell = make('section', 'island', {}, shape)
  shell.setAttribute('role', 'region')
  shell.setAttribute('aria-label', labels.name)
  const live = make('span', 'islandLive')
  live.setAttribute('aria-live', 'polite')
  shell.append(live)
  root.append(shell)

  const key = () => [view.state, view.replyText, view.reviewId].join('|')

  function toggle() {
    open = !open
    dismissed = open ? null : key()
    render()
    if (open) field.focus({ preventScroll: true })
  }
  function dismiss() {
    if (open) open = false
    dismissed = key()
    render()
  }
  function expand() {
    open = false
    callbacks.onExpandPanel?.()
  }

  function renderTasks() {
    const items = queue?.items ?? []
    tasks.hidden = !items.length
    clear.hidden = !items.some((item) => item.status === 'waiting')
    tasks.replaceChildren(...items.map((item) => {
      const node = make('li', '', {}, make('i', '', { textContent: TASK_MARKS[item.status] ?? '' }), make('span', '', { textContent: item.goal, dir: 'auto', title: item.goal }))
      node.dataset.status = item.status
      return node
    }))
  }

  function describe(face) {
    if (face.kind === 'idle') return labels.name
    if (face.kind === 'open') return view.state === 'idle' || view.state === 'done' ? labels.idle : (labels[view.state] ?? labels.idle)
    if (face.kind === 'listening') return view.partialTranscript || labels.listening
    // Only the site matters here. The full address is in the app.
    if (face.kind === 'running') return view.replyText.replace(/https?:\/\/(?:www\.)?([^/\s]+)\S*/g, '$1') || labels.running
    if (face.kind === 'done' && face.size === 'busy') return view.replyText || labels.done
    if (face.kind === 'review') return deadline ? labels.countdown(secondsLeft()) : labels.review
    if (face.kind === 'held') return labels.name
    return labels[face.kind] ?? labels.name
  }

  const secondsLeft = () => Math.max(1, Math.ceil((deadline - win.performance.now()) / 1000))

  function render() {
    if (disposed) return
    const visible = prefs.mode === 'capsule'
    shell.hidden = !visible
    if (!visible) return
    const id = key()
    const face = islandFace({ view, open, queue, hearing, preparing, dismissed: dismissed === id, rested: rested === id })
    shell.dataset.kind = face.kind
    shell.dataset.size = face.size
    shell.dataset.state = view.state
    shell.dataset.mic = String(view.micActive)
    shell.dataset.reducedMotion = String(prefs.reducedMotion)

    title.textContent = describe(face)
    title.title = title.textContent
    main.setAttribute('aria-expanded', String(face.size === 'card'))
    main.setAttribute('aria-label', `${labels.name}. ${title.textContent}. ${open ? labels.close : labels.open}`)
    const items = queue?.active ? queue.items : []
    count.hidden = items.length < 2 || face.kind === 'idle'
    count.textContent = `${Math.min(items.length, items.filter((item) => !['waiting', 'running'].includes(item.status)).length + 1)}/${items.length}`

    const working = ['planning', 'running'].includes(view.state)
    wave.hidden = !['listening', 'hearing', 'preparing'].includes(face.kind)
    // An open microphone can always be closed, whatever else is going on.
    mic.hidden = !view.micActive && (working || ['review', 'takeover', 'held', 'error'].includes(face.kind) || (face.kind === 'done' && face.size === 'card'))
    mic.disabled = view.micDisabled
    mic.title = view.micLabel || (view.micActive ? labels.mute : labels.listen)
    mic.setAttribute('aria-label', mic.title)
    mic.setAttribute('aria-pressed', String(view.micActive))
    mic.setAttribute('aria-busy', String(view.micBusy))
    stop.hidden = !working
    close.hidden = !(face.kind === 'open' || face.kind === 'error' || (face.kind === 'done' && face.size === 'card'))

    const isReview = face.kind === 'review'
    const held = face.kind === 'held'
    const takeover = face.kind === 'takeover'
    card.hidden = face.size !== 'card'
    if (!card.hidden) {
      const text = held ? labels[queue.held.reason] ?? '' : isReview ? view.replyText : view.replyText || (face.kind === 'open' ? '' : labels[face.kind])
      body.textContent = text
      body.hidden = !text || (face.kind === 'open' && view.state === 'idle')
      const extra = isReview ? [view.recipient && labels.recipient + view.recipient, view.reviewReason].filter(Boolean).join('\n')
        : held ? queue.held.goal ?? '' : takeover && view.uncertain ? labels.uncertain : ''
      note.textContent = extra
      note.hidden = !extra || extra === text
      allow.hidden = deny.hidden = !isReview
      allow.textContent = view.approveLabel || labels.allow
      resume.hidden = !(held || takeover)
      resume.disabled = takeover && !view.canResume
      revise.hidden = !(takeover && view.canRevise)
      skip.hidden = !(held && queue.held.reason === 'condition')
      halt.hidden = !(held || takeover)
      actions.hidden = !(isReview || held || takeover)
      form.hidden = face.kind !== 'open'
      footer.hidden = isReview
      hide.hidden = face.kind !== 'open'
      renderTasks()
      if (isReview || face.kind === 'error' || face.kind === 'done') tasks.hidden = true
      if (tasks.hidden) clear.hidden = true
    }
    if (face.size !== 'idle' && !['listening', 'hearing', 'preparing', 'open'].includes(face.kind)) live.textContent = title.textContent + ' ' + (card.hidden ? '' : body.textContent)

    rest(face, id)
    layout(face)
    if (view.micActive || working) animate()
  }

  // A finished task steps back by itself, sooner when there was little to read.
  function rest(face, id) {
    win.clearTimeout(restTimer)
    if (face.kind !== 'done' || hover) return
    const ms = face.size === 'card' ? Math.min(16_000, 5000 + view.replyText.length * 55) : 3200
    restTimer = win.setTimeout(() => {
      rested = id
      render()
    }, ms)
  }

  function layout(face) {
    const cardWidth = WIDTH.card
    const barHeight = face.size === 'idle' ? BAR.idle : BAR.busy
    const width = WIDTH[face.size]
    if (!card.hidden) card.style.width = cardWidth + 'px'
    const height = barHeight + (card.hidden ? 0 : Math.min(MAX_CARD, card.scrollHeight))
    const next = { width, height }
    const grows = !lastSize || next.width > lastSize.width || next.height > lastSize.height
    const same = lastSize && next.width === lastSize.width && next.height === lastSize.height
    if (same) return
    // While the model looks at the screen the window must not change under it, so skip the animation.
    const still = prefs.reducedMotion || ['planning', 'running'].includes(face.kind)
    shell.dataset.still = String(still)
    const ask = (size) => callbacks.onLayoutNeed?.({
      mode: prefs.mode, width: size.width + ISLAND_PADDING.x * 2, height: size.height + ISLAND_PADDING.top + ISLAND_PADDING.bottom, popoverOpen: face.size === 'card',
    })
    const apply = () => {
      shape.style.width = next.width + 'px'
      shape.style.height = next.height + 'px'
    }
    win.clearTimeout(shrinkTimer)
    const previous = lastSize
    lastSize = next
    if (still || !previous) {
      apply()
      ask(next)
    } else if (grows) {
      // The window grows first, then the shape fills it.
      ask({ width: Math.max(next.width, previous.width), height: Math.max(next.height, previous.height) })
      win.requestAnimationFrame(() => win.requestAnimationFrame(apply))
      shrinkTimer = win.setTimeout(() => ask(next), SETTLE_MS)
    } else {
      apply()
      shrinkTimer = win.setTimeout(() => ask(next), SETTLE_MS)
    }
  }

  // The edges brighten with the voice. One loop, running only while there is something to show.
  function animate() {
    if (frame || disposed) return
    const step = () => {
      frame = 0
      if (disposed || prefs.mode !== 'capsule') return
      const working = ['planning', 'running'].includes(view.state)
      const target = view.micActive ? 0.2 + level * 0.8 : working ? 0.42 : 0
      shown += (target - shown) * (target > shown ? 0.35 : 0.1)
      level *= 0.9
      shape.style.setProperty('--glow', shown.toFixed(3))
      if (view.micActive) wave.style.setProperty('--level', Math.min(1, Math.max(0, (shown - 0.2) / 0.8)).toFixed(3))
      if (view.micActive || working || shown > 0.01) frame = win.requestAnimationFrame(step)
      else shape.style.setProperty('--glow', '0')
    }
    frame = win.requestAnimationFrame(step)
  }

  // Local loudness only decides the light and the "working it out" text. It starts nothing.
  function hear(value) {
    // Words said while the recognizer loads are kept and understood once it is ready.
    if (!view.micActive || disposed) return
    level = Math.max(level, value)
    animate()
    const now = win.performance.now()
    if (value > 0.34) {
      if (!heardAt) heardAt = now
      quietAt = 0
      if (hearing) {
        hearing = false
        render()
      }
      return
    }
    if (!heardAt) return
    quietAt ||= now
    if (now - quietAt < 650) return
    const spoke = quietAt - heardAt
    heardAt = quietAt = 0
    if (spoke < 260) return
    hearing = true
    win.clearTimeout(hearTimer)
    hearTimer = win.setTimeout(function expire() {
      if (preparing) return void (hearTimer = win.setTimeout(expire, 5000))
      hearing = false
      render()
    }, 15_000)
    render()
  }
  function heard() {
    win.clearTimeout(hearTimer)
    hearing = false
  }

  function update(snapshot = {}) {
    if (disposed) return
    const next = deriveCapsuleState(snapshot)
    const changed = next.state !== view.state || next.replyText !== view.replyText || next.reviewId !== view.reviewId
    preparing = next.micActive && snapshot.micPreparing === true
    if (changed || !next.micActive || next.partialTranscript) heard()
    // Starting a task closes the card. Opening it again while the task runs is the person's choice.
    const busy = ['planning', 'running']
    if (busy.includes(next.state) && ![...busy, 'review', 'takeover'].includes(view.state)) open = false
    if (next.state === 'review') {
      if (next.reviewId !== view.reviewId || view.state !== 'review') deadline = next.countdownMs > 0 ? win.performance.now() + next.countdownMs : null
    } else deadline = null
    view = next
    win.clearInterval(countdownTimer)
    if (deadline) countdownTimer = win.setInterval(() => {
      title.textContent = labels.countdown(secondsLeft())
    }, 250)
    render()
  }

  function setPreferences(patch = {}) {
    if (patch.mode === 'capsule' || patch.mode === 'panel') {
      if (patch.mode !== prefs.mode) {
        lastSize = null
        open = false
      }
      prefs.mode = patch.mode
    }
    if (typeof patch.reducedMotion === 'boolean') prefs.reducedMotion = patch.reducedMotion
    render()
  }

  shell.addEventListener('pointerenter', () => {
    hover = true
    win.clearTimeout(restTimer)
  })
  shell.addEventListener('pointerleave', () => {
    hover = false
    render()
  })
  shell.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault()
    event.stopPropagation()
    dismiss()
  })

  render()
  return {
    update,
    setPreferences,
    setQueue(state) {
      queue = state?.items?.length ? state : null
      render()
    },
    hear,
    openCard() {
      if (!open) toggle()
    },
    getState: () => ({ ...view, open, preferences: { ...prefs }, kind: shell.dataset.kind, size: shell.dataset.size }),
    dispose() {
      disposed = true
      for (const timer of [restTimer, hearTimer, shrinkTimer]) win.clearTimeout(timer)
      win.clearInterval(countdownTimer)
      win.cancelAnimationFrame(frame)
      shell.remove()
    },
    elements: { shell, shape, micBtn: mic, stopBtn: stop, allowBtn: allow, denyBtn: deny, field, app },
  }
}
