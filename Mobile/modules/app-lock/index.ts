import { type NativeModule, requireOptionalNativeModule } from 'expo'

export interface LockState {
  isOn: boolean
  /** How long you can be away before it locks, in seconds: 0, 60, 900 or 3600. */
  delay: number
  isLocked: boolean
  method: 'faceID' | 'touchID' | 'opticID' | 'passcode'
  /** The phone has a passcode, so there's something to ask for. */
  canAsk: boolean
}

declare class AppLock extends NativeModule<{ onChange: (state: LockState) => void }> {
  state(): Promise<LockState>
  turnOn(): Promise<void>
  /** Asks for Face ID or the passcode first. `false` when it stays on. */
  turnOff(): Promise<boolean>
  setDelay(seconds: number): Promise<void>
  setAppearance(appearance: 'system' | 'light' | 'dark'): Promise<void>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<AppLock>('AppLock')
