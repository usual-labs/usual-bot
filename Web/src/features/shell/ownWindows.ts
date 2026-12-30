/**
 * Between a window of its own and the main one: opening one, and what it opens in the main window, as it
 * shows just its chat, or one tab of a chat's side pane.
 */
import { parseRoute, routeContactId, routeGatewayId, routeHasPanel } from '@/features/shell/routes'
import { desktopMac } from '@/lib/desktop'
import { ownWindowKind, ownWindowName } from '@/lib/ownWindow'
import { otherPages } from '@/model/gateway/otherPages'

/** Open in New Window. The app finds the window of a chat that has one (Desktop/src/windows.ts), and a browser goes by its name. */
export function openInOwnWindow(path: string) {
  window.open(path, desktopMac ? '_blank' : ownWindowName(path))
}

/** `path` in the main window, which comes forward; a new tab when there's none. */
export function openInMain(path: string) {
  if (desktopMac) return desktopMac.open(path)
  if (!otherPages.openInMain(path)) return void window.open(path, '_blank')
  try {
    ;(window.opener as Window | null)?.focus()
  } catch {
    // The window it came from shows another site now.
  }
}

let movesBack = false

/** Move Back to Pane: the tab at `path` in the main window, and this window goes. What runs in it goes on. */
export function moveBackToPane(path: string) {
  movesBack = true
  openInMain(path)
  window.close()
}

/** This window is closing because its tab moved back to the pane. */
export const isMovingBack = () => movesBack

/** Whether a chat's own window shows `path` itself: its chat, with a message to go to or the Bot's screen over it, and no profile. */
export function staysInOwnWindow(path: string, here: string): boolean {
  // A tab has nothing else in its window.
  if (ownWindowKind() !== 'chat') return path === here
  const [to, from] = [path, here].map((address) => parseRoute(address.split('?')[0]))
  return !routeHasPanel(to) && routeContactId(to) !== null && routeContactId(to) === routeContactId(from) && routeGatewayId(to) === routeGatewayId(from)
}
