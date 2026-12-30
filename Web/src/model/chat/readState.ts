/**
 * They work on `ReadableItem`, the little of a transcript item read state needs, so the chat and
 * room ports can hand theirs over without this file knowing their shapes.
 */

/** What read state needs of a transcript item. */
export interface ReadableItem {
  id: string | number
  /**
   * What the item is: `user`, `assistant`, `output`, `background` (a background task's answer),
   * `routine` (a routine's result), `member` (a room member's message), or anything else.
   */
  kind: string
  /** The message's words, for kinds that have them. */
  text?: string
  /** When it was said, in ms; absent for one not dated yet. */
  date?: number | null
}

/** Kinds that count as unread news: a Bot's reply, a background task's answer, a routine's result, or a room member's message. */
export const newsKinds = new Set(['assistant', 'background', 'routine', 'member'])

/**
 * A message to go back to, kept by when it was said and its words: a reloaded transcript numbers
 * its items afresh, and gives a message that arrived live the gateway's time instead.
 */
export interface ReturnPoint {
  date: number | null
  text: string
}

/** The words of a message you can go back to. */
function messageText(item: ReadableItem): string | null {
  return ['user', 'assistant', 'output', 'background'].includes(item.kind) && typeof item.text === 'string' ? item.text : null
}

export function returnPointFor(item: ReadableItem | null | undefined): ReturnPoint | null {
  if (!item) return null
  const text = messageText(item)
  return text === null ? null : { date: item.date ?? null, text }
}

/** The item with these words said nearest this time. */
export function findReturnPoint(point: ReturnPoint, items: ReadableItem[]): ReadableItem['id'] | null {
  const when = point.date ?? Number.MAX_SAFE_INTEGER
  let best: ReadableItem | null = null
  for (const item of items) {
    if (messageText(item) !== point.text) continue
    if (!best || Math.abs((item.date ?? when) - when) < Math.abs((best.date ?? when) - when)) best = item
  }
  return best?.id ?? null
}

/**
 * Where the NEW line goes in a chat or room on screen, as in Grok: above the first reply that was
 * unread when you opened it, or the message you marked it unread from.
 */
export type NewLine =
  /** Replies after this time; `null` when the chat has no read time, so the last `count` replies. */
  | { kind: 'since'; date: number | null; count: number }
  /** The message Mark as Unread was chosen on. */
  | { kind: 'at'; point: ReturnPoint }

/** The item the line goes above, if it's still in `items`. */
export function newLineItem(line: NewLine, items: ReadableItem[]): ReadableItem['id'] | null {
  if (line.kind === 'at') return findReturnPoint(line.point, items)
  const news = items.filter((item) => newsKinds.has(item.kind))
  if (line.date !== null) return news.find((item) => (item.date ?? 0) > line.date!)?.id ?? null
  return (news.length >= line.count ? news[news.length - line.count] : news[0])?.id ?? null
}

/** When the newest of them was said, in ms; 0 with none. */
export function newestDate(items: readonly { date?: number | null }[]): number {
  return items.reduce((newest, { date }) => Math.max(newest, date ?? 0), 0)
}

/** Mark as Unread's message, which opening the chat jumps back to. The other lines are where a chat opens at its first new message. */
export function isReturnPointLine(line: NewLine | null): boolean {
  return line?.kind === 'at'
}

/** The unread replies of a chat or room becoming visible; `null` with none. */
function unreadLine(count: number, lastViewed: number | null): NewLine | null {
  return count > 0 ? { kind: 'since', date: lastViewed, count } : null
}

/**
 * The NEW line of one chat or room. It marks what was new when you arrived: placed as the chat comes
 * on screen with replies unread, or as it's opened, whichever is first, and stays while you're in it.
 * The window going to the back and coming to the front, the page hiding, or a sheet or panel over the
 * chat comes on screen again without leaving: the line stays, and only replies that arrived meanwhile
 * move it. Leaving (another chat or room taking this one's place, or this window closing) clears it
 * while the chat is hidden, unless it's Mark as Unread's. Coming back places a line only if replies
 * arrived meanwhile, above the first of them. Opening the chat again with none also clears it. A
 * window of its own (`again`) keeps the line.
 */
export class NewLineKeeper {
  line: NewLine | null = null
  /** Placed since the chat last came on screen. */
  placed = false
  /** Opened since it last came on screen. */
  private isOpen = false

  cameOnScreen(count: number, lastViewed: number | null) {
    const unread = unreadLine(count, lastViewed)
    if (!unread) return
    this.line = unread
    this.placed = true
  }

  wentOffScreen() {
    this.placed = false
    this.isOpen = false
  }

  /** Another chat or room took this one's place, or its window closed. Mark as Unread's line stays until the chat is opened again. */
  left() {
    if (isReturnPointLine(this.line)) return
    this.line = null
    this.placed = false
  }

  /**
   * Where opening the chat now goes: the line placed since it came on screen, else its unread replies.
   * The same before and after the chat comes on screen, which marks them read. `null` for Mark as
   * Unread's message, which the opening jumps to instead.
   */
  opening(count: number, lastViewed: number | null): NewLine | null {
    const line = this.placed ? this.line : unreadLine(count, lastViewed)
    return isReturnPointLine(line) ? null : line
  }

  /**
   * The chat was opened, before or after it came on screen: an older line goes, and Mark as Unread's
   * message, if it's still there, takes the line. Opened first, unread replies place the line here;
   * coming on screen then places the same one.
   */
  opened(point: ReturnPoint | null = null, count = 0, lastViewed: number | null = null, again = false) {
    const wasOpen = this.isOpen
    this.isOpen = true
    if (point) {
      this.line = { kind: 'at', point }
      this.placed = true
      return
    }
    if (this.placed && !wasOpen) return
    const unread = unreadLine(count, lastViewed)
    if (!unread && again) return
    this.line = unread
    this.placed = unread !== null
  }
}
