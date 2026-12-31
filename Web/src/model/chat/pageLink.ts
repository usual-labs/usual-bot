/**
 * What any page a Bot wrote may say to the app, whether it's a widget in a message or an artifact: that you
 * tapped it, a link to open, and a prompt for its Bot, which goes only right after a tap (`evaluateWidgetIntent`).
 */
import type { WidgetFrameMessage } from '@shared/widgetFrame'
import { evaluateWidgetIntent, tappedJustNow, undelivered, type WidgetAck } from '@/model/chat/widgetIntent'

export interface PageLinkHost {
  /** The chat the page's prompts go to; `null` in a room, where it can't talk back. */
  send: ((prompt: string) => Promise<WidgetAck>) | null
  open: (url: string) => void
  /** `performance.now()`, for tests. */
  now?: () => number
}

/** Only these open from a page, in the browser. */
export function openableURL(raw: string): string | null {
  try {
    const url = new URL(raw)
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

export class PageLink {
  /** When you last tapped or pressed a key in the page. */
  private tappedAt: number | null = null
  /** When the page last had a prompt let through, and the tap it used. */
  private lastSent: number | null = null
  private spentTap: number | null = null
  /** The tap that opened the last link. */
  private openedTap: number | null = null

  constructor(private readonly host: PageLinkHost) {}

  private get now(): number {
    return this.host.now?.() ?? performance.now()
  }

  /** A message from the frame's private port; `reply` answers a `send`. Any other kind is passed over. */
  receive(message: WidgetFrameMessage, reply: (id: number, ack: WidgetAck) => void) {
    switch (message?.type) {
      case 'tap':
        this.tappedAt = this.now
        return
      case 'open': {
        // A script can ask for one too, with anything in its address: only what you tapped opens, and once.
        const url = openableURL(String(message.url))
        if (!url || !tappedJustNow(this.now, this.tappedAt) || this.tappedAt === this.openedTap) return
        this.openedTap = this.tappedAt
        this.host.open(url)
        return
      }
      case 'send': {
        const id = Number(message.id)
        if (!this.host.send) {
          reply(id, undelivered('room', 'This page can’t send messages here.'))
          return
        }
        const outcome = evaluateWidgetIntent(message.body, this.now, this.tappedAt, this.spentTap, this.lastSent)
        if ('refused' in outcome) {
          reply(id, outcome.refused)
          return
        }
        this.lastSent = this.now
        this.spentTap = this.tappedAt
        void this.host.send(outcome.prompt).then(
          (ack) => reply(id, ack),
          () => reply(id, { ok: false, error: 'undelivered' })
        )
        return
      }
    }
  }

  /** A new page: a tap on the old one doesn't let it send. */
  reset() {
    this.tappedAt = null
  }
}
