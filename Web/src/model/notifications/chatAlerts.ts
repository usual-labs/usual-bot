/**
 * Port of HermesKit/Push/ChatAlerts.swift: how much a Bot Chat or a room notifies you.
 *
 * The usual-bot plugin keeps it on the gateway (0.17.0 and later), so every device hears the same;
 * with an older plugin, or none, this browser keeps it for itself (`ChatAlertRules`). Muting is
 * separate from snoozing a chat in the sidebar: snooze hides the chat for a while, mute silences
 * its notifications and leaves it where it is.
 */
import { daysBetween, timeOf } from '@/model/sidebar/snoozeWording'

export type AlertLevel =
  /** Replies, messages, and everything below. */
  | 'all'
  /** Approvals, questions, sign-ins and secrets, and a run that failed. */
  | 'needs_you'
  | 'none'

export const alertLevels: AlertLevel[] = ['all', 'needs_you', 'none']

/** How long a mute lasts, as the menus offer it. */
export type MuteLength = 'hour' | 'tomorrowMorning' | 'untilTurnedOn'
export const muteLengths: MuteLength[] = ['hour', 'tomorrowMorning', 'untilTurnedOn']

export interface ChatAlerts {
  level: AlertLevel
  /** Muted: nothing notifies until `until`, or until turned back on when that's absent. */
  muted: boolean
  /** Ms since 1970. */
  until?: number
}

/** Everything notifies, as for a chat nobody set. */
export const allAlerts: ChatAlerts = { level: 'all', muted: false }

/** The hour "tomorrow morning" ends at, and the hour before which it's still last night. */
const morning = 8
const nightEnds = 5

/** When a mute started at `now` ends; `undefined` for one that lasts until it's turned off. Tomorrow morning is 8:00 the next day, or today's 8:00 when it's still night. */
export function muteEnd(length: MuteLength, now: number): number | undefined {
  if (length === 'hour') return now + 3600_000
  if (length === 'untilTurnedOn') return undefined
  const date = new Date(now)
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + (date.getHours() < nightEnds ? 0 : 1), morning)
  return day.getTime()
}

export function isMuted(alerts: ChatAlerts, now = Date.now()): boolean {
  return alerts.muted && (alerts.until === undefined || now < alerts.until)
}

/** Whether a notification of this kind gets through. `needsYou` is a prompt waiting for an answer or a run that failed; everything else is a message. */
export function allows(alerts: ChatAlerts, needsYou: boolean, now = Date.now()): boolean {
  if (isMuted(alerts, now)) return false
  if (alerts.level === 'all') return true
  if (alerts.level === 'needs_you') return needsYou
  return false
}

/** Something stops some of its notifications now: the sidebar's mark. */
export function isQuiet(alerts: ChatAlerts, now = Date.now()): boolean {
  return isMuted(alerts, now) || alerts.level !== 'all'
}

/** An expired mute is no mute: what the gateway is sent and what's compared. */
export function settled(alerts: ChatAlerts, now = Date.now()): ChatAlerts {
  return isMuted(alerts, now) ? { level: alerts.level, muted: true, ...(alerts.until !== undefined ? { until: alerts.until } : {}) } : { level: alerts.level, muted: false }
}

export function sameAlerts(left: ChatAlerts, right: ChatAlerts): boolean {
  return left.level === right.level && left.muted === right.muted && left.until === right.until
}

export function isAll(alerts: ChatAlerts, now = Date.now()): boolean {
  return sameAlerts(settled(alerts, now), allAlerts)
}

/** What the profile and the menus say about it, or `null` when everything notifies. */
export function alertsSummary(alerts: ChatAlerts, now = Date.now(), locale?: string): string | null {
  if (isMuted(alerts, now)) {
    const until = alerts.until
    if (until === undefined) return 'Muted until you turn it back on'
    const minutes = Math.ceil((until - now) / 60_000)
    if (minutes <= 1) return 'Muted for 1 more minute'
    if (minutes <= 90) return `Muted for ${minutes} more minutes`
    const time = timeOf(until, locale)
    const days = daysBetween(now, until)
    if (days <= 0) return `Muted until ${time}`
    if (days === 1) return `Muted until tomorrow, ${time}`
    return `Muted until ${new Date(until).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}, ${time}`
  }
  if (alerts.level === 'needs_you') return 'Notifies only when it needs you'
  if (alerts.level === 'none') return 'Notifications off'
  return null
}

export function levelTitle(level: AlertLevel): string {
  if (level === 'needs_you') return 'Only When It Needs Me'
  if (level === 'none') return 'Nothing'
  return 'All'
}

/** What it lets through, under the picker. */
export function levelExplanation(level: AlertLevel): string {
  if (level === 'needs_you') return 'Approvals, questions, sign-ins and secrets it asks for, and a run that failed.'
  if (level === 'none') return 'No notifications. The chat still shows what’s new.'
  return 'Every reply and message, and whenever it needs you.'
}

export function muteTitle(length: MuteLength): string {
  if (length === 'hour') return 'For 1 Hour'
  if (length === 'tomorrowMorning') return 'Until Tomorrow Morning'
  return 'Until I Turn It Back On'
}

// MARK: - The plugin's JSON: `{"level", "muted", "until"}`, with `until` in seconds since 1970.

/** One chat's rules as the plugin sends them. A level a newer plugin adds reads as All here, rather than failing the whole list. */
export function parseAlerts(value: unknown): ChatAlerts {
  const object = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const level = alertLevels.includes(object.level as AlertLevel) ? (object.level as AlertLevel) : 'all'
  const until = typeof object.until === 'number' && Number.isFinite(object.until) ? object.until * 1000 : undefined
  return { level, muted: object.muted === true, ...(until !== undefined ? { until } : {}) }
}

/** The plugin's `alerts` list (`GET /settings`): `[{chat, level, muted, until}]`. */
export function parseAlertEntries(value: unknown): Map<string, ChatAlerts> | null {
  if (!Array.isArray(value)) return null
  const chats = new Map<string, ChatAlerts>()
  for (const entry of value) {
    const chat = entry && typeof entry === 'object' ? (entry as Record<string, unknown>).chat : undefined
    if (typeof chat === 'string') chats.set(chat, parseAlerts(entry))
  }
  return chats
}

export function alertsBody(alerts: ChatAlerts): { level: AlertLevel; muted: boolean; until?: number } {
  return { level: alerts.level, muted: alerts.muted, ...(alerts.until !== undefined ? { until: alerts.until / 1000 } : {}) }
}
