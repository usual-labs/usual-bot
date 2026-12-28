import { type NativeModule, requireOptionalNativeModule } from 'expo'

declare class OldApp extends NativeModule<Record<never, never>> {
  /** Whether anything of the SwiftUI app's is still here. `locked`: iOS won't say before the phone's first unlock since it started. */
  state(): 'none' | 'some' | 'locked'
  /** Everything it keeps, as JSON (`OldFiles` in Web/src/model/moveOver.ts). Rejects when any of it can't be read. */
  read(): Promise<string>
  /** Deletes it. */
  clear(): Promise<void>
}

/** `null` in the tests. */
export const native = requireOptionalNativeModule<OldApp>('OldApp')
