// The person's own commands: "لما أقول وضع الشغل افتحي زوم وكروم ووطي الصوت", "كل يوم الساعة ٩ قولي لي الجو",
// "أول ما الجهاز يفتح افتحي الواتساب". A command is kept in the words of the person and understood anew every
// time, so it can do whatever Natta can do, with the same questions before anything risky.
import { commandText, normalizeArabic } from '../src/arabic.mjs'
import { createKeep, words } from './keep.mjs'

const MOST = 60
const LATE_MS = 30 * 60_000
const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/

/** When it runs by itself: at a time on some days (0 is Sunday), when the computer starts, or when the battery is low. */
export function readWhen(when) {
  if (!when || typeof when !== 'object') return null
  if (when.start === true) return { start: true }
  const battery = Math.round(Number(when.battery))
  if (battery >= 5 && battery <= 95) return { battery }
  const time = TIME.exec(String(when.time ?? ''))
  if (!time) return null
  const days = [...new Set([when.days].flat().map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
  return { time: time[1].padStart(2, '0') + ':' + time[2], days: days.length === 7 ? [] : days }
}
const clean = (input) => (Array.isArray(input) ? input : []).map((it) => {
  const [say, request] = [words(it?.say, 60), words(it?.request, 600)]
  const when = readWhen(it?.when)
  return request && (say || when) ? { id: Number(it.id) || 0, say, request, when, on: it.on !== false, ran: Number(it.ran) || 0 } : null
}).filter(Boolean).slice(0, MOST)

const key = (text) => commandText(text).replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim()
// "شغلي وضع الشغل" and "وضع الشغل" are the same.
const LEAD = /^(?:نطه )?(?:شغل|افتح|ابدا|ابدي|ابديي|ابدئي|فعل|فعلي|نفذ|نفذي|اعمل|يلا)(?:لي)? /

export function createRoutines({ directory, run, now = Date.now, isFree = () => true, timers = { every: setInterval, stop: clearInterval }, everyMs = 20_000 }) {
  const keep = createKeep(directory, 'routines', clean)
  let last = 0
  let checked = now()
  let low = false
  let timer = null
  const change = (edit) => keep.set(edit(keep.get()))

  /** The time of today or of the days before that lies between the last look and now. */
  function dueAt({ time, days }, from, to) {
    const [hours, minutes] = time.split(':').map(Number)
    for (let back = 0; back < 2; back++) {
      const at = new Date(to)
      at.setDate(at.getDate() - back)
      at.setHours(hours, minutes, 0, 0)
      if (at.getTime() > from && at.getTime() <= to && (!days.length || days.includes(at.getDay()))) return at.getTime()
    }
    return 0
  }
  const start = (item) => {
    change((list) => list.map((it) => (it.id === item.id ? { ...it, ran: now() } : it)))
    run(item)
  }
  function check() {
    // While she is busy the time stands still for the routines. They come right after.
    if (!isFree()) return
    const [from, to] = [Math.max(checked, now() - LATE_MS), now()]
    checked = to
    const due = keep.get().filter(({ on, when }) => on && when?.time && dueAt(when, from, to))
    if (due.length) start({ ...due[0], request: due.map(({ request }) => request).join('، وبعدين '), id: due[0].id })
  }

  return {
    /** The same words again replace what they meant before. */
    add({ say = '', request, when = null }) {
      const [item] = clean([{ id: (last = Math.max(last + 1, now())), say, request, when }])
      if (!item || (say && key(say).length < 3)) return null
      change((list) => [item, ...list.filter((it) => !item.say || key(it.say) !== key(item.say))])
      return item
    },
    /** What the person wants done with these words, if they are one of their commands. */
    find(text) {
      const said = key(text)
      if (!said) return null
      return keep.get().find(({ say, on }) => on && say && (key(say) === said || key(say) === said.replace(LEAD, '') || key(say).replace(LEAD, '') === said)) ?? null
    },
    start,
    list: () => keep.get().map((item) => ({ ...item })),
    remove(which) {
      const said = typeof which === 'string' ? key(which).replace(/^(?:امر|الامر|روتين) /, '') : null
      const gone = keep.get().filter((it) => (said === null ? it.id === which : said && (key(it.say) === said || normalizeArabic(it.request).includes(said))))
      if (gone.length) change((list) => list.filter((it) => !gone.includes(it)))
      return gone.length
    },
    turn: (id, on) => change((list) => list.map((it) => (it.id === id ? { ...it, on: on === true } : it))),
    /** For the ears: words that are worth recognising by their sound. */
    phrases: () => keep.get().filter(({ say, on }) => say && on).map(({ say }) => ({ text: say })),
    begin({ fresh = false } = {}) {
      checked = now()
      timer = timers.every(check, everyMs)
      timer?.unref?.()
      if (fresh) for (const item of keep.get()) if (item.on && item.when?.start) start(item)
    },
    /** Every look at the battery: below the line once, until it was charged again. */
    battery(percent, charging) {
      if (charging) return void (low = false)
      const due = keep.get().find(({ on, when }) => on && when?.battery >= percent)
      if (due && !low) {
        low = true
        start(due)
      }
    },
    check,
    stop: () => timers.stop(timer),
  }
}
