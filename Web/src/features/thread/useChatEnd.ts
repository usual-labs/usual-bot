/** What a chat ends with instead of in bars above its message box (`chatPlaces.ts`), for both apps. Draws nothing. */
import { useEffect } from 'react'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type EndedGoal, endedGoal, noteGoalSeen } from '@/model/chat/chatPlaces'
import { useLabs } from '@/model/settings/labs'

export interface ChatEnd {
  goal: EndedGoal | null
  /** The Bot asks you to its computer, and its screen isn't in the chat to say so. */
  asks: boolean
  /** Any of these, a side question or a Stop that failed. */
  hasNotes: boolean
  hasQueue: boolean
  /** Changes when something comes or goes. */
  key: string
}

const nothing: ChatEnd = { goal: null, asks: false, hasNotes: false, hasQueue: false, key: '' }

export function useChatEnd(chat: string, thread: ChatThread): ChatEnd {
  const { clearBox, liveScreen } = useLabs()
  const { goal, goalPhase, sideQuestions, stopFailure } = thread
  const { isRunning } = thread.state
  // The chat went on after it: done is old news.
  useEffect(() => {
    if (clearBox && isRunning && goal && goalPhase === 'done') noteGoalSeen(chat, goal)
  }, [clearBox, isRunning, goal, goalPhase, chat])
  if (!clearBox) return nothing
  const ended = endedGoal(chat, thread)
  const asks = thread.computerAsk !== null && !liveScreen
  const queued = thread.queuedOnGateway.length
  const answers = sideQuestions.map(({ id, answer }) => id + answer.kind).join()
  return {
    goal: ended,
    asks,
    hasNotes: ended !== null || asks || sideQuestions.length > 0 || stopFailure !== null,
    hasQueue: queued > 0,
    key: [ended?.phase, asks, answers, stopFailure !== null, queued].join('|')
  }
}
