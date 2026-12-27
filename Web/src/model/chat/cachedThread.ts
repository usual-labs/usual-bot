/**
 * Port of HermesKit/Chat/CachedThread.swift and AgentAlert.swift's type.
 *
 * What the browser keeps of a chat between visits, in the offline copy (IndexedDB). Plain data
 * only: it goes through structured clone. The chat port fills the fields it owns; every field but
 * `unreadCount` is optional, so a copy written by an older page still loads.
 */
import type { ReturnPoint } from '@/model/chat/readState'
import type { SidebarSummary } from '@/model/chat/sidebarSummary'

/** The chat's last messages kept, as on the Mac: enough to scroll back through while the chat loads. */
export const cachedItemLimit = 150

export interface CachedThread {
  /** The transcript, trimmed to `cachedItemLimit` items, in whatever shape the chat port keeps it. */
  state?: unknown
  /** What the sidebar showed, so it shows the same before the chat reads its transcript again. */
  summary?: SidebarSummary
  /** When you last had this chat on screen, in ms. */
  lastViewed?: number | null
  unreadCount: number
  /** Marked unread, and the message it was marked from (`ChatThread` read state). */
  markedUnreadAt?: number | null
  returnPoint?: ReturnPoint | null
  /** The chat port's own: side questions, background tasks and results, held messages, the goal. */
  sideQuestions?: unknown
  backgroundTasks?: unknown
  backgroundResults?: unknown
  heldMessages?: unknown
  goal?: unknown
  /** How full the context was (`ChatUsage`), which the gateway can't say again until the next message. */
  usage?: unknown
}

/** What a room keeps between visits: rooms have no read time in Hermes, so their read state is this browser's. */
export interface CachedRoom {
  lastViewed?: number | null
  unreadCount: number
  /** The newest message as the sidebar showed it, until the room is read again. */
  preview?: string | null
  /** The chat port's own: the room's transcript and cursor. */
  state?: unknown
}

/** Something a Bot did that you aren't looking at. */
export interface AgentAlert {
  /** Stable for a request, so its notification can be taken back. */
  id: string
  /** A reply (`message`), a Bot waiting on you (`needsYou`), a background task done, a goal that ended by itself, or a routine's result in the Inbox. */
  kind: 'message' | 'needsYou' | 'taskFinished' | 'goalEnded' | 'routineResult'
  /** Who in a room spoke, the task that finished, or the routine. */
  subtitle?: string
  /** The Bot that spoke, for a room's message. Absent in a Bot's own chat, where the contact is the Bot. */
  sender?: string
  /** What was said or asked, in plain words. May be private: previews can be turned off. */
  preview: string
  /** A reply that asks you to the Bot's computer. The gateway pushes it as an ordinary message, which a chat set to notify only when it needs you holds back. */
  isComputerAsk?: boolean
  /** The Inbox result it tells of (`resultId`), so opening it opens the Inbox. */
  inboxResult?: string
}
