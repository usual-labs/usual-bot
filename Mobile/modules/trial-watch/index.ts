import { type NativeModule, requireOptionalNativeModule } from 'expo'

/** A line Swift wrote: the phone's state, a freeze, the sound. */
export interface NativeLine {
  event: string
  fields: Record<string, number | string | boolean>
  at: number
}

export interface LogFile {
  name: string
  uri: string
  bytes: number
  isCurrent: boolean
}

/** The frames drawn while something moved. `late_percent` is how many should have come and didn't. */
export interface Frames {
  ms: number
  frames: number
  late: number
  late_percent: number
  worst_ms: number
}

declare class TrialWatch extends NativeModule<{ onLine: (line: NativeLine) => void }> {
  write(text: string, at: number): void
  sample(): Promise<void>
  framesStart(): Promise<void>
  framesStop(): Promise<Frames>
  /** This launch's log and the ones before it, newest first. */
  files(): Promise<LogFile[]>
  /** Whether the log is written: Settings › Diagnostics. */
  records(): boolean
  record(on: boolean): void
  /** Deletes the logs, and starts a new one if it records. */
  forget(): Promise<void>
  /** Everything in the log's folder as one zip, its address. */
  zip(): Promise<string>
  /** Asks iOS for time to finish something with the app off screen; `leave` gives it back. */
  stay(reason: string): Promise<number>
  leave(id: number): Promise<void>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<TrialWatch>('TrialWatch')
