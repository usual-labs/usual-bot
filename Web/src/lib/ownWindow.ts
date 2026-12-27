/**
 * Whether this page is one chat in a window of its own (UsualUI/ChatWindow.swift): Usual Bot
 * Desktop makes it so, and in a browser its name says so, which it keeps through a reload.
 */
import { desktopTrials } from '@/lib/desktop'

/** What a chat's browser window is called, so opening the chat again finds it. */
export const ownWindowName = (path: string) => `usualbot-chat:${path}`

export function isOwnWindow(): boolean {
  if (typeof window === 'undefined') return false
  return desktopTrials ? desktopTrials.window === 'chat' : window.name.startsWith('usualbot-chat:')
}
