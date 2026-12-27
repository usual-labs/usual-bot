/**
 * Between a window of its own and the main one (UsualUI/ChatWindow.swift): opening one, and what it
 * opens in the main window, as it shows just its chat, or a Bot's computer or browser.
 */
import { parseRoute, routeContactId, routeGatewayId, routeHasPanel } from '@/features/shell/routes'
import { desktopTrials, isDesktop } from '@/lib/desktop'
import { ownWindowKind, ownWindowName } from '@/lib/ownWindow'
import { otherPages } from '@/model/gateway/otherPages'

/** The Mac's chat windows open at 620 by 760 (Desktop/src/windows.ts opens its own). */
const windowSize = { width: 620, height: 760 }

/** Open in New Window. A chat that has one comes forward in it. */
export function openInOwnWindow(path: string) {
  // The app finds the chat's window itself.
  if (isDesktop) return void window.open(path, '_blank')
  const { width, height } = windowSize
  const left = Math.max(0, window.screenX + 60)
  const top = Math.max(0, window.screenY + 60)
  // Without an address, a window that's there already keeps its page.
  const opened = window.open('', ownWindowName(path), `popup,width=${width},height=${height},left=${left},top=${top}`)
  if (!opened) return
  if (opened.location.href === 'about:blank') opened.location.replace(path)
  else opened.focus()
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
