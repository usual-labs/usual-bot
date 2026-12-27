/**
 * The notifications this browser shows for the page, and what the service worker needs to know
 * while no page is open: the web's `UNUserNotificationCenter` (`add`, `deliveredNotifications`,
 * `removeDeliveredNotifications`) as App/AgentNotifications.swift uses it, and the keychain items
 * the Mac's notification extension reads (`AppBadge`, `GatewayNames`).
 *
 * Pushed notifications belong to each gateway's own push registration; the page's own (a
 * background task done, or anything while there's no push) to the main one at `/`. Each carries
 * `data.gateway` and `data.chat`, so the page can find a chat's and close them once it's read.
 */

import { bodyLine } from '@/model/notifications/alerts'
import type { NotificationAction, NotificationAsk, TypedAnswer } from '@/model/notifications/answers'

/** What a shown notification carries in `data` (sw.js sets it from the push, the page for its own). */
export interface NotificationData {
  gateway?: string | null
  chat?: string | null
  kind?: string
  /** The page's own alert's ID, so it can be taken back (`alertWithdrawn`). */
  alertId?: string
  /** The Bot that spoke, in a room. */
  sender?: string
  /** The request it can answer, and how (answers.ts). */
  prompt?: string | null
  ask?: NotificationAsk | null
  /** A routine's result: it opens the Inbox. */
  inbox?: boolean
}

export interface ShownNotification {
  tag: string
  data: NotificationData | null
  close(): void
}

export interface NotificationOptionsShown {
  subtitle?: string
  body: string
  tag: string
  silent: boolean
  data: NotificationData
  /** The Bot's picture, a PNG data URL. */
  icon?: string
  actions?: NotificationAction[]
  /** A field to type in, where notifications have one. */
  typed?: TypedAnswer
}

export interface NotificationShelf {
  /** How many buttons a notification here shows. */
  readonly maxActions?: number
  /** Shows the page's own notification; nothing when the browser won't. */
  show(title: string, options: NotificationOptionsShown): Promise<void>
  /** Everything this site shows now, from every registration. */
  shown(): Promise<ShownNotification[]>
  /** Tells the service worker the badge and the gateways' names, for while no page is open. */
  remember(state: WorkerState): Promise<void>
  /** The answer sw.js kept for the tab it opened, taken so it's given once (answers.ts `PendingAnswer`). */
  takeAnswer?(): Promise<unknown>
}

/** What sw.js reads from the `usualbot-state` cache. */
export interface WorkerState {
  /** The app icon's count when the page last set it; each pushed message adds one while no page shows. */
  badge: number
  /** Each gateway's name, to say which one a notification is from when there are two. */
  names: Record<string, string>
}

export const stateCache = 'usualbot-state'
export const stateURL = '/__usualbot/state'
export const answerURL = '/__usualbot/answer'

function hasWorkers(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && window.isSecureContext
}

/** The main registration (scope `/`), which shows the page's own notifications. */
async function mainRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!hasWorkers()) return null
  const registration = await navigator.serviceWorker.getRegistration('/').catch(() => undefined)
  return registration && new URL(registration.scope).pathname === '/' ? registration : null
}

export const browserShelf: NotificationShelf = {
  async show(title, options) {
    const registration = await mainRegistration()
    if (!registration || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const { subtitle, body, icon = '/icon-192.png', tag, silent, data, actions } = options
    await registration.showNotification(title, { body: bodyLine({ subtitle, body }), tag, silent, data, actions, icon, badge: '/icon-192.png', renotify: true } as NotificationOptions).catch(() => undefined)
  },

  async shown() {
    if (!hasWorkers()) return []
    const registrations = await navigator.serviceWorker.getRegistrations().catch(() => [] as ServiceWorkerRegistration[])
    const lists = await Promise.all(registrations.map((registration) => registration.getNotifications().catch(() => [] as Notification[])))
    return lists.flat().map((notification) => ({
      tag: notification.tag,
      data: notification.data && typeof notification.data === 'object' ? (notification.data as NotificationData) : null,
      close: () => notification.close()
    }))
  },

  async takeAnswer() {
    if (typeof caches === 'undefined' || !hasWorkers()) return null
    const cache = await caches.open(stateCache).catch(() => null)
    const kept = await cache?.match(answerURL).catch(() => undefined)
    if (!cache || !kept) return null
    await cache.delete(answerURL).catch(() => undefined)
    return kept.json().catch(() => null)
  },

  async remember(state) {
    if (typeof caches === 'undefined' || !hasWorkers()) return
    const cache = await caches.open(stateCache).catch(() => null)
    await cache?.put(stateURL, new Response(JSON.stringify(state), { headers: { 'content-type': 'application/json' } })).catch(() => undefined)
  }
}

/**
 * Which shown notifications are about `chat` on `gateway` (all of that gateway's for `null`). An
 * older plugin's don't say which gateway sent them: with one gateway they're its own, with two
 * they can't be told apart, so they stay (`AgentNotifications.clear`).
 */
export function aboutChat(shown: ShownNotification[], gatewayId: string, chat: string | null, gatewayCount: number): ShownNotification[] {
  const untagged = gatewayCount <= 1
  return shown.filter((notification) => {
    const from = notification.data?.gateway ?? null
    if (!(from === gatewayId || (from === null && untagged))) return false
    if (chat === null) return true
    return notification.data?.chat === chat || notification.tag === (from ? `${from}/${chat}` : chat)
  })
}

/** The gateways with notifications showing, for the switcher's dot (`lookForNews`). */
export function gatewaysShown(shown: ShownNotification[]): Set<string> {
  return new Set(shown.flatMap((notification) => (notification.data?.gateway ? [notification.data.gateway] : [])))
}
