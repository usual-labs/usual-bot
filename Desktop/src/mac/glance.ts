import type { DesktopGlance } from '../../../Web/shared/desktopTrials.js'

export const noGlance: DesktopGlance = { signedIn: false, online: false, waiting: [], working: [] }

const most = 50

/** The page's word on what waits and who works, checked: it also goes into the widget's file. */
export function glanceFrom(raw: unknown): DesktopGlance {
  const { signedIn, online, waiting, working } = (raw ?? {}) as Partial<DesktopGlance>
  const rows = (value: unknown): DesktopGlance['waiting'] =>
    (Array.isArray(value) ? value : []).slice(0, most).flatMap((row: unknown) => {
      const { path, name, title } = (row ?? {}) as Partial<DesktopGlance['waiting'][number]>
      // A page's own address only: it's opened as one later.
      if (typeof path !== 'string' || !/^\/(?!\/)/.test(path) || typeof name !== 'string' || typeof title !== 'string') return []
      return [{ path, name: name.slice(0, 100), title: title.slice(0, 200) }]
    })
  return { signedIn: signedIn === true, online: online === true, waiting: rows(waiting), working: rows(working) }
}

const shown = 8

/** The menu's lines about the Bots; one with a path opens that chat. */
export function glanceItems(glance: DesktopGlance): Array<{ label: string; path: string | null }> {
  if (!glance.signedIn) return [{ label: 'Sign in to see your Bots here', path: null }]
  const items: Array<{ label: string; path: string | null }> = []
  if (!glance.online) items.push({ label: 'Not connected', path: null })
  for (const [title, rows] of [
    ['Waiting on you', glance.waiting],
    ['Working', glance.working]
  ] as const) {
    if (rows.length === 0) continue
    items.push({ label: title, path: null }, ...rows.slice(0, shown).map((row) => ({ label: row.title, path: row.path })))
    if (rows.length > shown) items.push({ label: `${rows.length - shown} more in Usual Bot`, path: null })
  }
  if (glance.waiting.length === 0 && glance.working.length === 0) items.push({ label: 'Nothing waits on you', path: null })
  return items
}
