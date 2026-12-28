/**
 * Between a window of its own and the main one: opening one, and what it opens in the main window, as it
 * shows just its chat, or a Bot's computer or browser.
 */
import { parseRoute, routeContactId, routeGatewayId, routeHasPanel } from '@/features/shell/routes'
import { desktopTrials } from '@/lib/desktop'
import { ownWindowKind, ownWindowName } from '@/lib/ownWindow'
import { otherPages } from '@/model/gateway/otherPages'

/** Open in New Window. The app finds the window of a chat that has one (Desktop/src/windows.ts), and a browser goes by its name. */
export function openInOwnWindow(path: string) {
  window.open(path, desktopTrials ? '_blank' : ownWindowName(path))
}

/** `path` in the main window, which comes forward; a new tab when there's none. */
export function openInMain(path: string) {
  if (desktopTrials) return desktopTrials.open(path)
  if (!otherPages.openInMain(path)) return void window.open(path, '_blank')
  try {
    ;(window.opener as Window | null)?.focus()
  } catch {
    // The window it came from shows another site now.
  }
}

/** Whether a chat's own window shows `path` itself: its chat, with a message to go to or the Bot's screen over it, and no profile. */
export function staysInOwnWindow(path: string, here: string): boolean {
  // A Bot's computer or browser has nothing else in its window.
  if (ownWindowKind() !== 'chat') return path === here
  const [to, from] = [path, here].map((address) => parseRoute(address.split('?')[0]))
  return !routeHasPanel(to) && routeContactId(to) !== null && routeContactId(to) === routeContactId(from) && routeGatewayId(to) === routeGatewayId(from)
}
