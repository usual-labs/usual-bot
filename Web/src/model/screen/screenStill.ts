/**
 * A still of the Bot's screen (`display.thumbnail`), one JPEG at a time over the page's socket, for the
 * Bot's Machine page. The live picture stays in the screen's own view.
 *
 * The Mac keeps the still on `BotScreen`; here it sits beside it, one per screen (`screenStill`),
 * so the screen's model stays as it is. The Mac also takes the live picture's newest frame as the
 * still while it's open; noVNC draws that frame in the view, so here the still is always asked for.
 */
import type { RPC } from '@/gateway/rpc'
import { Observable } from '@/model/observable'
import type { BotScreen } from '@/model/screen/botScreen'

/** Hermes's own app reads one per change; this is a still, not the live picture. */
export const stillIntervalMs = 15_000

export class ScreenStill extends Observable {
  /** The last picture, as a `data:image/jpeg;base64,…` address. */
  still: string | null = null
  /** When `still` was taken, in ms. */
  stillDate: number | null = null
  /**
   * Whether the gateway answers `display.thumbnail`; `null` until asked. Hermes's still came after
   * its screen, so a gateway can have one without the other.
   */
  offersStill: boolean | null = null
  /** How often each view in sight wants a new one, in ms. */
  private wants: number[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private unwatch: (() => void) | null = null

  constructor(
    readonly screen: BotScreen,
    private readonly link: () => RPC | null,
    private readonly intervalMs = stillIntervalMs
  ) {
    super()
    if (screen.isDemo) {
      // The demo's desktop is drawn, not streamed: its picture is the still.
      this.offersStill = true
      this.still = screen.demoImage
      this.stillDate = Date.now()
    }
  }

  /**
   * The chat can ask you to the Bot's computer: its screen is on, and the gateway has a still to
   * show. A gateway without `display.thumbnail` shows none of it.
   */
  get offersHandoff(): boolean {
    return this.screen.hasScreen && this.screen.status?.running === true && this.offersStill === true
  }

  /** Shown at full strength: the screen is on and the Bot has it, so Hermes sends new stills. */
  get isCurrent(): boolean {
    return this.screen.status?.running === true && this.screen.lease?.holder !== 'human'
  }

  /** What to say over the picture, if anything. */
  get note(): string | null {
    if (this.screen.status?.running === false) return 'Computer off'
    if (this.screen.lease?.holder === 'human') {
      // Hermes sends no still while a person is in control: it could show what they type.
      return this.screen.isYours ? 'You’re in control' : 'Someone else is in control'
    }
    if (this.still === null) return 'No picture yet'
    return null
  }

  /**
   * Reads one still. Hermes sends none while the screen is off, or while a person holds control
   * (the picture could show what they type), so the last still stays up.
   */
  async refreshStill() {
    const link = this.link()
    if (this.screen.isDemo || !link) return
    try {
      const reply = await link.request<Record<string, unknown> | null>('display.thumbnail', { profile: this.screen.profile })
      const url = reply?.data_url
      this.offersStill = true
      if (typeof url === 'string' && isImageAddress(url)) {
        this.still = url
        this.stillDate = Date.now()
      }
      this.changed()
    } catch (error) {
      if ((error as { code?: number }).code === -32601) {
        this.offersStill = false
        this.changed()
      }
    }
  }

  /** Reads `display.status`, and whether the gateway has a still when that isn't known yet. */
  async refreshWithStill() {
    await this.screen.refresh()
    if (this.offersStill === null && this.screen.hasScreen) await this.refreshStill()
  }

  /**
   * A still came into sight (`true`) or went (`false`). While any is in sight, one loop keeps them
   * all fresh, as often as the one that wants it most (`everyMs`), so two views of it don't each ask.
   */
  shown(shown: boolean, everyMs = this.intervalMs) {
    const before = this.everyMs
    if (shown) this.wants.push(everyMs)
    else if (this.wants.includes(everyMs)) this.wants.splice(this.wants.indexOf(everyMs), 1)
    if (this.wants.length === 0) {
      if (this.timer) clearTimeout(this.timer)
      this.timer = null
      this.unwatch?.()
      this.unwatch = null
    } else if (!this.unwatch) {
      // The screen's own changes (on, off, who has control) change the note over the picture.
      this.unwatch = this.screen.subscribe(() => this.changed())
      void this.keepFresh()
    } else if (this.timer && this.everyMs < before) {
      clearTimeout(this.timer)
      this.timer = null
      void this.keepFresh()
    }
  }

  private get everyMs(): number {
    return Math.min(...this.wants)
  }

  /** Nobody looks, or the gateway has no stills: nothing to keep fresh. */
  private get stopped(): boolean {
    return this.wants.length === 0 || this.offersStill === false
  }

  /**
   * Keeps the still fresh: now, then every `everyMs` while the screen is on. A screen that's off
   * answers with no picture, which still says the gateway has stills. Nothing is asked while the
   * page is out of sight.
   */
  private async keepFresh() {
    if (this.stopped) return
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    if (!hidden) {
      if (this.screen.status === null) await this.screen.refresh()
      if (this.screen.hasScreen && (this.screen.status?.running === true || this.offersStill === null)) await this.refreshStill()
    }
    if (this.stopped || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.keepFresh()
    }, this.everyMs)
  }
}

/** A picture's `data:image/…;base64,` address, and nothing else an `<img>` would load. */
export function isImageAddress(url: string): boolean {
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/u.test(url)
}

const stills = new WeakMap<BotScreen, ScreenStill>()

/** `screen`'s still, made when first asked for and kept with the screen. */
export function screenStill(screen: BotScreen, link: () => RPC | null): ScreenStill {
  let found = stills.get(screen)
  if (!found) {
    found = new ScreenStill(screen, link)
    stills.set(screen, found)
  }
  return found
}
