/**
 * Port of UsualUI/Thread/TranscriptWindow.swift: the part of a long conversation that's built. Each
 * message in it is laid out, so a chat of a few hundred would open slowly. A conversation opens on
 * its newest 24 items and keeps that page at rest; older ones come only from Load earlier messages,
 * 72 shown rows at a time.
 *
 * A jump to a message far up shows the message and a few either side, apart from the newest ones
 * (`go`), and adds later ones as you scroll down to them.
 */
import type { BotExchange } from '@/model/chat/botTalk'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

type Items = readonly Pick<TranscriptItem, 'id'>[]

/** What counts as a row: tool lines the Simple view hides make none, and a folded exchange is one. */
export interface WindowRows {
  shown?: (index: number) => boolean
  exchanges?: readonly BotExchange[]
}

/** What a conversation opens with. */
export const windowFirst = 24
/** How near the newest the last lot down from a far jump's window joins them. */
export const windowJoinsNewest = 12
/** Shown rows one press of Load earlier messages adds. */
export const windowPress = 72
/** Shown rows kept above a jump's target, so the landing isn't at the top of what's built. */
export const windowJumpPad = 20
/** Shown rows built below a jump's target, in a window of its own. */
export const windowAround = 6
/** What scrolling down from a far jump adds at a time. */
export const windowPage = 30
/** A jump to a message no further than this from what's built builds what's between. */
export const windowNear = 24

export class TranscriptWindow {
  /** The earliest item shown; `null` shows the newest page. */
  private firstId: number | null = null
  /** The latest item shown, when that isn't the newest: a jump went far up. `null` runs to the end. */
  private lastId: number | null = null
  /** Where those two were when they were chosen, for when they're gone: item IDs don't rise down the chat, so an ID says nothing about where a missing item was. */
  private firstAt = 0
  private lastAt = 0
  /** Gone back to the newest page by the way back: it doesn't reach up to the NEW line the chat opened at, which may be anywhere above. */
  private leftOpening = false
  /** A far jump left a window of its own: End then puts the newest page back even once scrolling down has built to it. */
  private jumpedAway = false

  /** Where the shown items start. `including` keeps an item in view, such as the NEW line the chat opens at, with some shown rows above it. */
  start(items: Items, including: number | null = null, rows: WindowRows = {}): number {
    const newest = Math.max(items.length - windowFirst, 0)
    let start = newest
    if (this.firstId !== null) {
      // Undo can remove the first item shown; the one now in its place takes it.
      const at = items.findIndex((item) => item.id === this.firstId)
      start = at >= 0 ? at : this.firstAt < items.length ? this.firstAt : newest
    }
    const target = this.leftOpening || including === null ? -1 : items.findIndex((item) => item.id === including)
    if (target >= 0) start = Math.min(start, unsplit(before(target, windowJumpPad, rows), rows))
    return unsplit(start, rows)
  }

  /** Where the shown items end: past the last one, `items.length` when the newest is shown. */
  end(items: Items): number {
    if (this.lastId === null) return items.length
    // Undo can remove the last item shown; the one before it ends what's shown.
    const at = items.findLastIndex((item) => item.id === this.lastId)
    return Math.min((at >= 0 ? at : this.lastAt - 1) + 1, items.length)
  }

  /** The newest items aren't shown: a jump went far up and nothing has scrolled down to them. */
  hasLater(items: Items): boolean {
    return this.end(items) < items.length
  }

  /** End, Jump to latest or a message you send should put the newest page back. */
  needsNewestPage(items: Items): boolean {
    return this.hasLater(items) || (this.jumpedAway && this.start(items) < Math.max(items.length - windowFirst, 0))
  }

  /** Back to the newest page, held there so messages arriving at the end don't push the top ones out from under the reader. */
  reset(items: Items) {
    this.setFirst(Math.max(items.length - windowFirst, 0), items)
    this.lastId = null
    this.leftOpening = false
    this.jumpedAway = false
  }

  /** The way back from a window short of the newest: their page, and nothing up to the line the chat opened at, which would build every row between. */
  showNewest(items: Items) {
    this.reset(items)
    this.leftOpening = true
  }

  /**
   * Shows `target`, a message a jump goes to. One near what's shown joins it; one further away gets
   * a window of its own, and what was shown goes.
   */
  go(target: number, items: Items, rows: WindowRows = {}) {
    const index = items.findIndex((item) => item.id === target)
    if (index < 0) return
    const start = this.start(items, null, rows)
    const end = this.end(items)
    this.leftOpening = false
    if (index >= start && index < end) return
    const padded = unsplit(before(index, windowJumpPad, rows), rows)
    if (index < start && start - index <= windowNear) {
      this.setFirst(padded, items)
      return
    }
    const below = after(index, windowAround, items, rows)
    if (index < end || index - end >= windowNear) {
      this.setFirst(padded, items)
      this.jumpedAway = true
    }
    this.setLast(below, items)
  }

  /** Adds `count` earlier shown rows; `false` when there are none left to add. */
  showEarlier(count: number, items: Items, including: number | null = null, rows: WindowRows = {}): boolean {
    const start = this.start(items, including, rows)
    if (start <= 0) return false
    this.setFirst(unsplit(before(start, count, rows), rows), items)
    return true
  }

  /** Adds `count` later items; `false` when the newest are shown already. */
  showLater(count: number, items: Items): boolean {
    const end = this.end(items)
    if (end >= items.length) {
      this.lastId = null
      return false
    }
    this.setLast(end - 1 + count, items)
    return true
  }

  private setFirst(index: number, items: Items) {
    this.firstId = items[index]?.id ?? null
    this.firstAt = index
  }

  /** Ends the window at `index`, or at the newest when that's only a few away: those are built rather than left for a scroll to come to. */
  private setLast(index: number, items: Items) {
    this.lastId = index >= items.length - windowJoinsNewest ? null : items[index].id
    this.lastAt = index
  }
}

/** The item `count` shown rows before `index`, or the first. */
function before(index: number, count: number, { shown }: WindowRows): number {
  let at = index
  for (let counted = 0; at > 0 && counted < count; ) {
    at -= 1
    if (!shown || shown(at)) counted += 1
  }
  return at
}

/** The item `count` shown rows after `index`, or the last. */
function after(index: number, count: number, items: Items, { shown }: WindowRows): number {
  let at = index
  for (let counted = 0; at < items.length - 1 && counted < count; ) {
    at += 1
    if (!shown || shown(at)) counted += 1
  }
  return at
}

/** A folded exchange is one row: never start in its middle. */
function unsplit(index: number, { exchanges }: WindowRows): number {
  return exchanges?.find((exchange) => exchange.start <= index && index < exchange.end)?.start ?? index
}
