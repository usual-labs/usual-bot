/**
 * Port of HermesKit/Voice/PCM16.swift, with the conversions UsualUI's GatewayRecording.swift and
 * GatewayCall.swift's `TurnTap.wav` do: 16-bit little-endian mono PCM, which the gateway's speech
 * streams take and give.
 */

/** What the gateway's speech-to-text hears: 16 kHz mono. */
export const speechRate = 16_000

/**
 * Joins 16-bit audio that arrives in pieces cut anywhere. Hermes forwards the provider's HTTP
 * chunks as they come, and they're often an odd number of bytes; read one on its own and its last
 * half-sample is lost, and every sample after it plays a byte out, as full-scale noise.
 */
export class PCMJoiner {
  private leftover: number | null = null

  /** The whole samples so far; a trailing half-sample waits for the next piece. */
  add(data: Uint8Array): Uint8Array {
    const extra = this.leftover === null ? 0 : 1
    const bytes = new Uint8Array(data.length + extra)
    if (this.leftover !== null) bytes[0] = this.leftover
    bytes.set(data, extra)
    if (bytes.length % 2 === 0) {
      this.leftover = null
      return bytes
    }
    this.leftover = bytes[bytes.length - 1]!
    return bytes.subarray(0, bytes.length - 1)
  }

  /** A new utterance: nothing carries over. */
  reset() {
    this.leftover = null
  }
}

/** Little-endian 16-bit samples in `data`. */
export function samplesOf(data: Uint8Array): Int16Array {
  const count = Math.floor(data.length / 2)
  const view = new DataView(data.buffer, data.byteOffset, count * 2)
  const samples = new Int16Array(count)
  for (let index = 0; index < count; index++) samples[index] = view.getInt16(index * 2, true)
  return samples
}

/**
 * Whether 16-bit audio sounds like a voice: a guard so a stream that's garbled anyway can't play
 * loud noise into someone's ear. A voice changes little from one sample to the next; noise doesn't,
 * so neighbouring samples barely correlate. `quiet` is too quiet to tell, and too quiet to hurt.
 */
export type PCMVerdict = 'speech' | 'noise' | 'quiet'

/** About −20 dB: quieter than this can't hurt, so it isn't judged. */
const loud = 0.1
/** Speech correlates at about 0.9 and noise near 0. */
const voice = 0.5

export function judgePCM16(data: Uint8Array): PCMVerdict {
  return judgeSamples(samplesOf(data))
}

export function judgeSamples(samples: Int16Array | number[]): PCMVerdict {
  if (samples.length < 2) return 'quiet'
  let previous = samples[0]! / 32_768
  let power = previous * previous
  let neighbours = 0
  for (let index = 1; index < samples.length; index++) {
    const value = samples[index]! / 32_768
    power += value * value
    neighbours += value * previous
    previous = value
  }
  if (Math.sqrt(power / samples.length) < loud) return 'quiet'
  return neighbours / power >= voice ? 'speech' : 'noise'
}

/** Mono float samples as 16-bit little-endian PCM, which the transcribe stream takes. */
export function floatToPCM16(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2)
  const view = new DataView(out.buffer)
  for (let index = 0; index < samples.length; index++) {
    const value = Math.max(-1, Math.min(1, samples[index]!))
    view.setInt16(index * 2, Math.trunc(value * 32_767), true)
  }
  return out
}

/** 16-bit PCM as floats, for the page's audio to play. */
export function pcm16ToFloat(data: Uint8Array): Float32Array<ArrayBuffer> {
  const samples = samplesOf(data)
  const out = new Float32Array(samples.length)
  for (let index = 0; index < samples.length; index++) out[index] = samples[index]! / 32_768
  return out
}

/**
 * Turns the microphone's rate (44.1 or 48 kHz) into 16 kHz, a buffer at a time, carrying where it
 * was between buffers so the joins don't click. Linear, and each output sample averages the input
 * it spans, which is enough for speech.
 */
export class Resampler {
  /** Input not used up yet, and where the next output sample starts in it. */
  private pending = new Float32Array(0)
  private position = 0

  constructor(
    readonly from: number,
    readonly to = speechRate
  ) {}

  push(input: Float32Array): Float32Array {
    if (this.from === this.to) return input.slice()
    const data = new Float32Array(this.pending.length + input.length)
    data.set(this.pending)
    data.set(input, this.pending.length)
    const step = this.from / this.to
    const out: number[] = []
    while (this.position + step <= data.length) {
      const start = Math.floor(this.position)
      const end = Math.floor(this.position + step)
      if (end > start + 1) {
        let sum = 0
        for (let index = start; index < end; index++) sum += data[index]!
        out.push(sum / (end - start))
      } else {
        const before = data[start]!
        const after = data[Math.min(start + 1, data.length - 1)]!
        out.push(before + (after - before) * (this.position - start))
      }
      this.position += step
    }
    const used = Math.floor(this.position)
    this.pending = data.slice(used)
    this.position -= used
    return Float32Array.from(out)
  }
}

/** 16 kHz mono 16-bit PCM in a WAV file, for uploading a call's turn. */
export function wav(pcm: Uint8Array, rate = speechRate): Uint8Array {
  const out = new Uint8Array(44 + pcm.length)
  const view = new DataView(out.buffer)
  const text = (offset: number, value: string) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + pcm.length, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, pcm.length, true)
  out.set(pcm, 44)
  return out
}

/** The loudness of a stretch of sound in dB: its RMS, −100 at the least. */
export function micDecibels(samples: Float32Array): number {
  if (!samples.length) return -100
  let sum = 0
  for (const sample of samples) sum += sample * sample
  return 20 * Math.log10(Math.max(Math.sqrt(sum / samples.length), 0.000_01))
}

/** The dots' height for a loudness, 0…1: −50 dB and under is flat. */
export const levelOf = (decibels: number) => Math.min(Math.max((decibels + 50) / 50, 0), 1)

export const micLevel = (samples: Float32Array) => levelOf(micDecibels(samples))

/** Bytes as base64, for a `data:` URL. */
export function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(binary)
}

/** The bytes of a `data:<type>;base64,<payload>` URL, and its type. */
export function decodeDataURL(url: string): { bytes: Uint8Array; type: string } | null {
  const comma = url.indexOf(',')
  if (!url.startsWith('data:') || comma === -1 || !url.slice(0, comma).endsWith(';base64')) return null
  try {
    const binary = atob(url.slice(comma + 1))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
    return { bytes, type: url.slice(5, comma).split(';')[0] ?? '' }
  } catch {
    return null
  }
}
