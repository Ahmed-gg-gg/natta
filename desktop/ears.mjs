// Ears that stay open all day: finds speech in the microphone stream and writes it down with a
// small Arabic model that ships with Natta. Nothing is recorded to disk and nothing leaves the
// computer from here. Runs inside a worker thread (ears-worker.mjs).
export const RATE = 16000
const HISTORY = RATE * 32
// The detector counts samples in 32 bits, which overflow after 37 hours. Start again long before.
const FRESH_AFTER = RATE * 60 * 20
const BEFORE = Math.round(RATE * 0.32)
const AFTER = Math.round(RATE * 0.2)

/** The last half minute of sound, so a word is not cut where the detector noticed it. */
class History {
  #data = new Float32Array(HISTORY)
  total = 0
  push(samples) {
    for (let offset = 0; offset < samples.length;) {
      const at = this.total % HISTORY
      const count = Math.min(samples.length - offset, HISTORY - at)
      this.#data.set(samples.subarray(offset, offset + count), at)
      offset += count
      this.total += count
    }
  }
  slice(from, to) {
    const start = Math.max(0, this.total - HISTORY, from)
    const end = Math.min(this.total, to)
    const out = new Float32Array(Math.max(0, end - start))
    for (let done = 0; done < out.length;) {
      const at = (start + done) % HISTORY
      const count = Math.min(out.length - done, HISTORY - at)
      out.set(this.#data.subarray(at, at + count), done)
      done += count
    }
    return out
  }
}

/** Quiet microphones are common. Bring a soft voice up without touching a loud one. */
export function level(samples) {
  let peak = 0
  for (const value of samples) peak = Math.max(peak, Math.abs(value))
  if (peak < 0.004 || peak >= 0.35) return samples
  const gain = Math.min(12, 0.5 / peak)
  return samples.map((value) => value * gain)
}

/** Small models loop on noise: "نعم. نعم. نعم." or an endless letter. That is not speech. */
export function cleanTranscript(text) {
  const plain = String(text ?? '').normalize('NFC').replace(/<\|[^|]*\|>|[▁\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ufffd]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/[\p{L}\p{N}]/u.test(plain)) return ''
  const words = plain.split(' ').map((word) => word.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)
  if (words.length >= 4 && new Set(words).size <= Math.ceil(words.length / 4)) return ''
  if (/(\p{L})\1{5,}/u.test(plain)) return ''
  return plain
}

export function createEars({ sherpa, files, threads = 2, silence = 0.5, onSpeech = () => {}, onHeard = () => {} }) {
  const vad = new sherpa.Vad({
    sileroVad: { model: files.vad, threshold: 0.42, minSilenceDuration: silence, minSpeechDuration: 0.18, maxSpeechDuration: 18, windowSize: 512 },
    sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: 0,
  }, 40)
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { moonshine: { encoder: files.encoder, mergedDecoder: files.decoder }, tokens: files.tokens, numThreads: threads, provider: 'cpu', debug: 0 },
  })
  let history = new History()
  let speaking = false
  let rest = new Float32Array(0)

  function decode(samples) {
    if (samples.length < RATE * 0.12) return ''
    const stream = recognizer.createStream()
    stream.acceptWaveform({ sampleRate: RATE, samples: level(samples) })
    recognizer.decode(stream)
    return cleanTranscript(recognizer.getResult(stream).text)
  }

  function reset() {
    vad.clear?.()
    vad.reset?.()
    history = new History()
    rest = new Float32Array(0)
    if (speaking) onSpeech(speaking = false)
  }

  function finish() {
    while (!vad.isEmpty()) {
      // A copy: the worker may not keep memory that belongs to the native library.
      const segment = vad.front(false)
      vad.pop()
      const samples = history.slice(segment.start - BEFORE, segment.start + segment.samples.length + AFTER)
      const started = performance.now()
      onHeard({ text: decode(samples), samples, ms: performance.now() - started })
    }
  }

  return {
    decode,
    reset,
    push(chunk) {
      // The detector works in steps of 512 samples.
      const all = new Float32Array(rest.length + chunk.length)
      all.set(rest)
      all.set(chunk, rest.length)
      let offset = 0
      for (; offset + 512 <= all.length; offset += 512) {
        const step = all.subarray(offset, offset + 512)
        history.push(step)
        vad.acceptWaveform(step)
      }
      rest = all.slice(offset)
      const now = vad.isDetected()
      if (now !== speaking) onSpeech(speaking = now)
      finish()
      if (!speaking && history.total > FRESH_AFTER) reset()
    },
    flush() {
      vad.flush()
      finish()
      reset()
    },
  }
}
