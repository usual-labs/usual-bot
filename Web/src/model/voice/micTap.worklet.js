/** Port of the microphone tap (`installTap`) in UsualUI/Call/CallAudio.swift and Thread/GatewayRecording.swift. */
// The microphone's samples for Microphone (microphone.ts), posted in batches of about 40 ms so the
// page isn't woken 375 times a second. A file of its own, not a Blob: the page's script-src is
// 'self' (server/security.ts), and an AudioWorklet module loads under it.
class UsualBotTap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.batch = new Float32Array(2048)
    this.filled = 0
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel) {
      let offset = 0
      while (offset < channel.length) {
        const count = Math.min(channel.length - offset, this.batch.length - this.filled)
        this.batch.set(channel.subarray(offset, offset + count), this.filled)
        this.filled += count
        offset += count
        if (this.filled === this.batch.length) {
          this.port.postMessage(this.batch.slice())
          this.filled = 0
        }
      }
    }
    return true
  }
}

registerProcessor('usual-bot-tap', UsualBotTap)
