/**
 * Port of the playback half of UsualUI/Call/CallAudio.swift: the Bot's voice in a call, queued
 * buffer after buffer so sentences play without gaps, and cut off at once when you speak over it.
 *
 * It plays in the microphone's AudioContext: one context for both, as the Mac uses one engine, so
 * the browser's echo cancellation knows what the speakers play and keeps the Bot from hearing itself.
 */
import { pcm16ToFloat } from '@/model/voice/pcm16'
import { TimeStretch } from '@/model/voice/timeStretch'

export class CallPlayer {
  /** When the queued audio runs out, on the context's clock. */
  private next = 0
  private readonly sources = new Set<AudioBufferSourceNode>()
  /** Bumps when playback is cut short, so clips still decoding are dropped. */
  private generation = 0
  /** How fast the Bot speaks, at its own pitch. A change counts from the next sound that arrives. */
  speed = 1
  private stretch: TimeStretch | null = null
  private stretchRate = 0

  constructor(private readonly context: AudioContext) {}

  /** Something is playing, or queued to. */
  get isSpeaking(): boolean {
    return this.sources.size > 0
  }

  /** Seconds queued and not played yet. */
  get queued(): number {
    return this.sources.size ? Math.max(0, this.next - this.context.currentTime) : 0
  }

  /** Queues the gateway's voice: 16-bit little-endian mono PCM at `sampleRate`. */
  playPCM16(pcm: Uint8Array, sampleRate: number) {
    const samples = this.stretched(pcm16ToFloat(pcm), sampleRate)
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
      if (generation === this.generation) this.queue(this.stretchedClip(buffer))
      return true
    } catch {
      return false
    }
  }

  private stretched(samples: Float32Array<ArrayBuffer>, rate: number): Float32Array<ArrayBuffer> {
    if (this.stretch?.speed !== this.speed || this.stretchRate !== rate) {
      this.stretch = this.speed === 1 ? null : new TimeStretch(rate, this.speed)
      this.stretchRate = rate
    }
    return this.stretch?.push(samples) ?? samples
  }

  /** A whole clip on its own: nothing carries over to the next. */
  private stretchedClip(clip: AudioBuffer): AudioBuffer {
    if (this.speed === 1) return clip
    const stretch = new TimeStretch(clip.sampleRate, this.speed)
    const parts = [stretch.push(clip.getChannelData(0)), stretch.flush()]
    const length = parts[0]!.length + parts[1]!.length
    if (!length) return clip
    const buffer = this.context.createBuffer(1, length, clip.sampleRate)
    buffer.copyToChannel(parts[0]!, 0)
    buffer.copyToChannel(parts[1]!, 0, parts[0]!.length)
    return buffer
  }

  /** Cuts the Bot off: drops everything queued. */
  stopSpeaking() {
    this.generation++
    this.stretch = null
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
