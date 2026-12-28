/**
 * Settings › Privacy's lock in the Mac app, as this window hears it. The app keeps the lock
 * itself (Desktop/src/mac/appLock.ts): a page covers itself, and asks. A browser has none.
 */
import type { DesktopLock } from '@shared/desktopMac'
import { desktopMac } from '@/lib/desktop'
import { Observable } from '@/model/observable'

class AppLock extends Observable {
  /** `null` where there's no lock to have. */
  state: DesktopLock | null = desktopMac?.lock?.atStart ?? null

  constructor() {
    super()
    desktopMac?.lock?.onChange((state) => {
      this.state = state
      this.changed()
    })
  }

  get isLocked(): boolean {
    return this.state?.isLocked ?? false
  }

  unlock() {
    void desktopMac?.lock?.unlock()
  }
}

export const appLock = new AppLock()
