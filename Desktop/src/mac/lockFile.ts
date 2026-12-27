import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { DesktopLockDelay } from '../../../Web/shared/desktopTrials.js'
import { lockDelays, type LockSettings, type LockStore } from './appLock.js'

/** What `Keychain` gives: text sealed with the app's key in the Keychain. */
export interface Sealer {
  seal(text: string): Promise<string>
  open(sealed: string): Promise<string>
}

/**
 * The lock's setting. On, it's sealed with the app's Keychain key like the saved sign-ins, and a
 * file that doesn't open reads as locked. Off, only the delay is kept, unsealed, so a launch with the
 * lock off neither asks the Keychain nor draws the cover first. In the demo and the smoke test, which
 * never meet the Keychain, it's kept only while the app runs.
 */
export class LockFile implements LockStore {
  private memory: LockSettings | null = null

  constructor(
    private readonly path: string,
    private readonly keychain: Sealer | null
  ) {}

  get mayBeOn(): boolean {
    if (!this.keychain || !existsSync(this.path)) return false
    try {
      return typeof this.saved().sealed === 'string'
    } catch {
      return true
    }
  }

  async load(): Promise<LockSettings | null> {
    if (!this.keychain) return this.memory
    if (!existsSync(this.path)) return null
    const { sealed, delay } = this.saved()
    if (typeof sealed !== 'string') return { isOn: false, delay: delayFrom(delay) }
    const kept = JSON.parse(await this.keychain.open(sealed)) as Partial<LockSettings>
    return { isOn: kept.isOn === true, delay: delayFrom(kept.delay) }
  }

  async save(settings: LockSettings): Promise<void> {
    this.memory = settings
    if (!this.keychain) return
    const kept = settings.isOn ? { sealed: await this.keychain.seal(JSON.stringify(settings)) } : { delay: settings.delay }
    writeFileSync(`${this.path}.tmp`, JSON.stringify(kept), { mode: 0o600 })
    renameSync(`${this.path}.tmp`, this.path)
  }

  private saved() {
    return JSON.parse(readFileSync(this.path, 'utf8')) as { sealed?: unknown; delay?: unknown }
  }
}

const delayFrom = (value: unknown): DesktopLockDelay => lockDelays.find((delay) => delay === value) ?? 0
