/** The Mac app's own update (Desktop/src/updates.ts), as this window hears it. A browser has none. */
import type { DesktopUpdate } from '@shared/desktopMac'
import { desktopMac } from '@/lib/desktop'
import type { AppModel } from '@/model/AppModel'
import { noteUpdateUsed, updateTimes } from '@/model/checkup/updateWait'
import { Observable } from '@/model/observable'

class MacUpdate extends Observable {
  state: DesktopUpdate | null = null
  /** You said Not Now: it goes in when the app quits, and waits in the sidebar until there's another or you look for one. */
  isPutOff = false
  /** The full window asks about it (`MacUpdateScreen`), or shows it going in. */
  isAsking = false
  isGoingIn = false
  /** You looked for it yourself, so it needn't wait for a quiet moment. */
  isWanted = false

  constructor() {
    super()
    desktopMac?.onUpdate((state) => this.show(state))
    void desktopMac?.update().then(
      (state) => this.show(state),
      () => undefined
    )
  }

  /** The version on its way, when you looked for it yourself. */
  get coming(): string | null {
    return this.state?.state === 'downloading' && this.state.isAsked ? this.state.version : null
  }

  /** What's ready to go in. */
  get ready() {
    return this.state?.state === 'ready' ? this.state : null
  }

  putOff() {
    this.isPutOff = true
    this.isAsking = false
    this.changed()
  }

  ask() {
    if (!this.ready || this.ready.isBack || this.isAsking) return
    this.isAsking = true
    this.changed()
  }

  /** Puts it in, once she has caught it on screen. */
  use(app: AppModel) {
    if (this.isGoingIn || !this.ready) return
    this.isGoingIn = true
    this.changed()
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setTimeout(() => {
      noteUpdateUsed(app)
      this.restart()
      // The app is gone by then, or it couldn't be.
      setTimeout(() => this.stayed(), 20_000)
    }, isCalm ? 0 : updateTimes.caughtMs)
  }

  private stayed() {
    this.isGoingIn = this.isAsking = false
    this.isPutOff = true
    this.changed()
  }

  readonly restart = () => desktopMac?.installUpdate()

  private show(state: DesktopUpdate) {
    // Check for Updates says it again when it's here already.
    this.isWanted = state.state === 'ready' && (this.coming !== null || this.ready?.version === state.version)
    this.state = state
    this.isPutOff = this.isAsking = this.isGoingIn = false
    this.changed()
  }
}

export const macUpdate = new MacUpdate()
