/**
 * The Mac's own ears and voice for the page (Desktop/src/mac/speech.ts, over the Swift helper):
 * Apple's speech recognition and its voices, "On this Mac" in Settings › Voice. The page keeps the
 * microphone and the speakers: sound goes over as 16-bit little-endian mono PCM, words and a voice
 * come back. There's none in a browser, nor in an app run from a checkout, which macOS won't let ask.
 */

export interface DesktopVoice {
  id: string
  name: string
  /** A BCP 47 tag. */
  lang: string
  /** 1 as it came, 2 Enhanced, 3 Premium. */
  quality: number
}

export interface DesktopSpeechLists {
  /** The Mac's own language: what "Follow System" and "Automatic" mean. */
  language: string
  /** The languages its speech recognizer knows, by name. */
  languages: Array<{ tag: string; name: string }>
  /** Best quality first, then by name. */
  voices: DesktopVoice[]
}

/** Both of macOS's: `undecided` while it has one still to ask about, else which one is off. */
export type DesktopSpeechPermission = 'undecided' | 'allowed' | 'speechOff' | 'microphoneOff'

/** Why a hearing couldn't start; `null` when it did. `unavailable`: no recognizer for the language now. */
export type DesktopHearProblem = 'permission' | 'unavailable' | null

export interface DesktopWords {
  token: number
  /** Everything heard since the recognizer last started over. */
  words?: string
  /** It closed an utterance: its next words start over. */
  endsUtterance?: boolean
  /** The hearing is over, after `error` if it failed. */
  ended?: boolean
  error?: { domain: string; code: number; reason: string }
}

export interface DesktopSaid {
  token: number
  pcm?: Uint8Array
  /** Samples a second in `pcm`. */
  rate?: number
  /** The sentence is said. */
  ended?: boolean
}

export interface DesktopSpeech {
  lists(): Promise<DesktopSpeechLists | null>
  /** Whether macOS lets the app use Speech Recognition and the microphone, without asking. */
  permission(): Promise<DesktopSpeechPermission>
  /** Has macOS ask the first time, for Speech Recognition and then the microphone; answers once the person has. */
  ask(): Promise<DesktopSpeechPermission>
  /** Hears what `sound` sends, under a number of the page's. `language` left out is the Mac's own. */
  hear(token: number, options: { language: string | null; onDevice: boolean }): Promise<DesktopHearProblem>
  /** 16 kHz sound. */
  sound(token: number, pcm: Uint8Array): void
  /** No more sound: the last words come, with `ended`. */
  finish(token: number): void
  /** Drops the hearing: nothing more comes. */
  stop(token: number): void
  onWords(handler: (words: DesktopWords) => void): () => void
  /** Says one sentence as sound. The next only once this one has `ended`: asked sooner, it cuts it short. */
  say(token: number, sentence: { text: string; language: string | null; voice: string | null; speed: number }): void
  /** Cuts the page's voice off. */
  hush(): void
  onSaid(handler: (said: DesktopSaid) => void): () => void
  /** The part of System Settings where macOS keeps the permission. */
  openSettings(pane: 'speech' | 'microphone'): void
}
