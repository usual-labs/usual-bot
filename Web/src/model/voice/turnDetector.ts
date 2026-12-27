/**
 * Port of UsualUI/Call/TurnDetector.swift and UsualUI/Call/MicWatch.swift.
 *
 * When you start and stop talking, from the microphone's loudness alone: a Gateway call has no
 * recognizer in the page to say so, and a gateway that can't stream sends no words until the end.
 * Speech is a run of samples loud enough over the room's own quiet (`NoiseFloor`); the turn ends
 * after a quiet spell. Words from the gateway, when they come, count as speech too.
 */
export type TurnEvent = 'started' | 'ended'

/**
 * The microphone's own quiet, in dB: the quietest moment of the last few seconds, which drops at
 * once to a quieter room and climbs slowly to a louder one. Only live samples count: muted moments
 * aren't added, and after a gap (a mute, the Bot's turn) it climbs no faster than it would have in a
 * tenth of a second, so your first words after it aren't taken for the room.
 */
export class NoiseFloor {
  /** What a muted or empty buffer reads as. */
  static readonly silence = -100
  /** Quieter than any room: learnt from, it would count the room as a voice for seconds. */
  static readonly nothing = -90
  /** How far back the quietest moment is looked for, in seconds. */
  static readonly window = 4
  /** How fast it climbs to a louder room, in dB a second. */
  static readonly climb = 6
  /** How fast while you're talking: a sentence with no pause in 4 s doesn't become the room. */
  static readonly climbInTurn = 1
  /** The most time one step counts. */
  static readonly longestStep = 0.1

  /** `null` until the first sample. */
  decibels: number | null = null
  private recent: Array<{ time: number; decibels: number }> = []
  private last: number | null = null

  add(sample: number, time: number, climb: number = NoiseFloor.climb) {
    // A live microphone is never this quiet: it's no buffer yet, or one still settling.
    if (sample <= NoiseFloor.nothing) return
    this.recent.push({ time, decibels: sample })
    this.recent = this.recent.filter((moment) => time - moment.time <= NoiseFloor.window)
    const quietest = Math.min(...this.recent.map((moment) => moment.decibels))
    if (this.decibels !== null && quietest > this.decibels) {
      const elapsed = Math.min(Math.max(0, time - (this.last ?? time)), NoiseFloor.longestStep)
      this.decibels = Math.min(quietest, this.decibels + climb * elapsed)
    } else {
      this.decibels = quietest
    }
    this.last = time
  }

  /** Whether `sample` is clearly more than the room: something is making a sound. */
  isSound(sample: number): boolean {
    return sample >= Math.max((this.decibels ?? NoiseFloor.silence) + 6, TurnDetector.lowest)
  }
}

export class TurnDetector {
  /** How far over the room a voice is, in dB. */
  static readonly margin = 12
  /** The bar's limits, in dB: never so low that a hiss counts, never so high that a loud room can't be spoken over. */
  static readonly lowest = -55
  static readonly highest = -20
  /**
   * Talking over the Bot takes at least this, in dB: under it, its own voice leaking through echo
   * cancellation, a cough or typing would cut it off, and could come back as your message.
   */
  static readonly bargeInBar = -30
  /** The longest turn, in seconds: a room that never drops under the bar (wind, a car, music) still ends one. */
  static readonly longestTurn = 30
  /** The microphone settles as it starts: these first moments start no turn and teach the room nothing. */
  static readonly settling = 0.5
  /** How long a voice has to last to count: long enough that a cough or a click doesn't. */
  static readonly listenAfter = 0.15
  /** How long you must talk over the Bot to cut it off: longer, so a bit of its own voice that echo cancellation lets through doesn't. */
  static readonly bargeInAfter = 0.4

  startAfter = TurnDetector.listenAfter
  /** The quiet that ends a turn. */
  endAfter = 1.1

  readonly floor = new NoiseFloor()
  speaking = false
  /**
   * The last turn ran to `longestTurn`: no turn starts until a quiet moment, or a room that never
   * drops under the bar sends 30 s of it to speech-to-text again and again, and made-up words could
   * go as your message. Kept through `reset()`: it's the room.
   */
  waitsForQuiet = false
  /** The loudest moment of the turn under way, for the diagnostics. */
  peak = NoiseFloor.silence
  private loudSince: number | null = null
  private lastVoice = 0
  private turnStart = 0
  private firstSample: number | null = null

  /** What counts as a voice now, in dB. */
  get threshold(): number {
    return Math.min(Math.max((this.floor.decibels ?? NoiseFloor.silence) + TurnDetector.margin, TurnDetector.lowest), TurnDetector.highest)
  }

  /**
   * One loudness sample, in dB, at `time` (seconds, any clock that only goes forward). It's judged
   * against the room as it was before it; `overBot` while the Bot speaks, which takes a louder voice
   * to cut in (`bargeInBar`).
   */
  heard(decibels: number, time: number, overBot = false): TurnEvent | null {
    // Counted from the first live sample: before it there's no buffer yet.
    if (this.firstSample === null && decibels <= NoiseFloor.nothing) return null
    this.firstSample ??= time
    if (time - this.firstSample < TurnDetector.settling) return null
    const bar = overBot ? Math.max(this.threshold, TurnDetector.bargeInBar) : this.threshold
    const loud = decibels >= bar
    // While you talk the room climbs slowly: a long sentence's quietest sounds aren't the room.
    this.floor.add(decibels, time, this.speaking ? NoiseFloor.climbInTurn : NoiseFloor.climb)
    if (this.speaking) {
      this.peak = Math.max(this.peak, decibels)
      if (time - this.turnStart >= TurnDetector.longestTurn) {
        this.speaking = false
        this.loudSince = null
        this.waitsForQuiet = true
        return 'ended'
      }
    }
    return loud ? this.voice(time, decibels) : this.quiet(time)
  }

  /** A moment of the microphone muted: quiet, and nothing learnt about the room from it. */
  muted(time: number): TurnEvent | null {
    return this.quiet(time)
  }

  private voice(time: number, decibels: number): TurnEvent | null {
    this.lastVoice = time
    if (this.speaking || this.waitsForQuiet) return null
    this.loudSince ??= time
    if (time - this.loudSince < this.startAfter) return null
    this.speaking = true
    this.turnStart = time
    this.peak = decibels
    return 'started'
  }

  private quiet(time: number): TurnEvent | null {
    this.loudSince = null
    this.waitsForQuiet = false
    if (!this.speaking || time - this.lastVoice < this.endAfter) return null
    this.speaking = false
    return 'ended'
  }

  /** The gateway heard words at `time`: you're still talking. */
  heardWords(time: number) {
    if (this.speaking) this.lastVoice = Math.max(this.lastVoice, time)
  }

  /** Forgets the turn: the next sample starts afresh. The room stays as learnt. */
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
