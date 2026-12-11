/**
 * Port of the playback half of UsualUI/Call/CallAudio.swift: the Bot's voice in a call, queued
 * buffer after buffer so sentences play without gaps, and cut off at once when you speak over it.
 *
 * It plays in the microphone's AudioContext: one context for both, as the Mac uses one engine, so
 * the browser's echo cancellation knows what the speakers play and keeps the Bot from hearing itself.
 */
import { pcm16ToFloat } from '@/model/voice/pcm16'

export class CallPlayer {
  /** When the queued audio runs out, on the context's clock. */
  private next = 0
  private readonly sources = new Set<AudioBufferSourceNode>()
  /** Bumps when playback is cut short, so clips still decoding are dropped. */
  private generation = 0

  constructor(private readonly context: AudioContext) {}

  /** Something is playing, or queued to. */
  get isSpeaking(): boolean {
    return this.sources.size > 0
  }

  /** Queues the gateway's voice: 16-bit little-endian mono PCM at `sampleRate`. */
  playPCM16(pcm: Uint8Array, sampleRate: number) {
    const samples = pcm16ToFloat(pcm)
    if (!samples.length) return
    const buffer = this.context.createBuffer(1, samples.length, sampleRate)
    buffer.copyToChannel(samples, 0)
    this.queue(buffer)
  }

  /** Queues a whole clip of the gateway's voice, in any format the browser reads. `false` if it can't be read. */
  async playClip(audio: Uint8Array): Promise<boolean> {
    const generation = this.generation
    try {
      const buffer = await this.context.decodeAudioData(audio.slice().buffer)
      if (generation === this.generation) this.queue(buffer)
      return true
    } catch {
      return false
    }
  }

  /** Cuts the Bot off: drops everything queued. */
  stopSpeaking() {
    this.generation++
    for (const source of this.sources) {
      source.onended = null
      try {
        source.stop()
      } catch {
        // Not started yet.
      }
    }
    this.sources.clear()
    this.next = 0
  }

  private queue(buffer: AudioBuffer) {
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(this.context.destination)
    // A little ahead of now, so a buffer that arrives late doesn't click.
    const start = Math.max(this.next, this.context.currentTime + 0.02)
    source.start(start)
    this.next = start + buffer.duration
    this.sources.add(source)
    source.onended = () => {
      this.sources.delete(source)
      source.disconnect()
    }
  }
}
