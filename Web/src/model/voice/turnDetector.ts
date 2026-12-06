/**
 * Port of UsualUI/Call/TurnDetector.swift and UsualUI/Call/MicWatch.swift.
 *
 * When you start and stop talking, from the microphone's loudness alone: a Gateway call has no
 * recognizer in the page to say so, and a gateway that can't stream sends no words until the end.
 * Speech is a run of loud samples; the turn ends after a quiet spell. Words from the gateway, when
 * they come, count as speech too.
 */
export type TurnEvent = 'started' | 'ended'

export class TurnDetector {
  /** How long a voice has to last to count: long enough that a cough or a click doesn't. */
  static readonly listenAfter = 0.15
  /** How long you must talk over the Bot to cut it off: longer, so a bit of its own voice that echo cancellation lets through doesn't. */
  static readonly bargeInAfter = 0.4

  /** Loudness, 0…1, that counts as a voice (about −30 dB). */
  threshold = 0.4
  startAfter = TurnDetector.listenAfter
  /** The quiet that ends a turn. */
  endAfter = 1.1

  speaking = false
  private loudSince: number | null = null
  private lastVoice = 0

  /** One loudness sample at `time` (seconds, any clock that only goes forward). */
  heard(level: number, time: number): TurnEvent | null {
    if (level >= this.threshold) {
      this.lastVoice = time
      if (this.speaking) return null
      const since = this.loudSince ?? time
      this.loudSince = since
      if (time - since >= this.startAfter) {
        this.speaking = true
        return 'started'
      }
      return null
    }
    this.loudSince = null
    if (this.speaking && time - this.lastVoice >= this.endAfter) {
      this.speaking = false
      return 'ended'
    }
    return null
  }

  /** The gateway heard words at `time`: you're still talking. */
  heardWords(time: number) {
    if (this.speaking) this.lastVoice = Math.max(this.lastVoice, time)
  }

  /** Forgets everything: the next sample starts afresh. */
  reset() {
    this.speaking = false
    this.loudSince = null
  }
}

/**
 * Notices a call's microphone stopping under it. On the Mac and iPhone the audio engine stops on
 * an interruption and nothing tells the tap; in a browser the track can end (`ended`, a device
 * unplugged) or go silent (`mute`, another app took it) the same way.
 */
export type MicAction = 'fine' | 'restart' | 'giveUp'

export class MicWatch {
  /** How long without audio counts as stopped; it comes about every 10 ms. */
  static readonly silence = 1
  /** Restarts in a row, with nothing heard between, before giving up. */
  static readonly restarts = 3

  private lastBuffer: number
  private lastRestart: number | null = null
  private failedRestarts = 0

  constructor(time: number) {
    this.lastBuffer = time
  }

  /** The microphone gave audio at `time` (seconds on a clock that only goes forward). */
  heardBuffer(time: number) {
    this.lastBuffer = time
    this.lastRestart = null
    this.failedRestarts = 0
  }

  check(running: boolean, time: number): MicAction {
    if (running && time - this.lastBuffer < MicWatch.silence) return 'fine'
    // A restart gets a moment to bring audio back before the next.
    if (this.lastRestart !== null && time - this.lastRestart < MicWatch.silence) return 'fine'
    if (this.failedRestarts >= MicWatch.restarts) return 'giveUp'
    this.failedRestarts++
    this.lastRestart = time
    return 'restart'
  }
}
