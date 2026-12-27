/**
 * Links on their way to the page (`AppModel.open(_:)`): one waits here while the app is locked,
 * and until you're signed in, then opens.
 */
import type { AppLink } from '@/model/links/appLink'
import { Observable } from '@/model/observable'

/** A link, or an address of this page's own that a message holds. */
export type OpenedLink = AppLink | { kind: 'page'; path: string }

/** Someone leaning on a link shouldn't queue sheets for later. */
const mostWaiting = 10

export class LinkInbox extends Observable {
  private waiting: OpenedLink[] = []

  open(link: OpenedLink) {
    this.waiting = [...this.waiting, link].slice(-mostWaiting)
    this.changed()
  }

  /** Takes the links `wants` says yes to, in the order they came. */
  take(wants: (link: OpenedLink) => boolean): OpenedLink[] {
    const taken = this.waiting.filter(wants)
    // Not said to anyone: whoever takes them is the one who'd hear it.
    if (taken.length > 0) this.waiting = this.waiting.filter((link) => !taken.includes(link))
    return taken
  }
}

export const linkInbox = new LinkInbox()
