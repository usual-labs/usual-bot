/**
 * Usual Bot Desktop (`Desktop/`, an experiment): the same page in an Electron window, with the
 * server inside the app. Its preload script gives the page this bridge; a browser has none, so
 * every use here is behind `desktop !== null` and the web is unchanged.
 */
import type { DesktopBridge, DesktopTitleBar } from '@shared/desktop'

export const desktop: DesktopBridge | null =
  typeof window === 'undefined' ? null : ((window as { usualBotDesktop?: DesktopBridge }).usualBotDesktop ?? null)

export const isDesktop = desktop !== null

/** The traffic lights' room at 100% (Desktop/src/titleBar.ts), until the app says otherwise. */
let titleBar: DesktopTitleBar = { left: 90, top: 38 }
const titleBarListeners = new Set<() => void>()

desktop?.onTitleBar((room) => {
  titleBar = room
  document.documentElement.style.setProperty('--desktop-lights-top', `${room.top}px`)
  for (const listener of titleBarListeners) listener()
})

export const desktopTitleBar = {
  get: (): DesktopTitleBar | null => (isDesktop ? titleBar : null),
  subscribe(listener: () => void): () => void {
    titleBarListeners.add(listener)
    return () => titleBarListeners.delete(listener)
  }
}
