/**
 * Whether this page is a window of its own: one chat, or one tab of a chat's side pane. The Mac app makes it
 * so, and in a browser its name says so, which it keeps through a reload.
 */
import type { DesktopOwnWindow } from '@shared/desktopMac'
import { desktopMac } from '@/lib/desktop'

const prefix = 'usualbot-chat:'
/** What a browser window is called, so opening the same thing again finds it. */
export const ownWindowName = (path: string) => prefix + path

const kinds: readonly string[] = ['chat', 'computer', 'browser', 'tab'] satisfies DesktopOwnWindow[]

/** What this window is for, when it isn't a main one. */
export function ownWindowKind(): DesktopOwnWindow | null {
  if (typeof window === 'undefined') return null
  if (desktopMac) return kinds.includes(desktopMac.window) ? (desktopMac.window as DesktopOwnWindow) : null
  if (!window.name.startsWith(prefix)) return null
  const [, screen, tab] = /\/(?:(computer|browser)|(tab)\/[^/]+)$/.exec(window.name) ?? []
  return tab ? 'tab' : ((screen as DesktopOwnWindow | undefined) ?? 'chat')
}

export function isOwnWindow(): boolean {
  return ownWindowKind() !== null
}
