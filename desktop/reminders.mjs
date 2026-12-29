// Reminders, alarms and timers. They are kept on this computer and survive a restart: Natta starts
// with Windows, so whatever came due while the computer was off is still told, only later.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MOST = 100
const LONGEST = 366 * 24 * 3_600_000
const STEP = 6 * 3_600_000 // timers longer than 24 days do not exist, and the clock may be changed

export function createReminders({ directory, onDue, now = Date.now, timers = { set: setTimeout, clear: clearTimeout }, forgetAfterMs = 24 * 3_600_000 }) {
  const file = join(directory, 'reminders.json')
  let list = []
  let timer = null
  let last = 0
  try {
    list = JSON.parse(readFileSync(file, 'utf8')).filter((it) => Number.isFinite(it?.at) && typeof it.text === 'string').slice(0, MOST)
  } catch {}

  function save() {
    try {
      writeFileSync(file + '.tmp', JSON.stringify(list), { mode: 0o600 })
      renameSync(file + '.tmp', file)
    } catch {}
  }
  function check() {
    timers.clear(timer)
    timer = null
    const time = now()
    const due = list.filter(({ at }) => at <= time)
    if (due.length) {
      list = list.filter(({ at }) => at > time)
      save()
      // Something from last week helps nobody.
      for (const item of due) if (time - item.at < forgetAfterMs) onDue({ ...item, late: time - item.at > 90_000 })
    }
    const next = Math.min(...list.map(({ at }) => at))
    if (Number.isFinite(next)) {
      timer = timers.set(check, Math.min(STEP, Math.max(20, next - now())))
      timer.unref?.()
    }
  }

  return {
    /** @returns {{id: number, at: number, text: string}|null} */
    add({ at, text = '', alarm = false, timer: counting = false }) {
      if (!Number.isFinite(at) || at - now() > LONGEST || at < now() - 60_000 || list.length >= MOST) return null
      const item = { id: (last = Math.max(last + 1, now())), at, text: String(text).slice(0, 200), ...(alarm && { alarm: true }), ...(counting && { timer: true, from: now() }) }
      list = [...list, item].sort((a, b) => a.at - b.at)
      save()
      check()
      return item
    },
    list: () => list.map((item) => ({ ...item })),
    /** Without an id everything that is still to come. */
    cancel(id) {
      const before = list.length
      list = id === undefined ? [] : list.filter((item) => item.id !== id)
      if (list.length !== before) save()
      check()
      return before - list.length
    },
    /** After starting, waking up, or when somebody set the clock. */
    check,
    stop: () => timers.clear(timer),
  }
}
