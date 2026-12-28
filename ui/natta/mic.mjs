// A microphone that stays open all day: picks a sensible device, notices when it disappears,
// falls silent or goes to sleep, and opens it again by itself.
const RATE = 16000
// Opening the microphone of a Bluetooth headset switches its music to telephone quality. With an
// always open microphone that would last all day, so another microphone is used when there is one.
const BLUETOOTH = /hands-?free|airpods|buds|bluetooth|\bbt\b|wh-1000|wf-1000|freebuds|bose qc|tour one/i
const PSEUDO = new Set(['default', 'communications', ''])

export const tidyLabel = (label) => String(label ?? '').replace(/^(?:Default|Communications|الافتراضي)\s*-\s*/i, '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim()

/** @param {{id: string, label: string}[]} devices @param {string} standard label of the system default */
export function chooseDevice(devices, wanted, standard = '') {
  const real = devices.filter(({ id }) => !PSEUDO.has(id))
  const chosen = real.find(({ id }) => id === wanted)
  if (chosen) return chosen
  const first = real.find(({ label }) => label === standard) ?? null
  if (!first || !BLUETOOTH.test(first.label)) return null
  return real.find(({ label }) => label && !BLUETOOTH.test(label) && !/stereo mix|what u hear|virtual|cable/i.test(label)) ?? null
}

const FAILURE = { NotAllowedError: 'blocked', SecurityError: 'blocked', NotFoundError: 'missing', OverconstrainedError: 'missing', NotReadableError: 'busy', AbortError: 'busy' }

export function createMic({ onSound, onState, media = navigator.mediaDevices, Context = AudioContext }) {
  let wanted = false
  let preferred = ''
  let run = 0
  let stream = null
  let context = null
  let soundAt = 0
  let loudAt = 0
  let retry = null
  let tries = 0
  let known = []
  let last = ''

  function tell(state, extra = {}) {
    const next = { state, devices: known, ...extra }
    const text = JSON.stringify(next)
    if (text === last) return
    last = text
    onState(next)
  }
  async function list() {
    const all = (await media.enumerateDevices().catch(() => [])).filter(({ kind }) => kind === 'audioinput')
    const standard = tidyLabel(all.find(({ deviceId }) => deviceId === 'default')?.label)
    known = all.filter(({ deviceId }) => !PSEUDO.has(deviceId)).map(({ deviceId, label }) => ({ id: deviceId, label: tidyLabel(label) }))
    return standard
  }
  function shut() {
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null
      track.stop()
    }
    stream = null
    void context?.close().catch(() => {})
    context = null
  }
  function again(delay) {
    clearTimeout(retry)
    retry = setTimeout(() => wanted && void open(), delay)
  }

  async function open() {
    const mine = ++run
    clearTimeout(retry)
    shut()
    if (!wanted) return
    if (!tries) tell('starting')
    try {
      const standard = await list()
      const device = chooseDevice(known, preferred, standard)
      const audio = { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true, ...(device && { deviceId: { exact: device.id } }) }
      let sound = await media.getUserMedia({ audio, video: false }).catch((error) => {
        // The chosen microphone is gone or refuses. Any working one is better than none.
        if (!device || error.name === 'NotAllowedError') throw error
        return media.getUserMedia({ audio: { ...audio, deviceId: undefined }, video: false })
      })
      if (mine !== run) return sound.getTracks().forEach((track) => track.stop())
      stream = sound
      const [track] = sound.getAudioTracks()
      // Labels are only known once the microphone may be used.
      await list()
      context = new Context({ sampleRate: RATE, latencyHint: 'playback' })
      await context.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url))
      if (mine !== run) return
      const node = new AudioWorkletNode(context, 'natta-mic', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' })
      const mute = new GainNode(context, { gain: 0 })
      const info = { label: tidyLabel(track.label), device: track.getSettings?.().deviceId ?? '' }
      soundAt = loudAt = Date.now()
      node.port.onmessage = ({ data }) => {
        if (mine !== run) return
        soundAt = Date.now()
        for (let i = 0; i < data.length; i += 7) {
          if (data[i] !== 0) {
            loudAt = soundAt
            break
          }
        }
        // Digital silence means a muted or blocked microphone. A quiet room is never exactly zero.
        tell(soundAt - loudAt > 6000 ? 'silent' : 'on', info)
        onSound(data)
      }
      context.createMediaStreamSource(sound).connect(node).connect(mute).connect(context.destination)
      await context.resume()
      track.onended = () => mine === run && again(300)
      tries = 0
    } catch (error) {
      if (mine !== run) return
      shut()
      tries++
      tell(FAILURE[error?.name] ?? 'busy')
      again(Math.min(15_000, 1500 * tries))
    }
  }

  // Sleep, a changed driver or another program can stop the sound without any event.
  setInterval(() => {
    if (!wanted || !context) return
    if (context.state !== 'running') void context.resume().catch(() => {})
    if (Date.now() - soundAt > 4000) void open()
  }, 2000)
  let settle = null
  media.addEventListener?.('devicechange', () => {
    clearTimeout(settle)
    // Windows reports several changes for one plugged cable.
    settle = setTimeout(() => wanted && void open(), 700)
  })

  return {
    set(on, device = '') {
      const same = on === wanted && device === preferred
      wanted = on
      preferred = device
      if (!on) {
        run++
        clearTimeout(retry)
        shut()
        tries = 0
        return tell('off')
      }
      if (!same || !stream) void open()
    },
  }
}
