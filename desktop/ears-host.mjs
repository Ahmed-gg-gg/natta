// Starts the ears in a worker and keeps them alive all day: a crash is followed by a new worker,
// and what is said while they wake up is kept, not lost.
import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { Worker as NodeWorker } from 'node:worker_threads'
import { EARS_FILES } from '../src/ears-pack.mjs'

const RATE = 16000
const KEEP = RATE * 12

export function findEars({ root, resources = process.resourcesPath, env = process.env, exists = existsSync } = {}) {
  for (const folder of [env.NATTA_EARS_DIR, resources && join(resources, 'ears'), join(root, 'vendor/ears')]) {
    if (folder && Object.keys(EARS_FILES).every((name) => name === 'LICENSE' || exists(join(folder, name)))) {
      return { vad: join(folder, 'silero_vad.onnx'), encoder: join(folder, 'encoder_model.ort'), decoder: join(folder, 'decoder_model_merged.ort'), tokens: join(folder, 'tokens.txt') }
    }
  }
  return null
}

export function createEarsHost({ files, Worker = NodeWorker, onSpeech = () => {}, onHeard = () => {}, onState = () => {}, onProblem = () => {}, timers = { set: setTimeout, clear: clearTimeout }, threads = Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2))) } = {}) {
  let worker = null
  let state = files ? 'off' : 'missing'
  let wanted = false
  let waiting = []
  let kept = 0
  let failures = 0
  let retry = null

  const tell = (next) => {
    if (state === next) return
    state = next
    onState(next)
  }

  function spawn() {
    tell('starting')
    const mine = new Worker(new URL('./ears-worker.mjs', import.meta.url), { workerData: { files, threads } })
    worker = mine
    mine.on('message', (message) => {
      if (worker !== mine) return
      if (message.type === 'ready') {
        failures = 0
        tell('ready')
        for (const samples of waiting) mine.postMessage({ type: 'pcm', samples }, [samples.buffer])
        waiting = []
        kept = 0
      } else if (message.type === 'speech') onSpeech(message.on)
      else if (message.type === 'heard') onHeard(message)
    })
    const lost = (why) => {
      if (worker !== mine) return
      worker = null
      if (wanted) onProblem('stopped: ' + (why?.message ?? 'exit ' + why))
      onSpeech(false)
      if (!wanted) return tell('off')
      // Do not give up, and do not spin: 1, 2, 4 ... 30 seconds.
      tell('starting')
      retry = timers.set(() => wanted && !worker && spawn(), Math.min(30_000, 1000 * 2 ** failures++))
    }
    mine.on('error', lost)
    mine.on('exit', lost)
  }

  return {
    get state() {
      return state
    },
    start() {
      wanted = true
      if (!files) return tell('missing')
      if (!worker && !retry) spawn()
    },
    stop() {
      wanted = false
      timers.clear(retry)
      retry = null
      waiting = []
      kept = 0
      const old = worker
      worker = null
      // Let the native library finish what it is doing. Killing it mid-way can take the app down.
      old?.postMessage({ type: 'close' })
      onSpeech(false)
      if (files) tell('off')
    },
    push(samples) {
      if (!wanted || !files) return
      if (state === 'ready' && worker) return worker.postMessage({ type: 'pcm', samples }, [samples.buffer])
      waiting.push(samples)
      kept += samples.length
      while (kept > KEEP) kept -= waiting.shift().length
    },
    /** After a pause in the sound (sleep, another microphone) old words must not join new ones. */
    reset() {
      waiting = []
      kept = 0
      worker?.postMessage({ type: 'reset' })
    },
    async dispose() {
      const old = worker
      this.stop()
      if (!old) return
      await Promise.race([new Promise((gone) => old.once('exit', gone)), new Promise((late) => setTimeout(late, 1500))])
    },
  }
}
