/**
 * Usual Bot Desktop (`Desktop/`, an experiment): the same page in an Electron window, with the
 * server inside the app. Its preload script gives the page this bridge; a browser has none, so
 * every use here is behind `desktop !== null` and the web is unchanged.
 */
import type { DesktopBridge, DesktopTitleBar } from '@shared/desktop'

export const desktop: DesktopBridge | null =
  typeof window === 'undefined' ? null : ((window as { usualBotDesktop?: DesktopBridge }).usualBotDesktop ?? null)

export const isDesktop = desktop !== null

/** The device that dials the gateway, when it's the one in front of you; `null` when a Usual Bot server elsewhere does. */
export const thisDevice: string | null = isDesktop ? 'this Mac' : null

/** The traffic lights' room at 100% (Desktop/src/titleBar.ts), until the app says otherwise. */
let titleBar: DesktopTitleBar = { left: 90, top: 38 }
const titleBarListeners = new Set<() => void>()

desktop?.onTitleBar((room) => {
  titleBar = room
  document.documentElement.style.setProperty('--desktop-lights-top', `${room.top}px`)
  document.documentElement.style.setProperty('--desktop-lights-left', `${room.left}px`)
  for (const listener of titleBarListeners) listener()
})

export const desktopTitleBar = {
  get: (): DesktopTitleBar | null => (isDesktop ? titleBar : null),
  subscribe(listener: () => void): () => void {
    titleBarListeners.add(listener)
    return () => titleBarListeners.delete(listener)
  }
}

/** Where a link out of Usual Bot opens: a new tab, or from the app, the default browser (Desktop/src/policy.ts). */
export const newTab = isDesktop ? 'in your browser' : 'in a new tab'

/** The page can't reach the server it came from. In the app that server is its own, and the app quits when it stops. */
export const serverGone = isDesktop ? 'Usual Bot’s own server stopped. Quit Usual Bot and open it again.' : 'Can’t reach the Usual Bot server.'
