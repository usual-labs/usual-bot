/** The Mac app's own update (Desktop/src/updates.ts), as this window hears it. A browser has none. */
import type { DesktopUpdate } from '@shared/desktopMac'
import { desktopMac } from '@/lib/desktop'
import { Observable } from '@/model/observable'

class MacUpdate extends Observable {
  state: DesktopUpdate | null = null
  /** You said Later: it goes in when the app quits, and nothing asks again until there's another or you look for one. */
  isPutOff = false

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

  /** A build made on somebody's own Mac looks for none. */
  get looks(): boolean {
    return this.state !== null && this.state.state !== 'off'
  }

  putOff() {
    this.isPutOff = true
    this.changed()
  }

  readonly restart = () => desktopMac?.installUpdate()

  private show(state: DesktopUpdate) {
    this.state = state
    this.isPutOff = false
    this.changed()
  }
}

export const macUpdate = new MacUpdate()
