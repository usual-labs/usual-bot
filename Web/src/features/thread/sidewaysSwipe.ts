/**
 * Port of UsualUI/Thread/TimeSwipe.swift's `SidewaysSwipe` and ReplySwipe.swift's numbers: what a
 * swipe over a conversation is, decided from the fingers' travel. One that starts sideways and to
 * the left shows each message's time, until they lift; to the right over a message that can be
 * replied to, that row follows. Anything else is the conversation's, or the sideways content's
 * under the fingers. Once decided, a swipe stays what it is.
 *
 * A page isn't told when fingers lift from a trackpad, only gets wheel events that go on coasting:
 * `WheelGesture` tells a new swipe from the last one's coasting.
 */
import type { TranscriptItem } from '@/model/chat/transcriptItem'

/** How far the times go: room for one. */
export const timesWidth = 64
/** How far a row goes before it resists, and lifting past it replies. */
export const replyReach = 56
/** Sideways over vertical, for a swipe to be sideways. */
const ratio = 1.5

/** A pull past `limit` goes on at a quarter of the fingers' pace. */
export const resisted = (distance: number, limit: number): number => (distance > limit ? limit + (distance - limit) / 4 : Math.max(distance, 0))

/** What a swipe can reply to: someone's words, not a tool's. On a phone also a routine's report and a background task's result, which look like the Bot's own bubbles. */
export function swipesToReply(item: Pick<TranscriptItem, 'content'>, phone: boolean): boolean {
  const { kind } = item.content
  return kind === 'user' || kind === 'assistant' || kind === 'member' || (phone && (kind === 'routine' || kind === 'background'))
}

export type SwipeMove = { kind: 'hold' } | { kind: 'pass' } | { kind: 'times'; distance: number } | { kind: 'reply'; distance: number }

/** What's under the fingers as they start. */
export interface UnderFingers {
  /** It scrolls sideways itself, with more to show the way a swipe to the left moves it: a code block or a table. */
  takesLeft?: boolean
  takesRight?: boolean
  /** A message that can be replied to. */
  canReply?: boolean
}

export class SidewaysSwipe {
  phase: 'deciding' | 'scrolling' | 'times' | 'reply' = 'deciding'
  /** The fingers' travel since the start, negative to the left and up. */
  x = 0
  y = 0

  /** `decideAfter`: how far the fingers go before it's decided; a few points say little about which way a hand is going. */
  constructor(
    private under: UnderFingers,
    /** `heldLater`: a browser that scrolled with a gesture's first event scrolls with the rest, so one that starts up or down is let go at once. */
    private options: { decideAfter: number; resistsTimes: boolean; heldLater: boolean } = { decideAfter: 4, resistsTimes: false, heldLater: false }
  ) {}

  moved(dx: number, dy: number): SwipeMove {
    if (this.phase === 'scrolling') return { kind: 'pass' }
    if (!this.options.heldLater && this.x === 0 && this.y === 0 && Math.abs(dy) > Math.abs(dx)) this.phase = 'scrolling'
    this.x += dx
    this.y += dy
    if (this.phase === 'deciding') {
      if (Math.abs(this.x) + Math.abs(this.y) < this.options.decideAfter) return { kind: 'hold' }
      const sideways = Math.abs(this.x) >= ratio * Math.abs(this.y)
      if (sideways && this.x < 0 && !this.under.takesLeft) this.phase = 'times'
      else if (sideways && this.x > 0 && this.under.canReply && !this.under.takesRight) this.phase = 'reply'
      else this.phase = 'scrolling'
    }
    switch (this.phase) {
      case 'times':
        return { kind: 'times', distance: this.options.resistsTimes ? resisted(-this.x, timesWidth) : Math.min(Math.max(-this.x, 0), timesWidth) }
      case 'reply':
        return { kind: 'reply', distance: resisted(this.x, replyReach) }
      default:
        return { kind: 'pass' }
    }
  }

  /** The fingers have gone far enough that lifting replies. */
  get replies(): boolean {
    return this.phase === 'reply' && this.x >= replyReach
  }
}

export type WheelStep = 'began' | 'moved' | 'coasting'

/** Wheel events this far apart are two gestures. */
const newGestureAfter = 150

export class WheelGesture {
  private last = Number.NEGATIVE_INFINITY
  private sizes: number[] = []
  private coasting = false

  /** What the event at `time` ms, moving by `size`, belongs to. */
  step(time: number, size: number): WheelStep {
    const before = this.sizes.at(-1) ?? 0
    const isNew = time - this.last > newGestureAfter || (this.coasting && size > before * 2 + 4)
    this.last = time
    if (isNew) {
      this.sizes = [size]
      this.coasting = false
      return 'began'
    }
    this.sizes = [...this.sizes.slice(-5), size]
    // Coasting only slows down, evenly; fingers hardly do for six events in a row.
    const slows = this.sizes.length === 6 && this.sizes.every((each, index) => index === 0 || each <= this.sizes[index - 1]) && size < this.sizes[0] * 0.8
    if (slows) this.coasting = true
    return this.coasting ? 'coasting' : 'moved'
  }
}
