/** Port of ChatRail.swift's `ChatOutline`: where each day of a long chat starts, and your messages in it. */
import { findPlain } from '@/model/search/chatFind'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

export interface OutlineDay {
  /** None for messages without a date. */
  day: { item: number; title: string } | null
  yours: { item: number; title: string }[]
}

/** A day starts at something said. */
const saidKinds = new Set(['user', 'assistant', 'member', 'routine', 'botMessage', 'background', 'pluginCard'])
const longest = 80

export function outlineOf(items: readonly TranscriptItem[], now = new Date()): OutlineDay[] {
  const days: OutlineDay[] = []
  let before: string | null = null
  for (const item of items) {
    if (item.date !== null && saidKinds.has(item.content.kind)) {
      const date = new Date(item.date)
      if (date.toDateString() !== before) days.push({ day: { item: item.id, title: dayTitle(date, now) }, yours: [] })
      before = date.toDateString()
    }
    if (item.content.kind !== 'user') continue
    if (days.length === 0) days.push({ day: null, yours: [] })
    const words = findPlain(item) ?? 'Attachment'
    const letters = [...words]
    days.at(-1)!.yours.push({ item: item.id, title: letters.length > longest ? `${letters.slice(0, longest).join('')}…` : words })
  }
  return days
}

/** "Today", "Yesterday", a weekday within a week, then the date, with its year once that's another. */
export function dayTitle(date: Date, now: Date): string {
  const midnight = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days > 1 && days < 7) return date.toLocaleDateString(undefined, { weekday: 'long' })
  return date.toLocaleDateString(undefined, date.getFullYear() === now.getFullYear() ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}
