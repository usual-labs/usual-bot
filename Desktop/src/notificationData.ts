import type { DesktopNotification } from '../../Web/shared/desktop.js'

/** A question's four choices at most, as the page offers them. */
const maxActions = 4
/** A 128 px picture is a few tens of KB. */
const maxPicture = 400_000

const words = (value: unknown, limit: number) => (typeof value === 'string' && value !== '' ? value.slice(0, limit) : undefined)

/** The page's notification, checked: text of sane length, a picture that's a PNG, and data that survives as JSON. */
export function notificationFrom(raw: unknown): DesktopNotification | null {
  if (!raw || typeof raw !== 'object') return null
  const { title, subtitle, body, icon, actions, reply, tag, silent, data } = raw as Partial<DesktopNotification>
  if (typeof title !== 'string' || typeof body !== 'string' || typeof tag !== 'string') return null
  let copied: Record<string, unknown>
  try {
    copied = data && typeof data === 'object' ? (JSON.parse(JSON.stringify(data)) as Record<string, unknown>) : {}
  } catch {
    copied = {}
  }
  const note: DesktopNotification = { title: title.slice(0, 200), body: body.slice(0, 1000), tag: tag.slice(0, 300), silent: silent === true, data: copied }
  const under = words(subtitle, 200)
  if (under) note.subtitle = under
  if (typeof icon === 'string' && icon.length <= maxPicture && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(icon)) note.icon = icon
  const buttons = (Array.isArray(actions) ? (actions as unknown[]) : []).slice(0, maxActions).flatMap((item) => {
    const { action, title } = (item ?? {}) as Record<string, unknown>
    const [id, label] = [words(action, 40), words(title, 60)]
    return id && label ? [{ action: id, title: label }] : []
  })
  if (buttons.length > 0) note.actions = buttons
  const placeholder = words(reply, 60)
  if (placeholder) note.reply = placeholder
  return note
}
