/**
 * The notifications showing for the app: what one carries, and which are about a chat, to take down once it's
 * read. The Mac's are Electron's (`desktop.ts`), the phone's iOS's (`Mobile/src/outside/notifications.ts`).
 */
import type { NotificationAction, NotificationAsk, TypedAnswer } from '@/model/notifications/answers'

/** What a shown notification carries in `data`. */
export interface NotificationData {
  gateway?: string | null
  chat?: string | null
  kind?: string
  /** The app's own alert's ID, so it can be taken back (`alertWithdrawn`). */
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
  /** Shows one; nothing when the system won't. */
  show(title: string, options: NotificationOptionsShown): Promise<void>
  /** Everything the app shows now. */
  shown(): Promise<ShownNotification[]>
  /** Tells what shows pushes while the app sleeps (the iPhone's extension) the badge and the gateways' names. */
  remember?(state: PushState): Promise<void>
}

export interface PushState {
  /** The app icon's count when the app last set it; each pushed message adds one while it sleeps. */
  badge: number
  /** Each gateway's name, to say which one a notification is from when there are two. */
  names: Record<string, string>
}

/**
 * Which shown notifications are about `chat` on `gateway` (all of that gateway's for `null`). An
 * older plugin's don't say which gateway sent them: with one gateway they're its own, with two
 * they can't be told apart, so they stay.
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
