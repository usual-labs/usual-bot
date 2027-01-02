import { type NativeModule, requireOptionalNativeModule } from 'expo'

type Events = {
  /** How much of the file being fetched is here, from 0 to 1. */
  onShare: (fetching: { share: number }) => void
  /** What it made of the newest sound: tinyasr's own events, as JSON (`src/phone/tinyWords.ts`). */
  onWords: (heard: { token: number; events: string }) => void
}

declare class TinyEars extends NativeModule<Events> {
  /** Whether all of these are on this iPhone. */
  has(names: string[]): boolean
  /** Downloads a gzipped file, checks it's the very one asked for, and keeps it unpacked as `name`. */
  fetch(name: string, from: string, sha256: string): Promise<void>
  stopFetching(): void
  /** Deletes every other file. */
  keepOnly(names: string[]): Promise<void>
  /** Starts listening in one language. Why it couldn't is said by `finish`. */
  open(token: number, model: string, voices: string, language: string): void
  /** 16 kHz mono 16-bit sound. */
  push(pcm: Uint8Array): void
  /** The last events, once all the sound is heard. */
  finish(): Promise<string>
  close(): void
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<TinyEars>('TinyEars')
