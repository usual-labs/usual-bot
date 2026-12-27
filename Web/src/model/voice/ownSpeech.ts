/**
 * This device's own ears and voice, for dictation and calls that need neither the gateway's speech
 * nor anyone else's: Apple's recognizer and voices on the Mac (`macSpeech.ts`). A browser has none.
 */

/** How a recognition failed, as Apple names it. */
export interface HearingError {
  domain: string
  code: number
  reason: string
}

export interface Heard {
  /** Everything heard since the recognizer last started over; empty when it only ended. */
  words: string
  endsUtterance: boolean
  /** This hearing is over: after silence, about a minute, `finish`, or a failure. */
  ended: boolean
  error: HearingError | null
}

/** One recognition, fed by the microphone. */
export interface OwnHearing {
  /** `null` once it hears, or why it can't. Sound may be sent before. */
  readonly started: Promise<'permission' | 'unavailable' | null>
  /** 16 kHz mono 16-bit sound. */
  sound(pcm: Uint8Array): void
  /** No more sound: the last words come, with `ended`. */
  finish(): void
  /** Drops it: nothing more is heard. */
  stop(): void
}

/** What's off: the device doesn't let the app use it. */
export type SpeechOff = 'speech' | 'microphone'

export interface OwnSpeech {
  /** The device has yet to ask you about Speech Recognition or the microphone. */
  readonly isUndecided: boolean
  /** Asks the first time. `null` once both are allowed. */
  allow(): Promise<SpeechOff | null>
  /** `language` is a BCP 47 tag; `null` is the device's own. */
  hear(options: { language: string | null; onDevice: boolean }, heard: (heard: Heard) => void): OwnHearing
  /** Says one sentence through `sound`; done once all of it is there, or it's cut off. One at a time. */
  say(sentence: { text: string; language: string | null; voice: string | null; speed: number }, sound: (pcm: Uint8Array, rate: number) => void): Promise<void>
  /** Cuts it off. */
  hush(): void
  /** A language by name, for what's said about it. */
  languageName(tag: string | null): string
}

/** Where to turn on what's off, in words. */
export function speechOffText(off: SpeechOff): string {
  return off === 'speech'
    ? 'Speech recognition is off for Usual Bot Desktop. Allow it in System Settings › Privacy & Security › Speech Recognition, then try again.'
    : 'The microphone is off for Usual Bot Desktop. Allow it in System Settings › Privacy & Security › Microphone, then try again.'
}

/** Cancelled (216), asked to end (301), or nobody spoke (1110): an end that isn't worth a message. */
export const isQuietEnd = (error: HearingError) => error.domain === 'kAFAssistantErrorDomain' && [216, 301, 1110].includes(error.code)
