import type { DesktopView } from '../../../Web/shared/desktopMac.js'

/** More than a menu can be read for. */
const mostWindows = 12

/** The window server's number in `window:<number>:<n>`. */
const numberOf = (id: string) => id.split(':')[1]

/** What to offer a picture of: windows with a title that aren't the app's own (`own`), then the screens. */
export function pictureable(sources: ReadonlyArray<{ id: string; name: string; icon: string | null }>, own: readonly string[]): DesktopView[] {
  const mine = new Set(own.map(numberOf))
  const windows = sources.filter(({ id, name }) => id.startsWith('window:') && name.trim() !== '' && !mine.has(numberOf(id)))
  const screens = sources.filter(({ id }) => id.startsWith('screen:'))
  return [
    ...windows.slice(0, mostWindows).map(({ id, name, icon }): DesktopView => ({ id, name: name.trim(), kind: 'window', icon })),
    ...screens.map(({ id }, index): DesktopView => ({ id, name: screens.length === 1 ? 'Whole Screen' : `Screen ${index + 1}`, kind: 'screen', icon: null }))
  ]
}
