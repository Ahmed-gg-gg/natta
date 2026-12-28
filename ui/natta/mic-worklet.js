// Collects a tenth of a second of sound before waking anyone up.
class NattaMic extends AudioWorkletProcessor {
  constructor() {
    super()
    this.size = Math.round(sampleRate / 10)
    this.buffer = new Float32Array(this.size)
    this.at = 0
  }
  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (let offset = 0; offset < channel.length;) {
      const count = Math.min(channel.length - offset, this.size - this.at)
      this.buffer.set(channel.subarray(offset, offset + count), this.at)
      this.at += count
      offset += count
      if (this.at === this.size) {
        this.port.postMessage(this.buffer, [this.buffer.buffer])
        this.buffer = new Float32Array(this.size)
        this.at = 0
      }
    }
    return true
  }
}
registerProcessor('natta-mic', NattaMic)
