import * as SecureStore from 'expo-secure-store'
import type { SavedState, State } from '@server/savedState'

/** Readable while the phone is locked, once it's been unlocked since starting; never leaves this phone. */
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }

/** The gateways and their sign-ins, in the iPhone's Keychain. Changes are saved one after another. */
export class KeychainState implements SavedState {
  private state: State | null = null
  private changes: Promise<unknown> = Promise.resolve()

  constructor(private readonly key = 'gateways') {}

  async read(): Promise<State> {
    if (this.state) return this.state
    const text = await SecureStore.getItemAsync(this.key, options)
    this.state ??= text ? (JSON.parse(text) as State) : { version: 1, gateways: [] }
    return this.state
  }

  update<T>(change: (state: State) => T | Promise<T>): Promise<T> {
    const run = this.changes.then(async () => {
      const state = await this.read()
      const result = await change(state)
      await SecureStore.setItemAsync(this.key, JSON.stringify(state), options)
      return result
    })
    this.changes = run.catch(() => undefined)
    return run
  }
}
