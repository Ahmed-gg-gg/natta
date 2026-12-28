// A small recognizer on a noisy microphone writes "يا نقفت حي جوجل" for "يا نطة افتحي جوجل".
// The words are wrong but the sounds are nearly right. This compares sounds with the short list
// of things Natta can do by itself, so common requests work without a model and without waiting.
import { normalizeArabic } from './arabic.mjs'

// Letters that recognizers mix up, most of all in Egyptian speech.
const FAMILIES = ['تطدض', 'كقجغ', 'سصزظذثش', 'هحخعا', 'بفم', 'نملر', 'اويه']
const VOWELS = 'اويه'
const close = new Map()
for (const family of FAMILIES) for (const a of family) for (const b of family) if (a !== b) close.set(a + b, family === FAMILIES[0] || family === FAMILIES[1] || family === 'اويه' ? 0.3 : 0.45)

const swap = (a, b) => (a === b ? 0 : close.get(a + b) ?? 1)
const lose = (a) => (VOWELS.includes(a) ? 0.35 : 0.9)

export const soundsOf = (text) => normalizeArabic(text).replace(/[^\p{L}\p{N}]+/gu, '').replace(/(.)\1+/gu, '$1')

// The same few hundred phrases are compared with every sentence, all day.
const known = new Map()
function sounds(front, text) {
  const key = front + text
  let value = known.get(key)
  if (value === undefined) {
    if (known.size > 6000) known.clear()
    known.set(key, (value = soundsOf(key)))
  }
  return value
}

/** 1 for the same sounds, 0 for nothing in common. */
export function likeness(a, b) {
  if (!a || !b) return 0
  let row = [0]
  for (let j = 1; j <= b.length; j++) row[j] = row[j - 1] + lose(b[j - 1])
  const full = row[b.length]
  let own = 0
  for (let i = 1; i <= a.length; i++) {
    own += lose(a[i - 1])
    const next = [own]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j - 1] + swap(a[i - 1], b[j - 1]), row[j] + lose(a[i - 1]), next[j - 1] + lose(b[j - 1]))
    row = next
  }
  return Math.max(0, 1 - row[b.length] / Math.max(own, full))
}

/**
 * The closest of `phrases` to what was heard, or null. `lead` is what may stand in front of the
 * request ("يا نطة"), because the name and the first word often melt together.
 */
export function nearest(heard, phrases, { lead = [''], least = 0.74, margin = 0.05 } = {}) {
  const sound = soundsOf(heard)
  if (sound.length < 5) return null
  let best = null
  let second = 0
  for (const phrase of phrases) {
    const text = typeof phrase === 'string' ? phrase : phrase.text
    let score = 0
    for (const front of lead) score = Math.max(score, likeness(sound, sounds(front, typeof phrase === 'string' ? phrase : phrase.sound ?? text)))
    if (!best || score > best.score) {
      // Two spellings of the same request do not compete with each other.
      if (best && meaning(best.phrase) !== meaning(phrase)) second = best.score
      best = { phrase, text, score }
    } else if (score > second && meaning(best.phrase) !== meaning(phrase)) second = score
  }
  return best && best.score >= least && best.score - second >= margin ? best : null
}
const meaning = (phrase) => (typeof phrase === 'string' ? phrase : phrase.means ?? phrase.text)
