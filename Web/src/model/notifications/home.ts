/**
 * Where notifications are heard from and shown: this page with its service worker, or Usual Bot
 * Desktop's window. The phone's app has its own (`Mobile/src/outside/notifications.ts`).
 */
import { desktop } from '@/lib/desktop'
import type { NotificationData } from '@/model/notifications/shelf'

/** What a page says to the service worker, and back (sw.js). */
export interface WorkerMessage {
  type: 'usualbot:open' | 'usualbot:pushed' | 'usualbot:push' | 'usualbot:answer'
  gateway?: string | null
  chat?: string | null
  /** The Inbox rather than the chat, for `usualbot:open`. */
  inbox?: boolean
  /** What was picked on a notification, for `usualbot:answer` (answers.ts `NotificationResponse`). */
  response?: unknown
}

export interface NotificationHome {
  /** Tells when it comes to the front, when it's left, and what a notification says. Returns how to stop. */
  listen(heard: { front(): void; leaving(): void; said(message: WorkerMessage | null): void; answered(about: NotificationData, picked: { action?: string; text?: string }): void }): () => void
  isShowing(): boolean
  /** You're in it, so an alert goes in the app itself (`inTab`). Never on a phone: iOS shows a banner over the app. */
  isInFront(): boolean
  /** The number on the app's icon. */
  setBadge(count: number): void
  /** Whether it may say something about this chat at all. Everything, when left out. */
  hears?(gatewayId: string, chat: string): boolean
  /** The gateway pushes about this chat by a way of the app's own, not `PushDevice`'s. */
  isPushed?(gatewayId: string, chat: string): boolean
}

export const pageHome: NotificationHome = {
  listen({ front, leaving, said, answered }) {
    if (typeof window === 'undefined') return () => {}
    const message = (event: MessageEvent) => said(event.data as WorkerMessage)
    document.addEventListener('visibilitychange', front)
    window.addEventListener('focus', front)
    window.addEventListener('pagehide', leaving)
    navigator.serviceWorker?.addEventListener('message', message)
    // Usual Bot Desktop's notifications say they were clicked through the app, not a service worker.
    const offDesktop = desktop?.onNotificationClick((data) => said({ type: 'usualbot:open', ...(data as NotificationData) }))
    const offAnswers = desktop?.onNotificationAnswer?.(({ data, action, text }) => answered(data as NotificationData, { action, text }))
    return () => {
      offDesktop?.()
      offAnswers?.()
      document.removeEventListener('visibilitychange', front)
      window.removeEventListener('focus', front)
      window.removeEventListener('pagehide', leaving)
      navigator.serviceWorker?.removeEventListener('message', message)
    }
  },

  isShowing: () => typeof document === 'undefined' || document.visibilityState === 'visible',

  // Usual Bot Desktop's window can show behind another app: it notifies as the Mac app does, unless it's in front.
  isInFront: () => typeof document === 'undefined' || (document.visibilityState === 'visible' && (!desktop || document.hasFocus())),

  setBadge(count) {
    const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> })
    if (desktop) desktop.setBadge(count)
    else if (count > 0) void nav?.setAppBadge?.(count).catch(() => undefined)
    else void nav?.clearAppBadge?.().catch(() => undefined)
  }
}
