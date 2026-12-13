/**
 * Port of UsualUI/Contacts/ChatSnoozing.swift's `SnoozeWording`: how a snooze is put in words.
 */
import type { SnoozeLength } from '@/model/sidebar/snoozes'

const dayMs = 86_400_000
const startOfDay = (time: number) => {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}
/** Whole days from `from`'s day to `to`'s, by the calendar. */
export const daysBetween = (from: number, to: number) => Math.round((startOfDay(to) - startOfDay(from)) / dayMs)

export const timeOf = (time: number, locale?: string) => new Date(time).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })

export function snoozeChoice(length: SnoozeLength): string {
  switch (length) {
    case 'hour':
      return 'For an Hour'
    case 'tomorrow':
      return 'Until Tomorrow'
    case 'nextWeek':
      return 'Until Next Week'
  }
}

/** "until 3:40 PM", "until tomorrow, 9:00 AM", "until Monday, 9:00 AM", or a date further off. */
export function snoozedUntilWords(date: number, now = Date.now(), locale?: string): string {
  const time = timeOf(date, locale)
  const days = daysBetween(now, date)
  if (days <= 0) return `until ${time}`
  if (days === 1) return `until tomorrow, ${time}`
  if (days < 7) return `until ${new Date(date).toLocaleDateString(locale, { weekday: 'long' })}, ${time}`
  return `until ${new Date(date).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}, ${time}`
}

/** A snoozed row's line in place of its preview: "Snoozed until tomorrow, 9:00 AM". */
export function snoozedLine(date: number, now = Date.now(), locale?: string): string {
  return `Snoozed ${snoozedUntilWords(date, now, locale)}`
}
