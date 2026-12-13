/**
 * Usual Bot Desktop (`Desktop/`, an experiment): the same page in an Electron window, with the
 * server inside the app. Its preload script gives the page this bridge; a browser has none, so
 * every use here is behind `desktop !== null` and the web is unchanged.
 */
import type { DesktopBridge } from '@shared/desktop'

export const desktop: DesktopBridge | null =
  typeof window === 'undefined' ? null : ((window as { usualBotDesktop?: DesktopBridge }).usualBotDesktop ?? null)

export const isDesktop = desktop !== null
