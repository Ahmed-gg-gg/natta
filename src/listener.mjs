// Decides what each spoken sentence means for Natta: her name, a request, an answer to her
// question, "وقفي", or somebody talking to somebody else. The microphone stays open all day, so
// the most important job here is doing nothing.
//
// Order of trust: an exact local command, then the same sounds as a local command, then a
// connected model that listens to the recording, then whatever the small recognizer wrote.
import { arabicControl, commandText, normalizeArabic, unfinishedArabic } from './arabic.mjs'
import { nearest } from './spoken.mjs'
import { findName, soundsLikeRequest } from './wake.mjs'
import { stopsWriting } from './writing.mjs'

export const AWAKE_MS = 8000
export const FOLLOW_MS = 7000
const JOIN_MS = 1700
const LEAD = ['يا نطة ', 'نطة ']

const SURE = '(?:ا+ه|اهه|ايوه|ايوا|ايواه|نعم|تمام|ماشي|اوك|اوكي|موافق|موافقه|متاكد|متاكده|متاكد جدا|مية في الميه|اكيد|طبعا|بالتاكيد|اعمليها|اعملها|اعمل|اعملي|نفذي|نفذ|يلا|كملي|كمل|دلوقتي|اقفل|اقفله|اقفليه|اقفلي|امسحي|امسحيه|امسحيها|ابعتي|ابعتيها|ابعتيه|ابعته|ابعتهم|امسحيهم|امسحهم|حدثي|حدثيهم|حدثهم|غيري|اتصلي|ادفعي|نزليه|نزليها|ثبتيه|ثبتيها|yes|ok|sure)'
const YES = new RegExp(`^(?:انا )?${SURE}(?: (?:يا نطه|نطه|انا|${SURE}))*$`)
const NO = /^(?:لا+|لاء|لا لا|لا شكرا|لا خلاص|الغي|الغيها|بلاش|سيبيها|سيبيه|سيبك|سيبه|لا بلاش|لا متقفليش|متقفليش|متقفليهوش|متعمليش|متعمليهاش|مش متاكد|مش عايز|لا مش عايز|استني|استني لا|وقفي|no)(?: يا نطه)?$/
const unfinished = (text) => unfinishedArabic(text) || unfinishedArabic(commandText(text))
const plain = (text) => normalizeArabic(text).replace(/[^\p{L}\p{N} ]+/gu, '').replace(/\s+/g, ' ').trim()

export function createListener({
  isKnown, phrases = () => [], hearing = null, context = () => ({}), onDictation = () => {}, onAwake = () => {}, onUnderstanding = () => {}, onRequest = () => {}, onAnswer = () => {}, onQuiet = () => {}, onStop = () => {},
  onLost = () => {}, onIgnored = () => {}, now = () => Date.now(), needName = () => true, useCloud = () => true, timers = { set: setTimeout, clear: clearTimeout },
} = {}) {
  let awakeUntil = 0
  let followUntil = 0
  let timer = null
  let held = null
  let work = Promise.resolve()
  let current = null
  let generation = 0

  const awake = () => now() < awakeUntil

  function sleep() {
    timers.clear(timer)
    timer = null
    awakeUntil = 0
    onAwake(false)
  }
  function wake(ms = AWAKE_MS) {
    awakeUntil = now() + ms
    timers.clear(timer)
    timer = timers.set(() => {
      if (current) return wake(1500)
      sleep()
    }, ms + 50)
    onAwake(true)
  }

  // A local command, written exactly or merely sounding like one.
  function local(text, whole, least) {
    if (text && isKnown(text)) return text
    const list = phrases()
    const match = nearest(whole ?? text, list, { lead: whole ? LEAD : [''], least, margin: 0.06 }) ?? (text ? nearest(text, list, { least, margin: 0.06 }) : null)
    // Shutting down on a guess would be unforgivable.
    return match && (!match.phrase.careful || match.score >= 0.78) ? match.text : null
  }

  function give(text, source, steps = null) {
    awakeUntil = 0
    timers.clear(timer)
    onAwake(false)
    followUntil = now() + FOLLOW_MS
    onRequest(text, { source, steps })
  }

  async function listenAgain(samples, guess, sure) {
    if (!hearing || !useCloud() || !hearing.available()) return null
    current = new AbortController()
    try {
      return await hearing.hear(samples, { guess, sure, signal: current.signal })
    } catch {
      return null
    } finally {
      current = null
    }
  }

  async function understand({ text, samples }, run) {
    const said = plain(text)
    const { asking = false, working = false, ringing = false, dictating = false, reply = null } = context()
    // She is writing after somebody. "نطة افتحي جوجل" is still a request, everything else belongs on the page.
    if (dictating) {
      const called = findName(text)
      const words = called?.level === 'sure' ? called.rest : ''
      if (!words || stopsWriting(text) || !(isKnown(words) || soundsLikeRequest(words))) return onDictation({ text, samples })
    }
    const name = findName(text)
    const bare = name ? plain(name.rest) : said
    // "أقفل المايك والكاميرا ولا أسيبهم؟": an answer in words of their own, without her name before it.
    if (reply) {
      if (reply(name ? name.rest : text)) return
      if (arabicControl(name ? name.rest : text) === 'stop') return onStop()
      const again = await listenAgain(samples, text, true)
      if (run !== generation) return
      if (!again || !reply(findName(again.text)?.rest ?? again.text)) return onIgnored(again?.text ?? text)
      return
    }
    if (asking) {
      if (YES.test(bare)) return onAnswer(true)
      if (NO.test(bare)) return onAnswer(false)
    }
    // "تمام", "خلاص", "شكرا": the reminder was heard.
    if (ringing && (YES.test(bare) || NO.test(bare) || /^(?:خلاص|شكرا|عرفت|حاضر|اسكتي|كفايه)$/.test(bare))) return onQuiet()
    if ((working || asking) && arabicControl(name ? name.rest : text) === 'stop') return onStop()

    const called = Boolean(name)
    const open = awake() || !needName()
    if (!called && !open) {
      // Right after a task people go on without repeating the name, but only a clear command counts.
      if (now() < followUntil && isKnown(text)) return give(text, 'follow')
      return onIgnored(text)
    }
    const request = name ? name.rest : text
    const sure = open || name?.level === 'sure' || soundsLikeRequest(request) || Boolean(local(request, name ? text : null, 0.72))
    const quick = local(request, name ? text : null, 0.72)
    if (quick && sure) return give(quick, 'local')
    if (sure && name && !request) return wake()

    // Not certain that she was called: ask the model that can hear, or let it go.
    if (!sure && !(hearing && useCloud() && hearing.available())) return onIgnored(text)
    if (sure) onUnderstanding(true)
    const heard = await listenAgain(samples, text, sure)
    if (run !== generation) return
    if (sure) onUnderstanding(false)
    if (heard) {
      const again = findName(heard.text)
      // Two listeners that know nothing of each other both heard something like her name before a request.
      const twice = name && again && (soundsLikeRequest(again.rest) || isKnown(again.rest))
      if (!sure && !heard.called && again?.level !== 'sure' && !twice) return onIgnored(heard.text)
      const words = (again ? again.rest : heard.text).trim()
      if (!words) return wake()
      if (asking && YES.test(plain(words))) return onAnswer(true)
      if (asking && NO.test(plain(words))) return onAnswer(false)
      if (arabicControl(words) === 'stop' && (working || asking)) return onStop()
      // Without a name in an open microphone only things said to an assistant count.
      if (!needName() && !again && !awake() && !heard.called && !isKnown(words) && !soundsLikeRequest(words)) return onIgnored(words)
      return give(words, 'cloud', heard.steps ?? null)
    }
    if (!sure) return onIgnored(text)
    const guess = local(request, name ? text : null, 0.6)
    if (guess) return give(guess, 'sound')
    if (!needName() && !name && !awake() && !soundsLikeRequest(request)) return onIgnored(text)
    // Two stray words are more often a misheard sentence than a request. Ask again instead of acting on them.
    if (soundsLikeRequest(request) || plain(request).split(' ').length >= 4) return give(request, 'raw')
    onLost()
    wake(5000)
  }

  function join(first, second) {
    const samples = new Float32Array(first.samples.length + second.samples.length)
    samples.set(first.samples)
    samples.set(second.samples, first.samples.length)
    return { text: first.text + ' ' + second.text, samples }
  }

  function run(sentence) {
    const id = generation
    work = work.then(() => (id === generation ? understand(sentence, id) : null)).catch(() => {})
    return work
  }

  return {
    /** One finished sentence from the ears: `{ text, samples }`. */
    heard(sentence) {
      if (!sentence?.text && context().dictating && sentence?.samples?.length > 16000 * 0.4) return run({ text: '', samples: sentence.samples })
      if (!sentence?.text) {
        // Something was said right after the name but nothing could be read. Listen to it properly.
        if (awake() && sentence?.samples?.length > 16000 * 0.4) return run({ text: '', samples: sentence.samples })
        return work
      }
      if (held) {
        const first = held
        timers.clear(first.timer)
        held = null
        return run(join(first.sentence, sentence))
      }
      // "افتحي جوجل و..." is not finished. Give the rest of the sentence a moment to arrive.
      const mine = !context().dictating && (awake() || findName(sentence.text))
      if (mine && unfinished(sentence.text)) {
        held = { sentence, timer: timers.set(() => {
          const late = held
          held = null
          if (late) void run(late.sentence)
        }, JOIN_MS) }
        return work
      }
      return run(sentence)
    },
    wake,
    sleep,
    isAwake: awake,
    /** Typing or a click replaces whatever was being understood. */
    cancel() {
      generation++
      current?.abort(Error('cancelled'))
      if (held) timers.clear(held.timer)
      held = null
      onUnderstanding(false)
      sleep()
    },
    idle: () => work,
  }
}
