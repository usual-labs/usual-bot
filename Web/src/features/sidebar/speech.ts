/**
 * Port of UsualUI/Contacts/SidebarSpeech.swift and `ContactRow.stamp`.
 *
 * What screen readers say for the sidebar. A row's dot, count and moving avatar are each one fact,
 * so they're spoken as words rather than left to whatever the row's parts add up to.
 */
import { processesPlainSummary } from '@/model/chat/backgroundProcess'
import type { Activity, Contact } from '@/model/contact'
import type { SidebarBlock } from '@/model/sidebar/blocks'
import { contactRole } from '@/model/sidebar/botRole'
import { snoozedLine } from '@/model/sidebar/snoozeWording'

function facts(activity: Activity, unreadCount: number, marked: boolean): string[] {
  const said: string[] = []
  if (activity === 'needsYou') said.push('needs you')
  else if (activity === 'working') said.push('working')
  if (unreadCount > 0) said.push(`${unreadCount} unread`)
  else if (marked) said.push('unread')
  return said
}

/** "Forge, Builds the app, pinned, needs you, 2 unread, Needs your OK…, 10:44 AM, Muted for 42 more minutes": its role after its name, and what holds its notifications last. */
export function rowSpeech(contact: Contact, preview: string, stamp: string | null, alerts: string | null = null): string {
  return [
    contact.name,
    contactRole(contact) ?? '',
    ...(contact.isPinned ? ['pinned'] : []),
    ...facts(contact.activity, contact.unreadCount, contact.isMarkedUnread === true),
    preview,
    stamp ?? '',
    alerts ?? ''
  ]
    .filter((part) => part !== '')
    .join(', ')
}

/** A heading's state. Folded, it says what its hidden rows would, as its indicator shows it. */
export function sectionSpeech(block: SidebarBlock, isFolded: boolean): string {
  if (!isFolded) return 'Open'
  return ['Folded', ...facts(block.needsYou ? 'needsYou' : 'idle', block.unreadCount, block.hasMarkedUnread)].join(', ')
}

/**
 * The row's second line: its newest message, or "Working…" while a first reply is on its way. A
 * snoozed chat says until when, and a paused Bot says so, unless it's answering you: a message
 * still reaches a paused Bot. A command running in the background says so, in its own words only
 * in the Advanced view.
 */
export function previewText(contact: Contact, advanced = false, now = Date.now()): string {
  if (contact.snoozedUntil !== undefined) return snoozedLine(contact.snoozedUntil, now)
  if (contact.pausedSince !== undefined && contact.activity !== 'working') return contact.preview ? `Paused · ${contact.preview}` : 'Paused'
  if (contact.backgroundWork) return advanced ? contact.backgroundWork : processesPlainSummary
  if (contact.activity === 'working' && !contact.preview) return 'Working…'
  return contact.preview ?? ''
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** "10:44 AM" today, "Yesterday", the weekday within the week, otherwise the date. */
export function stamp(time: number, now = Date.now(), locale?: string): string {
  const date = new Date(time)
  const today = new Date(now)
  const days = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000)
  if (days <= 0) return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  if (days === 1) return 'Yesterday'
  if (days < 7) return date.toLocaleDateString(locale, { weekday: 'long' })
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
}
