/** The queue as it shows at the end of a chat: what's paused first, which goes first, then what sends by itself. */
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'

export interface QueueGroup {
  key: 'paused' | 'waiting'
  /** "Queued · 2" */
  title: string
  /** When they go. */
  why: string
  /** They wait for Resume. */
  isPaused: boolean
  messages: QueuedMessage[]
}

/** Shown at first; the rest are behind a button. */
export const firstQueued = 3

export function queueGroups(thread: ChatThread): QueueGroup[] {
  const queued = thread.queuedOnGateway
  // Hermes 1.0 holds its own queue on Stop; an older one gives it back to the app. One Resume sends both.
  const heldByStop = queued.filter((item) => thread.isHeldByStop(item))
  const held = queued.filter((item) => item.isHeld && !thread.isHeldByStop(item))
  const waiting = queued.filter((item) => !item.isHeld && !thread.isHeldByStop(item))
  const isHere = thread.isAttached || thread.isDemo
  const groups: QueueGroup[] = [
    { key: 'paused', title: '', why: 'Paused', isPaused: true, messages: [...heldByStop, ...held] },
    { key: 'waiting', title: '', why: !isHere ? 'Your gateway sends these after the reply' : thread.state.isRunning ? 'Sends after this reply' : 'Sends next', isPaused: false, messages: waiting }
  ]
  return groups.filter(({ messages }) => messages.length > 0).map((group) => ({ ...group, title: `Queued · ${group.messages.length}` }))
}
