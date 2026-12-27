/**
 * Port of UsualUI/Call/CallWatch.swift.
 *
 * Keeps a call from sitting silent: sound with no turn for a while, or turns with no words, becomes
 * a line on the call that says what's wrong. Fed while the call listens.
 */

/** Where your turn is while a call listens: waiting for you, hearing you, or a turn with no words in it. */
export type CallEar = 'waiting' | 'hearing' | 'missed'

/**
 * `notHeard`: about six seconds of sound and no turn, too quiet for a Gateway call.
 * `noWords`: two turns running came back with no words, or were too short to have any.
 * `tooNoisy`: a turn ran to its 30 s cap and the room stayed as loud (`TurnDetector.waitsForQuiet`).
 */
export type CallNotice = 'notHeard' | 'noWords' | 'tooNoisy'

/** The line on the call: what's wrong and what to do. `hearingLanguage` is the language an on-device call listens for, by name. */
export function noticeText(notice: CallNotice, hearingLanguage?: string): string {
  switch (notice) {
    case 'notHeard':
      if (hearingLanguage) return `No words heard in ${hearingLanguage}. Check the language in call settings, or move closer to the microphone.`
      return 'Can’t tell your voice from the room. Speak up or move closer to the microphone.'
    case 'noWords':
      return 'No words heard twice running. Speak up or move closer to the microphone.'
    case 'tooNoisy':
      return 'Too noisy to tell when you’ve finished. Move somewhere quieter, or shield the microphone from wind.'
  }
}

export class CallWatch {
  /** How much sound, in seconds, with no turn before the call says so. */
  static readonly soundFor = 6
  /** A quiet spell this long starts the count again: it was a noise, not you. */
  static readonly quietFor = 4

  notice: CallNotice | null = null
  private sound = 0
  private lastSound: number | null = null
  private lastSample: number | null = null
  private emptyTurns = 0

  /**
   * A sample while listening with no turn under way: `isSound` if something is making a sound over
   * the room. Gives the notice when it's newly raised.
   */
  waiting(isSound: boolean, time: number): CallNotice | null {
    // A gap (the Bot's turn, a mute) isn't sound.
    const step = Math.min(Math.max(0, time - (this.lastSample ?? time)), 0.25)
    this.lastSample = time
    if (isSound) {
      this.sound += step
      this.lastSound = time
    } else if (time - (this.lastSound ?? time) >= CallWatch.quietFor) {
      this.sound = 0
    }
    if (this.sound < CallWatch.soundFor || this.notice !== null) return null
    this.notice = 'notHeard'
    return this.notice
  }

  /** Not listening for a while (the Bot's turn, or muted): the next sample starts afresh. */
  pause() {
    this.lastSample = null
  }

  /** A turn started: you're heard. */
  turnStarted() {
    this.sound = 0
    this.lastSound = null
    if (this.notice === 'notHeard') this.notice = null
  }

  /** A turn ended with `count` words. Gives the notice when it's newly raised. */
  turnEnded(count: number): CallNotice | null {
    if (count > 0) {
      this.emptyTurns = 0
      this.notice = null
      return null
    }
    this.emptyTurns++
    if (this.emptyTurns < 2 || this.notice === 'noWords') return null
    this.notice = 'noWords'
    return this.notice
  }
}

/** Counts the words in what was heard, for the diagnostics: never the words themselves. */
export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length
