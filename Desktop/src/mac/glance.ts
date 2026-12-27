import type { DesktopGlance, DesktopWaitingRow } from '../../../Web/shared/desktopTrials.js'

export const noGlance: DesktopGlance = { signedIn: false, online: false, waiting: [], working: [] }

const most = 50

/** The page's word on what waits and who works, checked: it also goes into the widget's file. */
export function glanceFrom(raw: unknown): DesktopGlance {
  const { signedIn, online, waiting, working } = (raw ?? {}) as Partial<DesktopGlance>
  const rows = <Row extends DesktopGlance['working'][number]>(value: unknown, more: (row: Partial<DesktopWaitingRow>) => Omit<Row, 'path' | 'name' | 'title'>): Row[] =>
    (Array.isArray(value) ? value : []).slice(0, most).flatMap((row: unknown) => {
      const said = (row ?? {}) as Partial<DesktopWaitingRow>
      const { path, name, title } = said
      // A page's own address only: it's opened as one later.
      if (typeof path !== 'string' || !/^\/(?!\/)/.test(path) || typeof name !== 'string' || typeof title !== 'string') return []
      return [{ path, name: name.slice(0, 100), title: title.slice(0, 200), ...more(said) } as Row]
    })
  return {
    signedIn: signedIn === true,
    online: online === true,
    waiting: rows<DesktopWaitingRow>(waiting, ({ id, detail, action }) => ({
      id: typeof id === 'string' ? id : '',
      ...(typeof detail === 'string' && detail !== '' && { detail: detail.slice(0, 300) }),
      action: typeof id === 'string' && (action === 'approve' || action === 'retry') ? action : 'open'
    })),
    working: rows(working, () => ({}))
  }
}

/** What the widget's file holds: names and lines, never what a Bot asked to run. */
export function widgetGlance({ signedIn, online, waiting, working }: DesktopGlance) {
  return { signedIn, online, waiting: waiting.map(({ path, name, title }) => ({ path, name, title })), working }
}

/** The menu lists this many rows; the ⌥Space panel has the rest. */
const shown = 8

/** The menu bar item's rows, at the top of its menu while anything waits (App/macOS/MenuBarItem.swift). */
export type WaitingItem =
  | { kind: 'header'; label: string }
  | { kind: 'unlock'; label: string }
  | { kind: 'more'; label: string }
  | { kind: 'row'; row: DesktopWaitingRow }

export function waitingItems(glance: DesktopGlance, isLocked: boolean): WaitingItem[] {
  if (!glance.signedIn || glance.waiting.length === 0) return []
  // Locked, the rows stay hidden: the count beside the icon is all that shows.
  if (isLocked) return [{ kind: 'unlock', label: 'Unlock to See What’s Waiting' }]
  const more = glance.waiting.length - shown
  return [
    { kind: 'header', label: 'Waiting on you' },
    ...glance.waiting.slice(0, shown).map((row): WaitingItem => ({ kind: 'row', row })),
    ...(more > 0 ? [{ kind: 'more', label: `${more} More in Quick Message` } satisfies WaitingItem] : [])
  ]
}
