// Turns one spoken sentence into exact Egyptian words with a connected model that can listen.
// It is used only after the name was heard on this computer, and only for that one sentence.
import { BrainError, parseAnswer } from './brain.mjs'

const RATE = 16000

/** 16 kHz mono WAV, as base64. */
export function wavBase64(samples, rate = RATE) {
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
  return bytes.toString('base64')
}

export const HEARING_PROMPT = [
  'You write down what one person says to a computer assistant. The assistant is a woman called نطة (Natta).',
  'The speaker is usually Egyptian. Write the exact words in Egyptian Arabic, in Arabic letters. Do not translate, correct, answer or add anything.',
  'Write the names of apps, sites and people the way they are normally written (يوتيوب, جوجل, واتساب, كروم, فيسبوك). Write numbers as digits.',
  'The name can sound like نقطة, نطا or نتة. When it is used to call the assistant write it as نطة.',
  'Typical requests: "يا نطة افتحي يوتيوب", "وطي الصوت شوية", "دوري على سعر الدهب", "اقفلي الجهاز بعد ساعة". Other requests are just as likely.',
  'Return only JSON: {"text":"the words","called":true}. "called" is true only when the speaker calls the assistant by name. If nobody speaks clearly return {"text":"","called":false}.',
].join('\n')

export function createHearing(brain) {
  return {
    available: () => brain.hears(),
    /** @returns {Promise<{text: string, called: boolean}>} */
    async hear(samples, { guess = '', signal } = {}) {
      const { value } = await brain.ask({
        system: HEARING_PROMPT,
        text: guess ? `A small recognizer on this computer heard "${guess.slice(0, 200)}". It is often wrong. Trust the recording.` : 'Write down the recording.',
        audio: wavBase64(samples),
        quick: true,
        maxTokens: 1024,
        accept(answer) {
          const { text, called } = parseAnswer(answer)
          if (typeof text !== 'string') throw new BrainError('invalid')
          return { text: text.replace(/\s+/g, ' ').trim().slice(0, 600), called: called === true }
        },
      }, { kind: 'hear', signal, budgetMs: 9000 })
      return value
    },
  }
}
