/**
 * Port of the read-state values in HermesKit/Chat/ChatThread+ReadState.swift (`ReturnPoint`) and
 * HermesKit/Chat/NewLine.swift (`NewLine`, `NewLineKeeper`).
 *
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

/**
 * The NEW line of one chat or room. It's placed as the chat comes on screen with replies unread,
 * and stays while you're in it: a window coming back to the front comes on screen again, but only
 * replies that arrived meanwhile move the line. Opening the chat again with none clears it.
 */
export class NewLineKeeper {
  line: NewLine | null = null
  /** Placed since the chat was last opened. */
  private placed = false

  cameOnScreen(count: number, lastViewed: number | null) {
    const unread: NewLine | null = count > 0 ? { kind: 'since', date: lastViewed, count } : null
    this.placed = unread !== null
    if (unread) this.line = unread
  }

  /**
   * The chat was opened, before or after it came on screen: an older line goes, and Mark as
   * Unread's message, if it's still there, takes the line.
   */
  opened(point: ReturnPoint | null = null) {
    if (point) this.line = { kind: 'at', point }
    else if (!this.placed) this.line = null
    this.placed = false
  }
}
