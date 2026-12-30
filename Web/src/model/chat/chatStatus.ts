/**
 * What a Bot's chat shows it doing, in the row at its end or in Labs's capsule, besides the line under the name
 * (`nameLine.ts`): one state at a time, the first that applies.
 * 1. the link, since nothing else moves without it;
 * 2. something waiting on you;
 * 3. a running reply;
 * 4. the goal, between its replies;
 * 5. the commands and helpers the Bot left running.
 * As under the name, nothing the model, a tool or the gateway wrote reaches it.
 */
import { type LinkNote, linkNoteText } from '@/gateway/linkStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Goal, GoalPhase } from '@/model/chat/goal'
import { elapsedMinutes, replyWords, spokenMinutes, typingWords } from '@/model/chat/nameLine'
import { backgroundWords, backgroundWork, type RunningWork } from '@/model/chat/runningWork'
import { labs } from '@/model/settings/labs'

export type ChatStatusKind = 'noNetwork' | 'connecting' | 'needsYou' | 'working' | 'typing' | 'goal' | 'goalWaiting' | 'background'

/** The one thing to do about it: go to what waits on you, stop the reply or the goal, or see what runs. */
export type ChatStatusAction = 'showAsk' | 'stopReply' | 'stopGoal' | 'showRunning'

export interface ChatStatus {
  kind: ChatStatusKind
  words: string
  /** When it began (ms); `null` when it has no time to show. */
  since: number | null
  /** How far the goal is. */
  aside: string | null
  action: ChatStatusAction | null
}

export const statusActionWords: Record<ChatStatusAction, { title: string; spoken: string }> = {
  showAsk: { title: 'Show', spoken: 'Show what the Bot needs' },
  stopReply: { title: 'Stop', spoken: 'Stop the reply' },
  stopGoal: { title: 'Stop Goal', spoken: 'Stop the goal' },
  showRunning: { title: 'Show', spoken: 'Show what’s running' }
}

export interface StatusFacts {
  link: LinkNote | null
  needsYou: boolean
  /** What waits on you is a card in the chat, which can be shown. The Bot asking you to its computer is a bar, unless Settings › Labs keeps those off the message box. */
  hasCard: boolean
  /** The chat is being summed up. */
  isMakingRoom: boolean
  reply: ReturnType<typeof replyWords> | null
  goal: Pick<Goal, 'turnsUsed' | 'turnsAllowed'> | null
  goalPhase: GoalPhase | null
  work: Pick<RunningWork, 'since'> | null
}

const turnsOf = ({ turnsUsed, turnsAllowed }: Pick<Goal, 'turnsUsed' | 'turnsAllowed'>) => (turnsAllowed > 0 ? `${turnsUsed} of ${turnsAllowed}` : null)

/** Whether the goal is at work, or will be by itself: its place is in the status then, and a bar of its own otherwise. */
export const isGoalGoing = (phase: GoalPhase | null) => phase === 'working' || phase === 'waiting'

export function chooseStatus({ link, needsYou, hasCard, isMakingRoom, reply, goal, goalPhase, work }: StatusFacts): ChatStatus | null {
  const quiet = { since: null, aside: null, action: null }
  const goalNow = goal && isGoalGoing(goalPhase) ? goal : null
  if (link) return { ...quiet, kind: link === 'noNetwork' ? 'noNetwork' : 'connecting', words: linkNoteText[link] }
  if (needsYou) return { ...quiet, kind: 'needsYou', words: 'Needs you', action: hasCard ? 'showAsk' : null }
  if (reply) {
    return {
      kind: reply.text === typingWords ? 'typing' : 'working',
      words: reply.text,
      since: reply.since ?? null,
      aside: goalNow && ['Goal', turnsOf(goalNow)].filter(Boolean).join(' '),
      // The message box's Stop ends the reply; the goal carries on after it.
      action: goalNow ? 'stopGoal' : 'stopReply'
    }
  }
  if (isMakingRoom) return { ...quiet, kind: 'working', words: 'Making room…' }
  if (goalNow) return { kind: goalPhase === 'waiting' ? 'goalWaiting' : 'goal', words: goalPhase === 'waiting' ? 'Goal waiting' : 'Goal', since: null, aside: turnsOf(goalNow), action: 'stopGoal' }
  if (work) return { kind: 'background', words: backgroundWords, since: work.since, aside: null, action: 'showRunning' }
  return null
}

/** Its time and the goal's count, after its words. */
export function statusDetail(status: ChatStatus, seconds: number | null): string | null {
  return [seconds === null ? null : elapsedMinutes(seconds), status.aside].filter(Boolean).join(' · ') || null
}

/** What a screen reader says for all of it. */
export function spokenStatus(status: ChatStatus, seconds: number | null): string {
  return [status.words, seconds === null ? null : spokenMinutes(seconds), status.aside].filter(Boolean).join(', ')
}

/** A chat's status now. */
export function statusOf(thread: ChatThread, link: LinkNote | null): ChatStatus | null {
  const cards = thread.approvals.length + thread.questions.length + thread.secrets.length + thread.vaultPrompts.length
  return chooseStatus({
    link,
    needsYou: thread.needsYou,
    hasCard: cards > 0 || thread.connection !== null || (labs.clearBox && thread.computerAsk !== null),
    isMakingRoom: thread.isCompressing,
    reply: thread.state.isRunning ? replyWords(thread.state) : null,
    goal: thread.goal,
    goalPhase: thread.goalPhase,
    work: backgroundWork(thread)
  })
}
