// Several requests in one sentence, or added while Natta is busy, run one after another.
// Splitting is deterministic. When in doubt the sentence stays whole and goes to the planner,
// which can also work through several steps by itself.

import { arabicAddress, arabicAppCommand, arabicAppNames, canonicalCommand, commandText, describeAddress, foldedWithOffsets, hasArabic } from './arabic.mjs'
import { closingApp, isPowerOp, parseSystemCommand } from './system-commands.mjs'

export const MAX_QUEUE = 20
const MAX_GOAL = 2500

const B = '(?<![\\p{L}\\d])'
const E = '(?![\\p{L}\\d])'
const SELF = '(?:ي|يها|يه|ها|ه|تي|تيها|تيه)?'
const THIS = '(?:,? ?(?:من )?(?:دي|ده|دا|كده|كل ده|كله|ذلك|منها|منه|المهمه(?: دي)?|الاولي|الاول|اللي بتعمليه|اللي بتعمله|اللي في ايدك|شغل))?'

// "بعد ما تخلصي", "أول ما تخلص دي", "لما تخلصي": said about the task itself, so they always split.
const FINISH = `و?(?:بعد ما|اول ما|لما|ساعه ما|عندما|بمجرد ما|حالما) ?(?:ت|ن|ي)?(?:خلص|نتهي|نته|كمل|كمله)${SELF}${THIS}`
// "وبعدين", "ثم": split only when a command follows.
const THEN = '(?:و ?)?(?:بعدين|بعد كده|بعد ذلك|بعدها|بعديها|من بعدها|ثم)|و?في الاخر'
const FOUND = `و?(?:لو|اذا|في حاله) (?:ما ?)?(?:لقيت|لاقيت|حصلت|وجدت|طلعت|ظهرت|طلع|ظهر|موجود|موجوده|نجحت|تمام)${SELF}(?: ?(?:علي )?(?:الحاجه|الموضوع|المطلوب|النتيجه|اللي (?:انا )?(?:عايزه|عايزاه|بدور عليه))(?: (?:دي|ده))?| (?:دي|ده))?`
const MISSING = `و?(?:لو|اذا|في حاله) (?:م(?:ا ?)?(?:لقيت|لاقيت|حصلت|طلعت|ظهرت|لق)${SELF}ش(?:ها|ه|ي)?|مش (?:لاقيه?|لاقياها|موجوده?)|لم (?:تجد|تجدي|تجده|تجدها|يظهر))(?: ?(?:الحاجه|حاجه|اي حاجه)(?: (?:دي|ده))?)?|و?(?:لو لا|غير كده|والا)`

const EN_FINISH = '(?:and )?(?:when|once|after|as soon as) (?:you(?:\'re| are)?|that(?:\'s| is)?|it(?:\'s| is)?) ?(?:done|finished?|complete)(?: with (?:that|it))?'
const EN_THEN = '(?:and )?(?:then|after that|afterwards|next)'
const EN_FOUND = '(?:and )?if you (?:find|found) (?:it|that|them|something)'
const EN_MISSING = '(?:and )?if (?:you (?:do not|don\'t|can\'t|cannot) find (?:it|that|them|anything)|it is not there|not)'

const JOIN = '(?:^|[ ,;.!?]+)'
const GAP = '[ ,;:.]*'
const connector = (finish, then, found, missing) =>
  new RegExp(
    `${JOIN}(?:(?<finish>${finish})|(?<then>${then}))${E}(?:${GAP}(?:(?<found>${found})|(?<missing>${missing}))${E})?${GAP}` +
      `|${JOIN}(?:(?<found2>${found})|(?<missing2>${missing}))${E}${GAP}`, 'gu')
const ARABIC = connector(FINISH, THEN, FOUND, MISSING)
const ENGLISH = connector(EN_FINISH, EN_THEN, EN_FOUND, EN_MISSING)
// The same patterns without the global flag, to look ahead for the next one.
const ARABIC_BREAK = new RegExp(ARABIC.source, 'u')
const ENGLISH_BREAK = new RegExp(ENGLISH.source, 'u')

// What may start a new command after a soft connector. "وبعدين نروح السينما" is not a command.
const VERBS = new RegExp(
  '^(?:و ?)?(?:روح|تعال|ارجع|رجع|قوم)?(?: ?(?:علي|ل)? ?)?(?:افتح|اقفل|قفل|اغلق|اطفي|طفي|شغل|دور|ابحث|سيرش|اكتب|ابعت|ارسل|احفظ|سيف|نزل|انزل|حمل|ارفع|اطلع|طلع|دوس|اضغط|انقر|اختار|اختر|حدد|انسخ|الصق|انقل|' +
    'امسح|احذف|شيل|اعمل|هات|وريني|اعرض|اظهر|اقرا|قولي|قول|لخص|ترجم|غير|بدل|خلي|حط|ظبط|اضبط|علي|وطي|زود|قلل|كبر|صغر|سجل|صور|خد|ادخل|خش|روح|ارجع|رجع|اكتم|رد|كلم|اتصل|راجع|شوف|بص|كمل|وقف|استني|انتظر|رتب|جهز|احسب|ابدا|نيم|سكر|ريستارت|رستر|شات ?داون|لوك|سكرين ?شوت|open|play)(?=ي|ل|ه| |$)', 'u')
const EN_VERBS = /^(?:please )?(?:open|close|shut|turn|start|play|pause|search|look|find|write|type|send|save|download|click|press|select|copy|paste|move|delete|make|create|show|read|tell|summari[sz]e|translate|change|set|take|go|log|sign|lock|mute|restart|reboot|put|check|scroll|switch|reply|call|add|remove|rename|install|run|cancel|stop|wait)\b/
// Words being dictated to somebody else can contain "and then go home". Text for a named
// field or file ends there, so "write it in the name box, then save" still splits.
const DICTATION = /(?:اكتب|ابعت|ارسل|رساله|قوله|قولها|قولهم|قوليله|قوليلها|رد علي|write|type|send|message|reply|tell)(?:\p{L}*)(?= |$)/u
const PLACED = /(?:اكتب|write|type)\p{L}* .+ (?:في|علي|جوه|in|into|on) (?:the )?(?:خان|ملف|فايل|ال?وورد|ورد|ال?اكسل|ال?نوت|ال?مفكره|جوجل|يوتيوب|مربع|صفح|جدول|سطر|ال?بحث|field|box|file|form|word|excel|notepad|page|cell|search)/u
const PLAIN_COMMAND = /^(?:احفظ|سيف|دوس|اضغط|انقر|كليك|save|click|press)(?=ي|ها|ه| |$)/u
// Something only a computer could be asked to do.
function forComputer(rest, arabic) {
  const next = rest.search(arabic ? ARABIC_BREAK : ENGLISH_BREAK)
  const clause = (next > 0 ? rest.slice(0, next) : rest).trim()
  if (PLAIN_COMMAND.test(clause) || parseSystemCommand(clause) || arabicAddress(clause)) return true
  const app = arabicAppCommand(clause)
  return app?.op === 'open' && arabicAppNames(app.query).length > 0
}

// Done at once and without looking at the screen, whatever comes before or after it.
function plain(clause) {
  const command = parseSystemCommand(clause)
  if (command) return !isPowerOp(command.op)
  const address = arabicAddress(clause)
  if (address) return describeAddress(address).kind === 'opened'
  // "حددي الكل وانسخي"
  if (canonicalCommand(clause)) return true
  const app = arabicAppCommand(clause)
  return app?.op === 'open' && arabicAppNames(app.query).length > 0
}
const AGAIN = /^(?:افتح|شغل)(?:يها|يه|ها|ه)(?: (?:تاني|تانيه|من جديد|من تاني|مره تانيه))?$/u

/**
 * "اقفلي كروم وافتحي إيدج", "افتحي الواتساب والديسكورد", "اقفلي كروم وافتحيه تاني": a plain "and"
 * splits only when every single part is a whole command that needs no model.
 * @returns {string[] | null}
 */
function separate(goal) {
  const words = goal.split(/\s+/)
  if (words.length < 3 || words.length > 40 || /["“”«»「」]/.test(goal) || !words.some((word, i) => i && word.startsWith('و'))) return null
  // `verb` is what a part without one shares with the part before: "افتحي كروم وإيدج".
  const from = (start, verb, named) => {
    for (let end = start + 1; end <= words.length; end++) {
      if (end < words.length && !words[end].startsWith('و')) continue
      const said = words.slice(start, end).join(' ')
      const bare = start ? said.replace(/^و\s*/, '') : said
      const whole = AGAIN.test(commandText(bare)) && named ? `افتحي ${named}` : [bare, said, ...(verb ? [`${verb} ${bare}`, `${verb} ${said}`] : [])].find(plain)
      if (!whole) continue
      const app = closingApp(whole) ?? arabicAppCommand(whole)?.query
      const rest = end === words.length ? [] : from(end, app ? whole.split(' ')[0] : null, app ?? named)
      if (rest) return [whole, ...rest]
    }
    return null
  }
  const parts = from(0, null, null)
  return parts?.length > 1 ? parts : null
}

function quotedSpans(text) {
  return [...text.matchAll(/["“«「][^"”»」]*["”»」]/g)].map((m) => [m.index, m.index + m[0].length])
}

const trimJoiner = (goal) => goal.replace(/^(?:و(?=(?:ا|ت|ش|د|ر|ه|خ|ب|ق|ل|ن|ح|ك)\p{L}{2,}))/u, '')

/**
 * Split one request into tasks.
 * `later` marks a sentence that itself opens with "when you finish" or "and then".
 * @returns {{goal: string, when: 'always'|'found'|'missing', later: boolean}[]} One item when there is nothing to split.
 */
export function splitTasks(text) {
  const source = String(text ?? '').trim()
  const whole = [{ goal: source, when: 'always', later: false }]
  if (!source || source.length > MAX_GOAL || source.startsWith('/')) return whole
  const arabic = hasArabic(source)
  const { text: folded, at, source: original } = arabic ? foldedWithOffsets(source) : { text: source.toLowerCase().replace(/’/g, "'"), at: null, source }
  const cut = (from, to) => (at ? original.slice(at[from], to === folded.length ? undefined : at[to]) : original.slice(from, to)).trim()
  const spans = quotedSpans(folded)
  const verbs = arabic ? VERBS : EN_VERBS
  const parts = []
  let start = 0
  let when = 'always'
  let later = false
  for (const match of folded.matchAll(arabic ? ARABIC : ENGLISH)) {
    const end = match.index + match[0].length
    if (spans.some(([from, to]) => match.index >= from && match.index < to)) continue
    const g = match.groups
    const condition = g.found || g.found2 ? 'found' : g.missing || g.missing2 ? 'missing' : null
    const rest = folded.slice(end)
    const before = folded.slice(start, match.index)
    if (!rest.trim()) continue
    // The first words of the sentence: "لما تخلصي افتحي جوجل" is one task for later.
    if (!before.trim()) {
      start = end
      when = condition ?? 'always'
      later = Boolean(g.finish || g.then)
      continue
    }
    if (!g.finish) {
      if (!verbs.test(rest)) continue
      if (DICTATION.test(before) && !PLACED.test(before) && !forComputer(rest, arabic)) continue
    }
    parts.push({ goal: cut(start, match.index), when, later: !parts.length && later })
    start = end
    when = condition ?? 'always'
  }
  parts.push({ goal: cut(start, folded.length), when, later: !parts.length && later })
  const list = parts
    .map((part) => ({ ...part, goal: (arabic ? trimJoiner(part.goal) : part.goal).replace(/^[\s,،;؛:.]+|[\s,،;؛:]+$/g, '') }))
    .filter((part) => part.goal)
    .flatMap((part) => (arabic && part.when === 'always' && separate(part.goal)?.map((goal, i) => ({ goal, when: 'always', later: part.later && !i }))) || [part])
  if (!list.length || list.length > MAX_QUEUE) return whole
  return list
}

/** "لما تخلصي افتحي جوجل" while something is running: run it afterwards, do not disturb the current task. */
export function laterTasks(text) {
  const tasks = splitTasks(text)
  return tasks[0].later ? tasks : null
}

const CLEAR = /^(?:(?:الغي|امسح|شيل|سيبك من|بلاش) (?:ال)?(?:باقي|مهام|مهمات|طابور|كل المهام|باقي المهام|المهام الجايه|اللي بعد كده)(?: (?:المهام|كلها|كله|الجايه))?)$/
export const clearsQueue = (text) =>
  hasArabic(text) ? CLEAR.test(commandText(text)) : /^(?:clear|cancel) (?:the )?(?:queue|remaining tasks|rest)[.!]?$/i.test(String(text ?? '').trim())

const OPEN_STATES = new Set(['waiting', 'running'])

/**
 * Runs tasks in order. The owner starts each one and reports how the session moved.
 * start(item, context) begins a task and returns its identity (or null when it could not start).
 */
export function createTaskQueue({ start, isIdle, onChange = () => {}, onBeforeStart = () => {}, defer = setImmediate, notify = () => {} }) {
  let items = []
  let running = null // { item, task }
  let held = null // reason the queue waits for the person
  let seq = 0
  let scheduled = false

  const publicItem = ({ id, goal, when, status, result }) => ({ id, goal, when, status, ...(result ? { result } : {}) })
  const snapshot = () => ({ active: active(), held, items: items.map(publicItem) })
  const active = () => items.some((item) => OPEN_STATES.has(item.status))
  const waiting = () => items.filter((item) => item.status === 'waiting')
  const changed = () => onChange(snapshot())

  // `current` is a task that was already under way when the person added more to do.
  function add(tasks, { voice = false, current = null } = {}) {
    if (!active()) {
      items = []
      held = null
    }
    if (current?.task && !running) {
      const item = { id: ++seq, goal: current.goal, when: 'always', voice, status: 'running' }
      items.push(item)
      running = { item, task: current.task }
    }
    if (waiting().length + tasks.length > MAX_QUEUE) throw Error('The task list is full. Let some tasks finish first.')
    for (const task of tasks) items.push({ id: ++seq, goal: task.goal, when: task.when ?? 'always', voice: task.voice ?? voice, status: 'waiting' })
    changed()
    schedule()
    return snapshot()
  }

  // The session clears its task right after it publishes "done", so start the next one on a later tick.
  function schedule() {
    if (scheduled) return
    scheduled = true
    defer(() => {
      scheduled = false
      advance()
    })
  }

  // "If you find it … and if you do not …" both ask about the task before the pair.
  function subject(item) {
    let i = items.indexOf(item) - 1
    if (items[i]?.when !== 'always' && items[i]?.when !== item.when) i--
    return items[i]
  }

  // Whether a condition holds: true, false, or undefined when nobody can tell.
  function condition(item) {
    if (item.when === 'always') return true
    const previous = subject(item)
    if (previous?.status === 'missing') return item.when === 'missing'
    if (previous?.status === 'done' && previous.outcome === 'success') return item.when === 'found'
    // The task it depends on never ran, so neither does this one.
    if (previous?.status === 'skipped') return false
    return undefined
  }

  function advance() {
    if (running || held || !isIdle()) return
    const item = waiting()[0]
    if (!item) return
    const holds = item.forced ? true : condition(item)
    if (holds === undefined) return hold('condition', item)
    if (!holds) {
      item.status = 'skipped'
      changed()
      return schedule()
    }
    const index = items.indexOf(item)
    const next = items.slice(index + 1).find((other) => other.status === 'waiting')
    const context = {
      step: index + 1,
      total: items.length,
      tasks: items.map(({ goal, status, result }, i) => ({ step: i + 1, goal, status: i === index ? 'now' : status, ...(result ? { result } : {}) })),
      // The following task depends on whether this one found what it was looking for.
      needsOutcome: Boolean(next && next.when !== 'always' && subject(next) === item),
      remaining: waiting().slice(1).map(({ goal, when, voice }) => ({ goal, when, voice })),
    }
    item.status = 'running'
    running = { item, task: null }
    changed()
    try {
      onBeforeStart(item, context)
      running.task = start(item, context) ?? null
    } catch (error) {
      settle('failed', { result: error?.message })
      return
    }
    // A local command can finish before start() returns.
    if (running && !running.task) settle('failed', {})
  }

  function hold(reason, item) {
    held = { reason, ...(item ? { goal: item.goal, when: item.when } : {}) }
    changed()
    notify(held)
  }

  function settle(status, { result = '', outcome } = {}) {
    const { item } = running
    running = null
    item.status = status
    item.outcome = outcome
    if (result) item.result = String(result).slice(0, 300)
    changed()
    if (!waiting().length) return
    if (status === 'failed') return hold('failed', item)
    schedule()
  }

  function cancelWaiting() {
    for (const item of waiting()) item.status = 'cancelled'
  }

  /** Every published session state, with the identity of the session's current task. */
  function observe(state, task) {
    if (!running) return
    // start() has not returned yet: the session is reporting on the task that is being created.
    const mine = running.task === null || running.task === task
    if (!mine) {
      // The person gave a different instruction instead of continuing.
      if (!task && state.phase !== 'idle') return
      running.item.status = 'cancelled'
      running = null
      cancelWaiting()
      return changed()
    }
    if (running.task === null) running.task = task
    if (state.phase === 'done') {
      const status = { failed: 'failed', not_found: 'missing' }[state.outcome] ?? 'done'
      return settle(status, { result: state.text, outcome: state.outcome })
    }
    if (state.phase === 'error') return settle('failed', { result: state.text })
    if (state.phase === 'idle') {
      running.item.status = 'cancelled'
      running = null
      cancelWaiting()
      changed()
    }
  }

  /** The person answered a held queue. */
  function resume() {
    if (!held) return false
    const item = waiting()[0]
    if (held.reason === 'condition' && item) item.forced = true
    held = null
    changed()
    schedule()
    return true
  }

  function skip() {
    if (!held) return false
    const item = waiting()[0]
    if (held.reason === 'condition' && item) item.status = 'skipped'
    held = null
    changed()
    schedule()
    return true
  }

  function remove(id) {
    const item = items.find((other) => other.id === id && other.status === 'waiting')
    if (!item) return false
    item.status = 'cancelled'
    items = items.filter((other) => other !== item)
    if (held?.goal === item.goal) held = null
    changed()
    schedule()
    return true
  }

  function clear() {
    const had = waiting().length > 0
    cancelWaiting()
    held = null
    if (!running) items = []
    changed()
    return had
  }

  return { add, observe, resume, skip, remove, clear, snapshot, active, schedule, held: () => held, running: () => running?.item ?? null, waiting: () => waiting().map(({ goal, when, voice }) => ({ goal, when, voice })) }
}
