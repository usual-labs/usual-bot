/**
 * Port of UsualUI/Thread/DateLabels.swift's `DateLabels`.
 *
 * The dates between messages, as in Grok and Messages: one above the first message, and again
 * after a new day starts or an hour passes without a word.
 */
import type { TranscriptItem } from '@/model/chat/transcriptItem'

export const quietGap = 3600 * 1000

function sameDay(lhs: Date, rhs: Date): boolean {
  return lhs.getFullYear() === rhs.getFullYear() && lhs.getMonth() === rhs.getMonth() && lhs.getDate() === rhs.getDate()
}

/**
 * The label to show above each item that gets one, by item ID. Items with no date are passed over,
 * so an old cache without dates shows none.
 */
export function dateLabels(items: readonly Pick<TranscriptItem, 'id' | 'date'>[], now = new Date(), locale?: string): Map<number, string> {
  const labels = new Map<number, string>()
  let previous: Date | null = null
  for (const item of items) {
    if (item.date === null) continue
    const date = new Date(item.date)
    // Same conversation, still going.
    if (!(previous && sameDay(previous, date) && date.getTime() - previous.getTime() < quietGap)) labels.set(item.id, dateText(date, now, locale))
    previous = date
  }
  return labels
}

/** The time alone, for a message you point at. */
export function timeOf(date: Date | number, locale?: string): string {
  return new Date(date).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
}

/** "Today 12:27 PM", "Yesterday 9:05 AM", and anything older by its date: "Fri, Dec 18, 6:51 PM", with the year once it's another year's. */
export function dateText(date: Date, now = new Date(), locale?: string): string {
  const time = timeOf(date, locale)
  if (sameDay(date, now)) return `Today ${time}`
  if (sameDay(date, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return `Yesterday ${time}`
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric'
  return `${date.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', year })}, ${time}`
}
