/**
 * Notifications in Usual Bot Desktop (`Desktop/`, an experiment). Electron has no push service,
 * so Web Push can't reach it: the page alerts by itself, as a browser does without push, and the
 * app shows each alert as a Mac notification. Permission is the app's to give, not a prompt's.
 */
import type { DesktopBridge } from '@shared/desktop'
import { maxChoices, type TypedAnswer } from '@/model/notifications/answers'
import type { PushPlatform } from '@/model/notifications/platform'
import type { NotificationData, NotificationShelf } from '@/model/notifications/shelf'

export const desktopPush: PushPlatform = {
  support: () => 'unsupported',
  permission: () => 'granted',
  requestPermission: async () => 'granted',
  subscribe: () => Promise.reject(new Error('Usual Bot Desktop can’t get Web Push.')),
  unsubscribe: async () => undefined,
  deviceName: () => 'Usual Bot Desktop'
}

const placeholders: Record<TypedAnswer, string> = { answer: 'Your answer', reply: 'Message' }

/** The app shows them as the Mac's own: with a subtitle, the Bot's picture, buttons, and a field to reply in. */
export function desktopShelf(bridge: DesktopBridge): NotificationShelf {
  return {
    maxActions: maxChoices,
    async show(title, { typed, data, ...options }) {
      bridge.notify({ title, ...options, data: { ...data }, ...(typed ? { reply: placeholders[typed] } : {}) })
    },
    async shown() {
      const shown = await bridge.shownNotifications().catch(() => [])
      return shown.map((notification) => ({ tag: notification.tag, data: notification.data as NotificationData, close: () => bridge.closeNotification(notification.tag) }))
    },
    async remember() {
      // No service worker to tell: the app keeps the Dock's count itself.
    }
  }
}
