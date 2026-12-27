import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { CohereSpeech, Speech } from '../desktop/speech.mjs'
import { cohereModelFiles, detectVoiceFiles, getSpeechPack, normalizeSpeechLanguage, resolveSpeechSelection, whisperModelFiles } from '../desktop/speech-packs.mjs'

function pack(t, files = ['encoder.int8.onnx', 'encoder.int8.onnx.data', 'decoder.int8.onnx', 'tokens.txt', 'silero_vad.onnx']) {
  const dir = mkdtempSync(join(tmpdir(), 'natta-cohere-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(dir, { recursive: true })
  for (const name of files) writeFileSync(join(dir, name), 'x')
  return dir
}

function fakeSherpa(log) {
  return {
    Vad: class {
      queue = []
      acceptWaveform(samples) { this.queue.push(samples) }
      isEmpty() { return !this.queue.length }
      front() { return { start: 0, samples: this.queue[0] } }
      pop() { this.queue.shift() }
      flush() {}
      reset() {}
      clear() {}
    },
    OfflineRecognizer: class {
      constructor(config) { log.configs.push(config) }
      createStream() { return { acceptWaveform: (wave) => log.waves.push(wave.samples.length) } }
      decode() {}
      getResult() { return { text: 'افتح كروم' } }
    },
  }
}

test('Arabic picks Cohere and never falls back to Whisper Base', () => {
  assert.equal(normalizeSpeechLanguage('ar-EG'), 'ar')
  assert.equal(getSpeechPack('multilingual').languages.includes('ar'), false)
  const choose = (packs, chosen) => resolveSpeechSelection({ language: 'ar', pack: chosen, packs }).effectivePack
  assert.equal(choose({}), 'cohere')
  assert.equal(choose({ multilingual: true, 'zh-en': true }), 'cohere')
  assert.equal(choose({ qwen3: true }), 'qwen3')
  assert.equal(choose({ qwen3: true, cohere: true }), 'cohere')
  assert.equal(choose({ cohere: true }, 'qwen3'), 'qwen3')
  assert.equal(resolveSpeechSelection({ language: 'hi', packs: {} }).effectivePack, 'multilingual')
})

test('a Cohere folder is recognized, and an incomplete one is not', (t) => {
  const dir = pack(t)
  assert.equal(detectVoiceFiles(dir).pack, 'cohere')
  // The weights live in a second file that a partial copy can miss.
  assert.equal(cohereModelFiles(pack(t, ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokens.txt', 'silero_vad.onnx'])), undefined)
  assert.ok(whisperModelFiles(dir), 'Whisper detection is looser, so Cohere has to be checked first')
})

test('speech is padded so the last word survives, and the language is fixed at load', (t) => {
  const log = { configs: [], waves: [] }
  const heard = []
  const speech = new CohereSpeech(pack(t), (text, final) => heard.push([text, final]), 'fast', { sherpa: fakeSherpa(log), language: 'ar' })
  assert.equal(log.configs[0].modelConfig.cohereTranscribe.language, 'ar')
  speech.push(new Float32Array(4000).fill(0.1))
  assert.deepEqual(heard, [['افتح كروم', true]])
  assert.ok(log.waves[0] >= 4000 + 16000 * 0.6)
  assert.equal(speech.setLanguage('en'), true)
  assert.equal(log.configs[1].modelConfig.cohereTranscribe.language, 'en')
  assert.equal(speech.setLanguage('en'), false)
})

test('Speech uses the Cohere engine for its pack', (t) => {
  assert.equal(new Speech(pack(t), () => {}, 'normal', { pack: 'cohere', language: 'ar', sherpa: fakeSherpa({ configs: [], waves: [] }) }).engine, 'cohere')
})
