import { type NativeModule, requireOptionalNativeModule } from 'expo'

declare class OldApp extends NativeModule<Record<never, never>> {
  /** Everything today's app keeps, as JSON (`OldThings`). Rejects when any of it can't be read. */
  read(): Promise<string>
  /** Puts made-up things in the same places, for the rehearsal. */
  put(json: string): Promise<void>
  /** Takes them away, and the settings under `keys`. */
  clear(keys: string[]): Promise<void>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<OldApp>('OldApp')
