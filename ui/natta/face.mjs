// Which face the island shows. Pure rules, so they can be tested without a window.
import { askText, doingText, spanText, doneText, engineText, NOTE, NOTE_TITLE, workText, writingText } from './copy.mjs'

// One line fits in the bar. Longer sentences get a card.
export const LINE = 40
/** How long a finished sentence stays: longer when there is more to read. */
export const stays = (text, base = 3000) => Math.min(16_000, base + Math.max(0, [...text].length - 14) * 60)

/** One finished sentence, for as long as it takes to read it. */
const told = (failed, text, key, at) => ({
  kind: failed ? 'error' : 'done', size: [...text].length > LINE ? 'card' : 'wide', title: [...text].length > LINE ? (failed ? 'منفعتش' : 'تمام') : text, text, key, until: at + stays(text, failed ? 5000 : 3000),
})

/** An answer with more to it than one sentence: a choice, other choices, points, sources. */
export const hasMore = (result) => Boolean(result && (result.best || result.others?.length || result.points?.length || result.message))
function answered(task, key) {
  const { result } = task
  const text = doneText(task)
  const long = hasMore(result) || [...text].length > LINE
  const size = [...text].length + (result.points ?? []).join('').length + (result.best ? 90 + (result.others?.length ?? 0) * 40 : 0)
  return { kind: 'done', size: long ? 'card' : 'wide', title: result.best ? 'لقيت لك الأحسن' : long ? 'نطّة' : text, text, key, result, until: task.at + (long ? Math.min(75_000, 9000 + size * 75) : stays(text, 4500)) }
}
const RINGS_MS = 3 * 60_000

const HELD = {
  condition: 'مش قادرة أتأكد إذا كانت موجودة. أكمّل باقي الحاجات؟',
  failed: 'الحاجة دي منفعتش. أكمّل الباقي؟',
}

export function faceOf({ view, open = false, speaking = false, now = Date.now(), dismissed = null }) {
  const { task, queue, voice, note, mic } = view
  const seen = (key) => dismissed === key
  const { ringing } = view
  if (ringing && !seen('ring' + ringing.id) && now - ringing.at < RINGS_MS && task.phase !== 'review')
    return { kind: 'ringing', size: 'card', title: ringing.late ? 'فات ميعاده' : 'تذكير', text: ringing.text || 'الميعاد جه.', key: 'ring' + ringing.id, until: ringing.at + RINGS_MS }
  if (task.phase === 'review') {
    const { spoken, ...question } = askText(task)
    // A question for the voice has no buttons, unless nobody can be heard.
    return { kind: 'review', size: 'card', ...question, ...(spoken && mic?.on && mic.state === 'on' && { spoken }), key: 'review' + task.id + (task.question?.what ?? '') }
  }
  if (queue?.held) return { kind: 'held', size: 'card', title: 'أكمّل؟', text: HELD[queue.held.reason] ?? HELD.failed, key: 'held' }
  if (task.phase === 'paused') return { kind: 'paused', size: 'card', title: 'وقفت', text: engineText(task.text), key: 'paused' }
  if (open) return { kind: 'open', size: 'card', title: 'أمرك', text: '', key: 'open' }
  if (voice === 'awake') return { kind: 'awake', size: 'wide', title: 'سامعاك…', key: 'awake' }
  if (view.writing && voice !== 'understanding') return { kind: 'writing', size: 'wide', title: writingText(view.writing), key: 'writing' }
  if (voice === 'understanding') return { kind: 'understanding', size: 'wide', title: 'بفهم كلامك…', key: 'understanding' }
  // Something small that she did on the side.
  if (note?.code === 'watch-asks') {
    const key = 'note' + note.id
    const until = note.at + stays(note.text, 9000)
    if (!seen(key) && now < until) return { kind: 'ringing', quietly: true, size: 'card', title: 'محتاجاك في حاجة', text: note.text, key, until }
  } else if (note?.text) {
    const failed = note.code === 'failed'
    const face = told(failed, failed ? engineText(note.text) : doneText(note), 'note' + note.id, note.at)
    if (!seen(face.key) && now < face.until) return face
  } else if (note) {
    const text = NOTE[note.code] ?? ''
    const key = 'note' + note.id
    if (text && !seen(key) && now - note.at < stays(text, 3600)) return { kind: 'note', size: [...text].length > LINE ? 'card' : 'wide', title: [...text].length > LINE ? NOTE_TITLE[note.code] ?? 'نطّة' : text, text, key, until: note.at + stays(text, 3600) }
  }
  if (['thinking', 'running'].includes(task.phase)) {
    const items = queue?.active ? queue.items : []
    const at = items.filter((item) => !['waiting', 'running'].includes(item.status)).length + 1
    return { kind: 'working', size: 'wide', title: task.doing ? doingText(task.doing) : task.phase === 'running' ? workText(task.text) : 'بشوف…', step: items.length > 1 ? `${Math.min(at, items.length)}/${items.length}` : '', key: 'working' }
  }
  if (task.phase === 'done' || task.phase === 'error') {
    const failed = task.phase === 'error'
    const face = !failed && task.result ? answered(task, task.phase + task.at) : told(failed, failed ? engineText(task.text) : doneText(task), task.phase + task.at, task.at)
    if (!seen(face.key) && now < face.until) return face
  }
  const quiet = !mic.on || mic.locked || ['blocked', 'missing', 'busy', 'silent'].includes(mic.state) || view.ears === 'missing'
  // What goes on by itself while she waits.
  const behind = view.back ?? []
  // What runs right now stands on the island with its time, as it does on a phone.
  const clock = view.film ? { title: spanText(now - view.film.since), live: 'film' }
    : view.timer && view.timer.at > now ? { title: spanText(view.timer.at - now + 999), live: 'timer', part: Math.max(0, Math.min(1, (view.timer.at - now) / Math.max(1, view.timer.at - view.timer.from))) }
      : view.live?.notes ? { title: `بكتب ${spanText(now - view.live.notes.since)}`, live: 'notes' } : view.live?.captions ? { title: 'بترجم', live: 'captions' } : null
  if (clock) return { kind: !quiet && speaking ? 'speaking' : 'idle', size: 'pill', quiet, busy: true, key: 'idle', ...clock }
  const title = behind.length > 1 ? `شغالة على ${behind.length}` : behind.length ? doingText(behind[0].doing ?? { stage: 'later' }) : view.watching?.why ? `${view.watching.chat} محتاجك` : view.watching ? `بتابع ${view.watching.chat}` : view.radio ? `♪ ${view.radio}` : 'نطّة'
  return { kind: !quiet && speaking ? 'speaking' : 'idle', size: 'pill', title, quiet, busy: Boolean(behind.length || view.watching || view.radio), key: 'idle' }
}

