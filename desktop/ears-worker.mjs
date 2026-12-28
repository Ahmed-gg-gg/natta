// Keeps the recognizer away from the main process, so the interface never waits for it.
import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import { createEars } from './ears.mjs'

export function runEars(port, options, load = () => createRequire(import.meta.url)('sherpa-onnx-node')) {
  const ears = createEars({
    ...options,
    sherpa: load(),
    onSpeech: (on) => port.postMessage({ type: 'speech', on }),
    onHeard: ({ text, samples, ms }) => port.postMessage({ type: 'heard', text, samples, ms }, [samples.buffer]),
  })
  port.on('message', ({ type, id, samples }) => {
    if (type === 'pcm') ears.push(samples)
    else if (type === 'decode') port.postMessage({ type: 'decoded', id, text: ears.decode(samples) })
    else if (type === 'reset') ears.reset()
    else if (type === 'flush') ears.flush()
    else if (type === 'close') port.close()
  })
  port.postMessage({ type: 'ready' })
}

if (parentPort) runEars(parentPort, workerData)
