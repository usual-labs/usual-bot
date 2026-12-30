/**
 * Where a chat puts what otherwise sits in bars above its message box (Settings › Labs): what's at work
 * goes in one button in its header, and the rest at its end. The gateway's own, the connection and a plan
 * limit, are about every Bot, so they're with the chat list (`gatewayNotices.ts`).
 */
import type { ChatThread } from '@/model/chat/ChatThread'
import { isGoalGoing } from '@/model/chat/chatStatus'
import type { Goal, GoalPhase } from '@/model/chat/goal'
import { goalStopReason, goalStopSentence } from '@/model/chat/goal'
import type { BackgroundTask } from '@/model/chat/queuedMessage'
import { backgroundWork, type RunningWork } from '@/model/chat/runningWork'
import { local } from '@/lib/storage'

/** What the Bot is at besides the reply that's running. */
export interface HeaderWork {
  /** While it's going: how it ended is at the end of the chat. */
  goal: { goal: Goal; phase: GoalPhase } | null
  tasks: readonly BackgroundTask[]
  work: RunningWork | null
  count: number
  /** On the button: "Goal", or "3 running". */
  words: string
  spoken: string
}

export function headerWork(thread: ChatThread): HeaderWork | null {
  const { goalPhase, backgroundTasks: tasks } = thread
  const goal = thread.goal && goalPhase && isGoalGoing(goalPhase) ? { goal: thread.goal, phase: goalPhase } : null
  const work = backgroundWork(thread)
  const others = tasks.length + (work ? work.processes.length + work.helpers.length : 0)
  const count = others + (goal ? 1 : 0)
  if (count === 0) return null
  const running = `${count} running`
  return { goal, tasks, work, count, words: others === 0 ? 'Goal' : running, spoken: others === 0 ? 'Show the goal' : `Show what’s running, ${count}` }
}

/** A goal that isn't going any more: what the chat's end says about it. */
export interface EndedGoal {
  goal: Goal
  phase: Extract<GoalPhase, 'stopped' | 'notRunning' | 'done'>
  /** Why, when you didn't stop it yourself. */
  why: string | null
}

const doneKey = 'doneGoalsSeen'
const mostKept = 50

/** A goal as this device remembers it: a number made of its words, which aren't kept. */
function markOf(chat: string, goal: Goal): string {
  let mark = 0
  for (const letter of `${chat}\n${goal.text}\n${goal.turnsUsed}\n${goal.lastCheck ?? ''}`) mark = (mark * 31 + letter.codePointAt(0)!) | 0
  return String(mark)
}

const seen = () => (local.get(doneKey) ?? '').split(' ').filter(Boolean)

/** A done goal is news until the chat goes on: Hermes keeps it until it's cleared, and would have it there for good. */
export function noteGoalSeen(chat: string, goal: Goal) {
  const mark = markOf(chat, goal)
  if (!seen().includes(mark)) local.set(doneKey, [...seen(), mark].slice(-mostKept).join(' '))
}

export function endedGoal(chat: string, thread: ChatThread): EndedGoal | null {
  const { goal, goalPhase: phase } = thread
  if (!goal || !phase || phase === 'working' || phase === 'waiting') return null
  if (phase === 'done' && (thread.state.isRunning || seen().includes(markOf(chat, goal)))) return null
  const reason = goalStopReason(goal)
  return { goal, phase, why: reason && reason.kind !== 'byYou' ? goalStopSentence(goal) : null }
}
