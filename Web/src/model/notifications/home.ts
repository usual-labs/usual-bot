/**
 * Where notifications are heard from and shown: the Mac app's window. The phone's app has its own
 * (`Mobile/src/outside/notifications.ts`).
 */
import { desktop, isAtMac } from '@/lib/desktop'
import type { NotificationData } from '@/model/notifications/shelf'

export interface NotificationHome {
  /** Tells when it comes to the front, when it's left, and what became of a notification. Returns how to stop. */
  listen(heard: { front(): void; leaving(): void; opened(about: NotificationData): void; answered(about: NotificationData, picked: { action?: string; text?: string }): void }): () => void
  isShowing(): boolean
  /** You're in it, so an alert goes in the app itself (`inTab`). Never on a phone: iOS shows a banner over the app. */
  isInFront(): boolean
  /** The number on the app's icon. */
  setBadge(count: number): void
  /**
   * You're at the Mac, in any app. The gateway can't push to it, so who hears first is said here. `null`, or
   * no answer, where that isn't so: a phone, a browser.
   */
  isAtMac?(): boolean | null
  /** This Mac's name, to take the app it replaced off the gateway's list (`forgetOldMac`). */
  macName?(): Promise<string | null>
  /** The gateway pushes to this device, so the app needn't say it. */
  isPushed?(gatewayId: string): boolean
}

export const windowHome: NotificationHome = {
  listen({ front, leaving, opened, answered }) {
    if (typeof window === 'undefined') return () => {}
    document.addEventListener('visibilitychange', front)
    window.addEventListener('focus', front)
    window.addEventListener('pagehide', leaving)
    const offClicks = desktop?.onNotificationClick((data) => opened(data as NotificationData))
    const offAnswers = desktop?.onNotificationAnswer?.(({ data, action, text }) => answered(data as NotificationData, { action, text }))
    return () => {
      offClicks?.()
      offAnswers?.()
      document.removeEventListener('visibilitychange', front)
      window.removeEventListener('focus', front)
      window.removeEventListener('pagehide', leaving)
    }
  },

  isShowing: () => typeof document === 'undefined' || document.visibilityState === 'visible',

  // The window can show behind another app: then it's a Mac notification.
  isInFront: () => typeof document === 'undefined' || (document.visibilityState === 'visible' && document.hasFocus()),

  setBadge: (count) => desktop?.setBadge(count),

  macName: async () => (await desktop?.macName?.()) ?? null,

  isAtMac
}
