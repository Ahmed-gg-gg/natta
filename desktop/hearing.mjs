// Turns one spoken sentence into exact Egyptian words with a connected model that can listen.
// It is used only after the name was heard on this computer, and only for that one sentence.
import { BrainError, parseAnswer } from './brain.mjs'
import { readSteps } from './mind.mjs'

const RATE = 16000

/** 16 kHz mono WAV. */
export function wavBytes(samples, rate = RATE) {
  const bytes = Buffer.alloc(44 + samples.length * 2)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(36 + samples.length * 2, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(rate, 24)
  bytes.writeUInt32LE(rate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) bytes.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2)
  return bytes
}
export const wavBase64 = (samples, rate) => wavBytes(samples, rate).toString('base64')

export const HEARING_PROMPT = [
  'You write down what one person says to a computer assistant. The assistant is a woman called نطة (Natta).',
  'The speaker is usually Egyptian. Write the exact words in Egyptian Arabic, in Arabic letters. Do not translate, correct, answer or add anything.',
  'Write the names of apps, sites and people the way they are normally written (يوتيوب, جوجل, واتساب, كروم, فيسبوك). Write numbers as digits.',
  'The name can sound like نقطة, نطا or نتة. When it is used to call the assistant write it as نطة.',
  'Typical requests: "نطة افتحي يوتيوب", "يا نطة اكتبي ورايا", "وطي الصوت شوية", "دوري على سعر الدهب", "اقفلي الجهاز بعد ساعة". Other requests are just as likely.',
  'Return only JSON: {"text":"the words","called":true}. "called" is true only when the speaker calls the assistant by name. If nobody speaks clearly return {"text":"","called":false}.',
].join('\n')

// Hearing and deciding in one question saves a whole trip to the model.
const TOGETHER = 'After writing the words down, also decide what to do for them, exactly as described below, and add it to the same JSON: {"text":"the words","called":true,"steps":[...]}. Leave steps out when nobody speaks clearly.\n\n'
// Words a service that only writes down speech should expect. It reads this as the text before, so it
// is left out while it is not certain that anybody called her: it would hear the name everywhere.
const HINT = 'نطة افتحي يوتيوب. نطة شغلي سورة البقرة. نطة اكتبي ورايا. نطة دوري على سماعة بلوتوث. وطي الصوت شوية. ابعتي لأحمد على الواتساب. اقفلي الجهاز.'
const HELP_MS = 900

/** @param {{use?: 'request'|'dictation'}} options for dictation nobody decides anything, and no name is expected */
export function createHearing(brain, { mind = null, context = () => ({}), use = 'request' } = {}) {
  /** The words by the quickest way there is, and what to do about them when the same model could say so. */
  async function hear(samples, options = {}) {
    if (!brain.writes?.()) return listen(samples, options)
    const race = new AbortController()
    const signal = AbortSignal.any([race.signal, ...(options.signal ? [options.signal] : [])])
    const written = brain.transcribe(wavBytes(samples), { signal, use, hint: options.sure === false || use === 'dictation' ? '' : HINT }).then((text) => {
      if (text === null) throw new BrainError('busy')
      return { text: text.replace(/\s+/g, ' ').trim().slice(0, 600), called: false }
    })
    // Somebody else listens as well when the quick one takes long or is out of its free limit.
    const heard = new Promise((go) => {
      const timer = setTimeout(go, use === 'dictation' ? HELP_MS * 4 : HELP_MS)
      written.catch(() => (clearTimeout(timer), go()))
    }).then(() => {
      signal.throwIfAborted()
      return listen(samples, { ...options, signal })
    })
    try {
      return await Promise.any([written, heard])
    } catch (error) {
      throw error.errors?.at(-1) ?? error
    } finally {
      race.abort(Error('lost'))
    }
  }
  return {
    available: () => brain.hears(),
    hear,
  }
  /** @returns {Promise<{text: string, called: boolean, steps?: object[]}>} */
  async function listen(samples, { guess = '', signal } = {}) {
    const { value } = await brain.ask({
      system: mind ? HEARING_PROMPT + '\n' + TOGETHER + mind.system : HEARING_PROMPT,
      text: (mind ? JSON.stringify(mind.context(context())) + '\n' : '') + (guess ? `A small recognizer on this computer heard "${guess.slice(0, 200)}". It is often wrong. Trust the recording.` : 'Write down the recording.'),
      audio: wavBase64(samples),
      quick: true,
      maxTokens: 1024,
      accept(answer) {
        const { text, called, steps } = parseAnswer(answer)
        if (typeof text !== 'string') throw new BrainError('invalid')
        let plan = null
        try {
          plan = steps ? readSteps({ steps }) : null
        } catch {}
        return { text: text.replace(/\s+/g, ' ').trim().slice(0, 600), called: called === true, ...(plan && { steps: plan }) }
      },
    }, { kind: 'hear', signal, budgetMs: 9000 })
    return value
  }
}
