import type { DesktopNotification } from '../../Web/shared/desktop.js'

/** The page's notification, checked: text of sane length, and data that survives as JSON. */
export function notificationFrom(raw: unknown): DesktopNotification | null {
  if (!raw || typeof raw !== 'object') return null
  const { title, body, tag, silent, data } = raw as Partial<DesktopNotification>
  if (typeof title !== 'string' || typeof body !== 'string' || typeof tag !== 'string') return null
  let copied: Record<string, unknown>
  try {
    copied = data && typeof data === 'object' ? (JSON.parse(JSON.stringify(data)) as Record<string, unknown>) : {}
  } catch {
    copied = {}
  }
  return { title: title.slice(0, 200), body: body.slice(0, 1000), tag: tag.slice(0, 300), silent: silent === true, data: copied }
}
