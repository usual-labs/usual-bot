import type { SettingsFile } from './settings.js'

/**
 * Chromium starts its graphics process again after a crash, and after three soon after each other
 * draws without the graphics chip instead. It forgets that when the app closes, and after three
 * more the whole app ends. So the app remembers, and its next launch starts without it.
 *
 * Only for this version of Electron: a new one may have the fix, and gets to try again.
 */
const enough = 3
/** Chromium forgives a crash for each of these without another. */
const forgivenMs = 5 * 60_000

export class Graphics {
  /** This launch draws without the graphics chip: slower, and steady. */
  readonly isOff: boolean
  private recent = 0
  private last = 0

  constructor(
    private readonly settings: Pick<SettingsFile, 'get' | 'set' | 'flush'>,
    private readonly electron: string
  ) {
    this.isOff = settings.get().graphicsOffFor === electron
  }

  /** The graphics process ended by itself. True when that was once too often, and the next launch goes without. */
  crashed(now = Date.now()): boolean {
    this.recent = Math.max(0, this.recent - Math.floor((now - this.last) / forgivenMs)) + 1
    this.last = now
    if (this.isOff || this.recent < enough || this.settings.get().graphicsOffFor === this.electron) return false
    this.settings.set({ graphicsOffFor: this.electron })
    // At once: the app may not live to write it later.
    this.settings.flush()
    return true
  }

  /** For the next launch. */
  turnOn() {
    this.settings.set({ graphicsOffFor: null })
    this.settings.flush()
  }
}
