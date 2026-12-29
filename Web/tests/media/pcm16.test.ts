import { describe, expect, it } from 'vitest'
import { floatToPCM16, judgeSamples, levelOf, micDecibels, PCMJoiner, pcm16ToFloat, Resampler, samplesOf, wav } from '@/model/voice/pcm16'

const sine = (count: number, rate: number, frequency = 220, amplitude = 0.5) => Float32Array.from({ length: count }, (_, index) => amplitude * Math.sin((2 * Math.PI * frequency * index) / rate))

describe('PCM16', () => {
  it('converts floats to little-endian 16-bit samples and back, clipping at full scale', () => {
    const pcm = floatToPCM16(Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -2]))
    expect(pcm.length).toBe(14)
    expect(Array.from(samplesOf(pcm))).toEqual([0, 16383, -16383, 32767, -32767, 32767, -32767])
    const back = pcm16ToFloat(pcm)
    expect(back[1]).toBeCloseTo(0.5, 3)
    expect(back[2]).toBeCloseTo(-0.5, 3)
  })

  it('joins pieces cut in the middle of a sample', () => {
    const joiner = new PCMJoiner()
    const whole = floatToPCM16(sine(10, 16_000))
    const first = joiner.add(whole.subarray(0, 5))
    const second = joiner.add(whole.subarray(5))
    expect(first.length).toBe(4)
    expect(second.length).toBe(16)
    expect([...first, ...second]).toEqual([...whole])
  })

  it('tells a voice from noise and from quiet', () => {
    expect(judgeSamples(samplesOf(floatToPCM16(sine(4000, 16_000))))).toBe('speech')
    const noise = Float32Array.from({ length: 4000 }, (_, index) => (index % 2 ? 0.6 : -0.6) * ((index * 7919) % 13 > 6 ? 1 : -1))
    expect(judgeSamples(samplesOf(floatToPCM16(noise)))).toBe('noise')
    expect(judgeSamples(samplesOf(floatToPCM16(sine(4000, 16_000, 220, 0.01))))).toBe('quiet')
  })

  it('resamples 48 kHz to 16 kHz in any batch size, keeping the tone', () => {
    const resampler = new Resampler(48_000, 16_000)
    const input = sine(48_000, 48_000, 440)
    const out: number[] = []
    for (let start = 0; start < input.length; start += 1_000) out.push(...resampler.push(input.subarray(start, start + 1_000)))
    expect(Math.abs(out.length - 16_000)).toBeLessThanOrEqual(2)
    // Still a 440 Hz tone: zero crossings about 880 a second.
    let crossings = 0
    for (let index = 1; index < out.length; index++) if (Math.sign(out[index - 1]!) !== Math.sign(out[index]!)) crossings++
    expect(Math.abs(crossings - 880)).toBeLessThan(20)
  })

  it('resamples 44.1 kHz to 16 kHz without drifting', () => {
    const resampler = new Resampler(44_100, 16_000)
    let total = 0
    for (let batch = 0; batch < 100; batch++) total += resampler.push(new Float32Array(441)).length
    expect(Math.abs(total - 16_000)).toBeLessThanOrEqual(2)
  })

  it('wraps PCM in a 16 kHz mono WAV header', () => {
    const pcm = floatToPCM16(sine(160, 16_000))
    const file = wav(pcm)
    const view = new DataView(file.buffer)
    const text = (at: number) => new TextDecoder().decode(file.subarray(at, at + 4))
    expect(text(0)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + pcm.length)
    expect(text(8)).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint32(28, true)).toBe(32_000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(text(36)).toBe('data')
    expect(view.getUint32(40, true)).toBe(pcm.length)
    expect(file.length).toBe(44 + pcm.length)
  })

  it('measures loudness on a −50 dB scale', () => {
    const level = (samples: Float32Array) => levelOf(micDecibels(samples))
    expect(level(new Float32Array(100))).toBe(0)
    expect(level(Float32Array.from({ length: 100 }, () => 1))).toBeCloseTo(1, 2)
    const soft = level(sine(1600, 16_000, 220, 0.01))
    expect(soft).toBeGreaterThan(0)
    expect(soft).toBeLessThan(0.4)
  })
})
