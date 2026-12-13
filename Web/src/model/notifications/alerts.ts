/**
 * Port of App/AgentNotifications.swift's `heard`, `pushCovers` and `post`, and
 * HermesKit/Push/AppBadge.swift's `badgeCount`: what this page says itself about what a Bot did
 * while you weren't looking, and the number on the app's icon.
 *
 * Once the gateway pushes to this browser, messages and requests come that way; the page's own
 * alerts then cover only what push doesn't (a background task, a goal ending). Without push they
 * cover everything: an in-tab alert while the tab shows, the browser's notification while it's
 * hidden (when notifications are allowed), as the Mac alerts while the app runs.
 */
import type { AgentAlert } from '@/model/chat/cachedThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** How the page says it: not at all, an in-tab alert (a toast), or the browser's notification. */
export type AlertWay = 'none' | 'inTab' | 'system'

export interface AlertSituation {
  kind: AgentAlert['kind']
  /** The choice for this kind is on (`NotificationChoices.isWanted`). */
  wanted: boolean
  /** The gateway notifies this browser (Settings › Connection). */
  notifies: boolean
  /** The chat's level or mute leaves this out (`ChatAlertRules.allows`). */
  muted: boolean
  /** The gateway pushes to this browser (`PushDevice.isActive`). */
  pushActive: boolean
  /** The tab is showing. */
  pageVisible: boolean
  /** The browser lets this page notify. */
  canNotify: boolean
}

/** The gateway pushes messages and requests here, so the page's own alert would say it twice. */
export function pushCovers(kind: AgentAlert['kind'], pushActive: boolean): boolean {
  return (kind === 'message' || kind === 'needsYou') && pushActive
}

/** Whether, and how, the page alerts. Another chat speaks up even while you're in the tab; the one on screen never alerts (the chat doesn't raise one). */
export function alertWay(situation: AlertSituation): AlertWay {
  if (!situation.wanted || !situation.notifies || situation.muted) return 'none'
  if (pushCovers(situation.kind, situation.pushActive)) return 'none'
  if (situation.pageVisible) return 'inTab'
  return situation.canNotify ? 'system' : 'none'
}

export interface AlertWords {
  title: string
  body: string
}

/** The longest preview a notification shows, as the plugin cuts its own. */
export const previewLimit = 240

/** What the alert says, as `post` words it; previews off say only who. */
export function alertWords(alert: AgentAlert, contact: Pick<Contact, 'name'>, previews: boolean): AlertWords {
  const title =
    alert.kind === 'message'
      ? contact.name
      : alert.kind === 'needsYou'
        ? `${contact.name} needs you`
        : alert.kind === 'taskFinished'
          ? `${contact.name} finished a background task`
          : `${contact.name}’s goal ended`
  if (!previews) {
    const body =
      alert.kind === 'message'
        ? 'New message. Open Usual Bot to read it.'
        : alert.kind === 'needsYou'
          ? 'Open Usual Bot to answer.'
          : alert.kind === 'taskFinished'
            ? 'Open Usual Bot to read the result.'
            : 'Open Usual Bot to see how it ended.'
    return { title, body }
  }
  const preview = alert.preview.length > previewLimit ? `${alert.preview.slice(0, previewLimit - 1)}…` : alert.preview
  // The Mac shows `subtitle` on its own line; a browser's notification has only a body.
  return { title, body: alert.subtitle ? `${alert.subtitle}: ${preview}` : preview }
}

/** The tag a chat's notifications share, as the plugin tags its pushes: a chat's new one replaces its last. */
export function chatTag(gatewayId: string | null | undefined, chat: string): string {
  return gatewayId ? `${gatewayId}/${chat}` : chat
}

/**
 * The unread half of the number on the app's icon and in the tab's title: the unread replies the
 * sidebar shows, less those of chats whose messages don't notify (`counts`, from each chat's level
 * and mute). Only the gateway in use is counted; the other one's aren't loaded. Reads only the
 * counts, not `sidebarContacts`, so a reply arriving doesn't redo it. What waits on you is added
 * to it (`waitingCount`).
 */
export function badgeCount(model: Pick<GatewayModel, 'contacts' | 'threads' | 'rooms'>, counts: (id: string) => boolean = () => true): number {
  return model.contacts.reduce((total, contact) => {
    if (!counts(contact.id)) return total
    return total + (model.threads.get(contact.id)?.unreadCount ?? model.rooms.get(contact.id)?.unreadCount ?? contact.unreadCount)
  }, 0)
}

/** The tab's title with the count in front, as mail and chat sites do: "(3) Forge – Usual Bot". */
export function badgedTitle(title: string, count: number): string {
  return count > 0 ? `(${count > 99 ? '99+' : count}) ${title}` : title
}
