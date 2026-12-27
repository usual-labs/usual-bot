/**
 * Whether this page is one chat in a window of its own (UsualUI/ChatWindow.swift): Usual Bot
 * Desktop makes it so, and in a browser its name says so, which it keeps through a reload. In Usual
 * Bot Desktop a Bot's computer and its browser have windows of their own too; a browser shows them
 * over the page.
 */
import type { DesktopOwnWindow } from '@shared/desktopTrials'
import { desktopTrials } from '@/lib/desktop'

/** What a chat's browser window is called, so opening the chat again finds it. */
export const ownWindowName = (path: string) => `usualbot-chat:${path}`

const kinds: readonly string[] = ['chat', 'computer', 'browser'] satisfies DesktopOwnWindow[]

/** What this window is for, when it isn't a main one. */
export function ownWindowKind(): DesktopOwnWindow | null {
  if (typeof window === 'undefined') return null
  if (desktopTrials) return kinds.includes(desktopTrials.window) ? (desktopTrials.window as DesktopOwnWindow) : null
  return window.name.startsWith('usualbot-chat:') ? 'chat' : null
}

export function isOwnWindow(): boolean {
  return ownWindowKind() !== null
}
