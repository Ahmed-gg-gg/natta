// "نطة اكتبي ورايا": everything that is said is written into the program in front, sentence by sentence and
// in the order it was said, until "خلاص كتابة". What sounds like an instruction about the text is done.
import { writes } from '../src/writing.mjs'

const SILENCE_MS = 6 * 60_000
const ENTER = 0x0d
const BACKSPACE = 0x08
const CONTROL = 0x11
const MOST_BACK = 900
const SLIDES = /power ?point|powerpnt|impress/i

/**
 * @param {object} tools
 * `hear(samples, guess)` the exact words or null; `type(text)`; `strike(codes, held)`; `front()` what the program
 * in front calls itself; `blocked()` a reason why nothing may be written there, or ''.
 */
export function createScribe({ translate = async (text) => text, hear, type, strike, front = () => '', blocked = () => '', onState = () => {}, onEnd = () => {}, now = Date.now, timers = { set: setTimeout, clear: clearTimeout } }) {
  let on = null
  let line = Promise.resolve()
  let quiet = null
  const publish = (more = {}) => {
    if (on) Object.assign(on.view, more)
    onState(on ? { ...on.view } : null)
  }
  function wait(current) {
    timers.clear(quiet)
    quiet = timers.set(() => on === current && stop('quiet'), SILENCE_MS)
    quiet?.unref?.()
  }

  async function put(current, text) {
    // A line break is the Enter key. Programs treat a typed line-feed in every way there is.
    for (const [i, part] of text.split('\n').entries()) {
      if (on !== current) return
      if (i) await strike([ENTER])
      if (part) await type(part)
    }
    current.pieces.push(text)
    current.before = (current.before + text).slice(-20)
  }
  async function act(current, action) {
    if (on !== current) return
    const problem = blocked()
    if (problem) return stop(problem)
    if (action.undo) {
      const last = current.pieces.pop()
      if (!last) return
      const length = Math.min(MOST_BACK, [...last].length)
      for (let left = length; left > 0 && on === current; left -= 60) await strike(Array(Math.min(60, left)).fill(BACKSPACE))
      current.before = current.pieces.join('').slice(-20)
      return publish({ text: '', did: 'undo' })
    }
    if (action.slide) {
      // In PowerPoint this is a new slide and into its title, in a document a new page.
      const slides = SLIDES.test(front())
      await strike(slides ? [0x4d] : [ENTER], [CONTROL])
      if (slides) await strike([ENTER], [CONTROL])
      Object.assign(current, { pieces: [], before: '' })
      return publish({ text: '', did: 'slide' })
    }
    if (action.next) {
      const slides = SLIDES.test(front())
      await strike(slides ? [ENTER] : [0x28], slides ? [CONTROL] : [])
      Object.assign(current, { pieces: [], before: '' })
      return publish({ text: '', did: 'next' })
    }
    if (action.keys) {
      await strike(action.keys, action.held)
      if (action.drop === 'word') current.pieces.length = 0
      return publish({ text: '', did: action.say ?? 'done' })
    }
    if (!action.text) return
    await put(current, action.text)
    current.view.count++
    publish({ text: action.text.trim(), did: '' })
  }

  /** @param {{app?: string, after?: Promise<void>|null}} options nothing is written before `after`: the page still opens */
  function start({ app = '', after = null, to = '' } = {}) {
    stop()
    const mine = (on = { pieces: [], before: '', to, view: { text: '', did: '', app, ...(to && { to }), count: 0, since: now(), hearing: false, opening: Boolean(after) } })
    wait(mine)
    publish()
    if (after) line = line.then(() => after).then(async () => {
      if (on !== mine) return
      // The first empty place of a slide is its title.
      if (SLIDES.test(front())) await strike([ENTER], [CONTROL])
      publish({ opening: false })
    }).catch(() => on === mine && stop('page'))
  }
  function stop(reason = '') {
    if (!on) return false
    const { count } = on.view
    on = null
    timers.clear(quiet)
    publish()
    onEnd({ reason, count })
    return true
  }

  return {
    start, stop,
    active: () => Boolean(on),
    /** One finished sentence. Recordings are turned into words side by side, and written one after the other. */
    heard({ text, samples }) {
      const current = on
      if (!current) return line
      wait(current)
      // "سطر جديد", "خلاص كتابة": the small recognizer is good enough for these, and nobody has to wait.
      const quick = writes(text ?? '', { before: current.before })
      if (quick.stop) return void stop('asked')
      // Nothing read is not nothing said: somebody who hears better has to listen to it.
      const command = Boolean(text?.trim()) && (!quick.text || /^[\s.،؟!:؛()-]+$/.test(quick.text))
      const exact = command ? null : hear(samples, text ?? '').catch(() => null)
      if (exact) publish({ hearing: true })
      line = line.then(async () => {
        if (on !== current) return
        if (command) return act(current, quick)
        // Every pause looks like the end of a sentence to them. Whoever wants a full stop says so.
        const words = ((await exact) ?? text ?? '').replace(/[\s.،,]+$/, '')
        if (on !== current) return
        current.view.hearing = false
        let better = writes(words, { before: current.before })
        if (better.stop) return void stop('asked')
        // Said in Arabic, written in another language. What is an order stays one.
        if (current.to && better.text && /\p{L}/u.test(better.text)) {
          const other = await translate(words, current.to).catch(() => null)
          if (on !== current) return
          if (!other) return publish({ did: 'failed' })
          better = { text: (current.before && !/[\s(]$/.test(current.before) ? ' ' : '') + other }
        }
        await act(current, better)
      }).catch((error) => {
        if (on === current) publish({ hearing: false, did: 'failed' })
        onState(on ? { ...on.view } : null, error)
      })
      return line
    },
    idle: () => line,
  }
}
