/**
 * Port of UsualUI/Thread/ChatRail.swift's `ChatOutline`: a long chat's landmarks, where each day
 * starts and each of your messages, by how far through the loaded conversation it comes. A wide page
 * draws them as a rail beside the conversation, and a phone lists them in Go To.
 */
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { findPlain } from '@/model/search/chatFind'

export interface OutlineMark {
  item: number
  kind: 'day' | 'yours'
  /** The day ("Yesterday", "Mon, Oct 12"), or a line of your message. */
  title: string
  /** 0 at the oldest loaded item, 1 at the newest. */
  place: number
}

/** A day and your messages in it, for Go To. `day` is `null` for messages without a date. */
export interface OutlineSection {
  day: OutlineMark | null
  yours: OutlineMark[]
}

const titleLength = 80

export function outlineMarks(items: readonly TranscriptItem[], now = new Date(), locale?: string): OutlineMark[] {
  const marks: OutlineMark[] = []
  const last = Math.max(items.length - 1, 1)
  let previous: number | null = null
  items.forEach((item, index) => {
    const place = index / last
    if (item.date !== null && isMessage(item)) {
      const day = startOfDay(new Date(item.date))
      if (day !== previous) marks.push({ item: item.id, kind: 'day', title: outlineDay(new Date(item.date), now, locale), place })
      previous = day
    }
    if (item.content.kind === 'user') {
      const words = findPlain(item)
      const letters = words === null ? [] : Array.from(words)
      const title = words === null ? 'Attachment' : letters.length > titleLength ? `${letters.slice(0, titleLength).join('')}…` : words
      marks.push({ item: item.id, kind: 'yours', title, place })
    }
  })
  return marks
}

/** Enough to see the shape of a chat: more than one day, or a few messages of yours. */
export function isOutlineWorthShowing(marks: readonly OutlineMark[]): boolean {
  const days = marks.filter((mark) => mark.kind === 'day').length
  return days > 1 || marks.length - days > 2
}

export function outlineSections(marks: readonly OutlineMark[]): OutlineSection[] {
  const sections: OutlineSection[] = []
  for (const mark of marks) {
    if (mark.kind === 'day') sections.push({ day: mark, yours: [] })
    else if (sections.length === 0) sections.push({ day: null, yours: [mark] })
    else sections[sections.length - 1].yours.push(mark)
  }
  return sections
}

/** "Today", "Yesterday", "Monday" within a week, then "Mon, Oct 12", with the year once it's another year's. */
export function outlineDay(date: Date, now = new Date(), locale?: string): string {
  // Rounded: a day the clocks change on is an hour longer or shorter.
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days > 0 && days < 7) return date.toLocaleDateString(locale, { weekday: 'long' })
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' })
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' })
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Something said: yours, a Bot's or a room member's. A day starts at one of these. */
function isMessage(item: TranscriptItem): boolean {
  switch (item.content.kind) {
    case 'user':
    case 'assistant':
    case 'member':
    case 'routine':
    case 'botMessage':
    case 'background':
    case 'pluginCard':
      return true
    default:
      return false
  }
}
