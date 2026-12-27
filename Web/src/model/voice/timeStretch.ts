/**
 * The Bot's voice faster or slower at the same pitch, where the Mac's call uses AVAudioUnitTimePitch
 * (UsualUI/Call/CallAudio.swift). WSOLA: short overlapping pieces of the sound are laid closer together
 * or further apart, each slid a little to where it fits what came before.
 */
export class TimeStretch {
  private readonly frame: number
  private readonly hop: number
  private readonly seek: number
  private readonly fade: Float32Array
  /** Sound not used up yet. */
  private input = new Float32Array(0)
  /** Where in `input` the next piece is looked for. */
  private position = 0
  /** The end of the last piece, still to be faded into the next. */
  private tail: Float32Array | null = null

  constructor(rate: number, readonly speed: number) {
    // 30 ms pieces, half overlapping, slid by up to 10 ms.
    this.hop = Math.round(rate * 0.015)
    this.frame = this.hop * 2
    this.seek = Math.round(rate * 0.01)
    this.fade = Float32Array.from({ length: this.hop }, (_, index) => 0.5 - 0.5 * Math.cos((Math.PI * (index + 0.5)) / this.hop))
  }

  /** The next of the voice in, what it makes out. */
  push(samples: Float32Array): Float32Array<ArrayBuffer> {
    if (this.speed === 1) return new Float32Array(samples)
    const joined = new Float32Array(this.input.length + samples.length)
    joined.set(this.input)
    joined.set(samples, this.input.length)
    this.input = joined
    const pieces: Float32Array[] = []
    while (this.position + this.frame + this.seek <= this.input.length) {
      const start = this.tail ? this.bestStart(this.tail) : 0
      const piece = new Float32Array(this.hop)
      for (let index = 0; index < this.hop; index++) {
        const next = this.input[start + index]!
        piece[index] = this.tail ? this.tail[index]! * (1 - this.fade[index]!) + next * this.fade[index]! : next
      }
      pieces.push(piece)
      this.tail = this.input.slice(start + this.hop, start + this.frame)
      this.position += Math.round(this.hop * this.speed)
    }
    const used = Math.max(0, Math.min(this.position - this.seek, this.input.length))
    this.input = this.input.slice(used)
    this.position -= used
    return joinSamples(pieces)
  }

  /** The last of it, when no more is coming. */
  flush(): Float32Array<ArrayBuffer> {
    const rest = this.tail ?? this.input
    this.tail = null
    this.input = new Float32Array(0)
    this.position = 0
    return new Float32Array(rest)
  }

  /** Where the sound lines up best with `tail`, near the place it should come from. */
  private bestStart(tail: Float32Array): number {
    let best = this.position
    let score = -Infinity
    for (let start = Math.max(0, this.position - this.seek); start <= this.position + this.seek; start += 2) {
      let sum = 0
      let energy = 1e-9
      for (let index = 0; index < this.hop; index += 4) {
        const sample = this.input[start + index]!
        sum += sample * tail[index]!
        energy += sample * sample
      }
      const fit = sum / Math.sqrt(energy)
      if (fit > score) {
        score = fit
        best = start
      }
    }
    return best
  }
}

function joinSamples(pieces: readonly Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length, 0))
  let offset = 0
  for (const piece of pieces) {
    out.set(piece, offset)
    offset += piece.length
  }
  return out
}
