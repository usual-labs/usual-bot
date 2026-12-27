import { describe, expect, it } from 'vitest'
import { TimeStretch } from '@/model/voice/timeStretch'

const rate = 24_000
const tone = (seconds: number, hertz: number) => Float32Array.from({ length: seconds * rate }, (_, index) => 0.5 * Math.sin((2 * Math.PI * hertz * index) / rate))

function run(speed: number, sound: Float32Array, piece = 1_000): Float32Array {
  const stretch = new TimeStretch(rate, speed)
  const out: number[] = []
  for (let start = 0; start < sound.length; start += piece) out.push(...stretch.push(sound.subarray(start, start + piece)))
  out.push(...stretch.flush())
  return Float32Array.from(out)
}
const crossings = (sound: Float32Array) => sound.reduce((count, sample, index) => count + (index > 0 && sound[index - 1]! < 0 && sample >= 0 ? 1 : 0), 0)

describe('TimeStretch', () => {
  it.each([0.75, 1.25, 1.5, 2])('plays at %s× in that much less time, at the same pitch', (speed) => {
    const out = run(speed, tone(1, 220))
    expect(out.length / rate).toBeCloseTo(1 / speed, 1)
    const hertz = crossings(out) / (out.length / rate)
    expect(Math.abs(hertz - 220)).toBeLessThan(8)
    // No holes and no clipping where pieces meet.
    expect(Math.max(...out)).toBeLessThan(0.56)
  })

  it('leaves normal speed alone', () => {
    const sound = tone(0.1, 220)
    expect(new TimeStretch(rate, 1).push(sound)).toEqual(sound)
  })
})
