import type { DesktopTalkKey } from '../../../Web/shared/desktopTrials.js'

export const talkKeyLabels: Record<DesktopTalkKey, string> = { rightOption: 'Right ⌥', rightCommand: 'Right ⌘', rightControl: 'Right ⌃', fn: 'Fn' }

export const isTalkKey = (value: unknown): value is DesktopTalkKey => typeof value === 'string' && value in talkKeyLabels

/**
 * Port of App/macOS/PushToTalkKey.swift's `handle`: when a held key becomes push to talk. Held a
 * moment it starts listening, letting go sends, and another key or a click while it's down cancels,
 * so the key still works in shortcuts. It counts here, not in the page: a hidden page's timers come
 * up to a second late.
 */
export class HoldTimer {
  private arming: ReturnType<typeof setTimeout> | null = null
  private talking = false

  constructor(private readonly tell: (step: 'begin' | 'release' | 'cancel') => void) {}

  /** Right ⌥ is often held a moment before a letter, for "@" or "€" on many layouts. */
  static delay(key: DesktopTalkKey): number {
    return key === 'rightOption' ? 400 : 200
  }

  down(key: DesktopTalkKey, secure: boolean) {
    this.clear()
    // While a password field has the keyboard, letting go could send what it heard.
    if (secure) return
    this.arming = setTimeout(() => {
      this.arming = null
      this.talking = true
      this.tell('begin')
    }, HoldTimer.delay(key))
  }

  up() {
    this.clear()
    if (!this.talking) return
    this.talking = false
    this.tell('release')
  }

  other() {
    this.clear()
    if (!this.talking) return
    this.talking = false
    this.tell('cancel')
  }

  private clear() {
    if (this.arming) clearTimeout(this.arming)
    this.arming = null
  }
}
