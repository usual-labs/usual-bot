import { type NativeModule, requireOptionalNativeModule } from 'expo'

type Events = {
  /** The loudness, 0…1, and 16 kHz mono 16-bit sound as base64, about 20 times a second. */
  onHeard: (heard: { level: number; pcm: string }) => void
  /** The microphone stopped under the call and won't start again. */
  onGaveUp: () => void
  /** What the phone's own recognition has of the sentence you're saying: after a pause it starts over with the next. `closes`: that sentence is done (none in a build from before it was added). */
  onWords: (heard: { token: number; words: string; ended: boolean; closes?: boolean; domain: string | null; code: number | null }) => void
}

declare class CallSound extends NativeModule<Events> {
  askMicrophone(): Promise<boolean>
  askSpeech(): Promise<boolean>
  /** Takes the microphone and the speaker. `recording` keeps what's heard in a file, for dictation. */
  open(cancellingEcho: boolean, recording: boolean): Promise<{ cancelsEcho: boolean }>
  /** Gives them back. The recording's place, when there was one. */
  close(): Promise<string | null>
  setMuted(muted: boolean): void
  isSpeaking(): boolean
  playPCM16(pcm: Uint8Array, rate: number): void
  playClip(clip: Uint8Array, type: string): Promise<boolean>
  stopSpeaking(): void
  /** Recognises what's said on the phone. `false` when it can't in that language now. */
  hear(language: string, onDevice: boolean, token: number): boolean
  stopHearing(): void
  /** No more sound to hear: the last words come once more, with `ended`. */
  finishHearing(): void
  /** Says it in `voice` (iOS's name for it), or the language's best; done when all of it is queued to play. */
  say(text: string, language: string, speed: number, voice: string | null): Promise<boolean>
  openSession(): Promise<void>
  closeSession(): Promise<void>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<CallSound>('CallSound')
