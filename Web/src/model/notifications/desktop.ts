/**
 * Notifications in the Mac app. Electron has no push service, so the app says each alert itself while it's
 * open, also with its window closed; nothing reaches this Mac once it's quit.
 */
import type { DesktopBridge } from '@shared/desktop'
import { maxChoices, type TypedAnswer } from '@/model/notifications/answers'
import type { NotificationData, NotificationShelf } from '@/model/notifications/shelf'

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
    }
  }
}

/** The page alone, in a browser while developing: its alerts show in the window only. */
export const noShelf: NotificationShelf = { show: async () => undefined, shown: async () => [] }
