// Nobody sees this page. It hears what the computer plays, or films the screen, and hands over what it has
// whenever it is asked. It has no way to reach the network.
let stream = null
let recorder = null
let film = []
let sound = null
let samples = []
let kept = 0

async function screen(audio) {
  stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio })
  return stream
}
const KINDS = ['video/mp4;codecs="avc1.640028,mp4a.40.2"', 'video/mp4;codecs="avc1.42E01F,mp4a.40.2"', 'video/mp4', 'video/webm;codecs="vp9,opus"', 'video/webm;codecs="vp8,opus"', 'video/webm']
window.film = async (audio) => {
  await screen(audio).catch(() => (audio ? screen(false) : Promise.reject(Error('no screen'))))
  const type = KINDS.find((kind) => MediaRecorder.isTypeSupported(kind))
  recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 })
  recorder.ondataavailable = ({ data }) => data.size && film.push(data)
  recorder.start(1000)
  return { type, audio: stream.getAudioTracks().length > 0 }
}
/** What was filmed since the last time. */
window.pieces = async () => new Uint8Array(await new Blob(film.splice(0)).arrayBuffer())
window.cut = () => new Promise((done) => {
  if (!recorder || recorder.state === 'inactive') return done(false)
  recorder.onstop = () => done(true)
  recorder.stop()
  for (const track of stream.getTracks()) track.stop()
})

/** The sound of the computer as 16,000 numbers a second. `file` stands in for it in automated checks. */
window.hear = async (file) => {
  sound = new AudioContext({ sampleRate: 16000 })
  let source
  if (file) {
    const player = Object.assign(new Audio(file), { loop: true })
    source = sound.createMediaElementSource(player)
    await player.play()
  } else {
    await screen(true)
    if (!stream.getAudioTracks().length) return false
    // Only the sound is wanted. The picture stays with the computer.
    for (const track of stream.getVideoTracks()) track.enabled = false
    source = sound.createMediaStreamSource(new MediaStream(stream.getAudioTracks()))
  }
  const ear = sound.createScriptProcessor(4096, 1, 1)
  ear.onaudioprocess = ({ inputBuffer, outputBuffer }) => {
    // Somebody who does not collect it for a minute does not get it any more.
    if (kept < 16000 * 60) samples.push(inputBuffer.getChannelData(0).slice()), (kept += 4096)
    outputBuffer.getChannelData(0).fill(0)
  }
  source.connect(ear)
  ear.connect(sound.destination)
  await sound.resume()
  return true
}
/** The loudest moment since the last time, and nothing else. */
window.loudness = () => window.heard().reduce((most, value) => Math.max(most, Math.abs(value)), 0)
window.heard = () => {
  const all = new Float32Array(kept)
  let at = 0
  for (const part of samples) all.set(part, at), (at += part.length)
  samples = []
  kept = 0
  return all
}
