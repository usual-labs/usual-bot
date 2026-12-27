/**
 * Port of HermesKit/Lock/AppLock.swift: Settings › Privacy's lock. Off until you turn it on, then
 * the app asks for Touch ID or the login password when you come back to it after `delay`, and at each
 * launch. Only what's on screen locks: replies, notifications and queued messages carry on.
 *
 * It also locks by itself once `delay` has passed while you're away, for a window left visible
 * behind another app. What opens while the app is away, such as the ⌥Space panel, calls `refresh` first.
 */
import type { DesktopLock, DesktopLockDelay } from '../../../Web/shared/desktopTrials.js'

export interface LockSettings {
  isOn: boolean
  delay: DesktopLockDelay
}

export interface LockStore {
  /** Whether it may be on: known at once, before the Keychain is asked. */
  readonly mayBeOn: boolean
  /** Throws when it can't be read yet. */
  load(): Promise<LockSettings | null>
  save(settings: LockSettings): Promise<void>
}

export interface LockOwner {
  method: DesktopLock['method']
  /** Whether this Mac can ask at all: it has a login password. */
  canAsk: boolean
}

export const lockDelays: readonly DesktopLockDelay[] = [0, 60, 900, 3600]

export class AppLock {
  isOn: boolean
  delay: DesktopLockDelay = 0
  /** Whether the windows show their cover instead of chats. */
  isLocked: boolean
  isAsking = false
  /** What this Mac asks for, once the helper has said. Until then it asks, never opens. */
  owner: LockOwner = { method: 'password', canAsk: true }
  /** When you first left, in seconds of `clock`. */
  private leftAt: number | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  /** The next return asks by itself; after a cancel, only the Unlock button does. */
  private asksOnReturn: boolean
  /** What was saved couldn't be read (macOS kept the Keychain's key): locked to be safe, and read again on the next return. */
  private unread: boolean

  constructor(
    private readonly store: LockStore,
    private readonly authenticate: (reason: string) => Promise<boolean>,
    private readonly changed: () => void,
    /** Seconds that count sleep and don't follow a clock set back: neither shortens the time away. */
    private readonly clock: () => number
  ) {
    // Every launch starts locked, before the setting itself is read.
    this.isOn = this.isLocked = this.asksOnReturn = store.mayBeOn
    this.unread = true
  }

  get state(): DesktopLock {
    const { isOn, delay, isLocked, isAsking, owner } = this
    return { isOn, delay, isLocked, isAsking, ...owner }
  }

  /** Reads what was saved. A failure leaves it as it started: locked, if it may be on. */
  async read() {
    if (!this.unread) return
    let saved: LockSettings | null
    try {
      saved = await this.store.load()
    } catch {
      return
    }
    if (!this.unread) return
    this.unread = false
    this.isOn = saved?.isOn ?? false
    this.delay = saved?.delay ?? 0
    if (this.isOn) this.changed()
    else this.open()
  }

  /** The app stopped being the active one, or the screen slept or locked. Time away counts from the first of these. */
  wentAway() {
    // Asking takes the app out of the front for a moment itself.
    if (!this.isOn || this.isLocked || this.isAsking || this.leftAt !== null) return
    this.leftAt = this.clock()
    this.schedule()
  }

  /** Time away starts again from now, after you used the app from another one (the ⌥Space panel). */
  restartAway() {
    if (!this.isOn || this.isLocked || this.isAsking) return
    this.leftAt = this.clock()
    this.schedule()
  }

  /** The app is back: it locks if you were away for `delay` or longer. */
  async cameBack() {
    if (this.unread) await this.read()
    this.refresh()
    this.stay()
  }

  /** Locks if you've been away for `delay` or longer. */
  refresh() {
    if (!this.isOn || this.isLocked || this.leftAt === null || this.clock() - this.leftAt < this.delay) return
    this.isLocked = true
    this.asksOnReturn = true
    this.stay()
    this.changed()
  }

  /** Asks to unlock, once per lock: a cancel leaves the cover and its Unlock button. */
  async askIfDue() {
    if (!this.asksOnReturn || !this.isLocked) return
    this.asksOnReturn = false
    await this.unlock()
  }

  /** Asks, and opens when you're you. A failure or a cancel leaves it locked. */
  async unlock(): Promise<boolean> {
    if (!this.isLocked) return true
    if (this.isAsking || !(await this.check('show your chats'))) return false
    this.open()
    return true
  }

  async turnOn() {
    if (this.isOn) return
    this.isOn = true
    this.changed()
    await this.save()
  }

  /** Asks first, so someone else at the Mac can't turn it off. */
  async turnOff(): Promise<boolean> {
    if (!this.isOn) return true
    if (this.isAsking || !(await this.check('turn off the lock'))) return false
    this.isOn = false
    this.open()
    await this.save()
    return true
  }

  async setDelay(delay: DesktopLockDelay) {
    this.delay = delay
    this.changed()
    await this.save()
  }

  /** The helper said what this Mac asks for. */
  setOwner(owner: LockOwner) {
    this.owner = owner
    this.changed()
  }

  private open() {
    this.isLocked = false
    this.stay()
    this.changed()
  }

  /** Not away any more. */
  private stay() {
    this.leftAt = null
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.refresh(), this.delay * 1000)
    this.timer.unref?.()
  }

  private async check(reason: string): Promise<boolean> {
    // With no login password there's nothing to ask for, and the cover says so.
    if (!this.owner.canAsk) return true
    this.isAsking = true
    this.changed()
    try {
      return await this.authenticate(reason)
    } finally {
      this.isAsking = false
      this.changed()
    }
  }

  private async save() {
    // Nothing to save over yet: the launch couldn't read what's there.
    if (this.unread) return
    await this.store.save({ isOn: this.isOn, delay: this.delay }).catch(() => undefined)
  }
}
