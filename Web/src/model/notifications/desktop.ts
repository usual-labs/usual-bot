/**
 * Notifications in Usual Bot Desktop (`Desktop/`, an experiment). Electron has no push service,
 * so Web Push can't reach it: the page alerts by itself, as a browser does without push, and the
 * app shows each alert as a Mac notification. Permission is the app's to give, not a prompt's.
 */
import type { DesktopBridge } from '@shared/desktop'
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

/** No buttons on the app's notifications yet: a click opens the chat. */
export function desktopShelf(bridge: DesktopBridge): NotificationShelf {
  return {
    async show(title, options) {
      bridge.notify({ title, body: options.body, tag: options.tag, silent: options.silent, data: { ...options.data } })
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
