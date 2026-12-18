/**
 * Port of HermesKit/Chat/Goal.swift, and the typed-command rules of ChatThread+Goal.swift.
 *
 * A goal a Bot keeps working toward by itself, reply after reply (Hermes's `/goal`). Hermes keeps
 * it with the chat: after each reply it checks whether the goal is done, and if not sends the Bot
 * on to the next step, until the goal is done, stopped, or out of turns.
 */
import { field, int, isObject, nonBlank, rows, str } from '@/gateway/json'

export type GoalStatus =
  | 'active'
  /** Hermes's word for stopped: by you, out of turns, or because it can't go on. */
  | 'paused'
  | 'done'

export interface Goal {
  /** The goal in the words it was set with. */
  text: string
  status: GoalStatus
  /** Replies counted against the goal so far, yours included: each one is a turn. */
  turnsUsed: number
  turnsAllowed: number
  /** What was added to it since (`/subgoal`): all of it has to hold for the goal to be done. */
  criteria: string[]
  /** Hermes's own reason for stopping it. */
  pausedReason?: string
  /** What Hermes's last check after a reply concluded. */
  lastCheck?: string
  /** What an active goal is waiting for, when Hermes parked it: a background process, or a time. */
  waitingOn?: string
  isWaiting: boolean
}

export function makeGoal(text: string, fields: Partial<Goal> = {}): Goal {
  return { text, status: 'active', turnsUsed: 0, turnsAllowed: 20, criteria: [], isWaiting: false, ...fields }
}

/**
 * `goal` in a control snapshot (`session.control.read`, `session.control.update`). `null` for no
 * goal, and for a state this app doesn't know: showing nothing beats showing it wrongly.
 */
export function parseGoal(value: unknown): Goal | null {
  const text = nonBlank(str(field(value, 'title')))
  const status = str(field(value, 'status'))
  if (text === undefined || (status !== 'active' && status !== 'paused' && status !== 'done')) return null
  const barrier = field(value, 'wait_barrier')
  const goal: Goal = {
    text,
    status,
    turnsUsed: int(field(value, 'turns_used')) ?? 0,
    turnsAllowed: int(field(value, 'max_turns')) ?? 0,
    criteria: rows(field(value, 'subgoals'))
      .map((row) => nonBlank(str(row)))
      .filter((line): line is string => line !== undefined),
    pausedReason: nonBlank(str(field(value, 'paused_reason'))),
    lastCheck: nonBlank(str(field(value, 'last_reason'))),
    isWaiting: isObject(barrier)
  }
  if (isObject(barrier)) goal.waitingOn = nonBlank(str(barrier.reason))
  return goal
}

/** Why a goal isn't going on. */
export type GoalStopReason =
  | { kind: 'byYou' }
  | { kind: 'outOfTurns' }
  /** Hermes judged it can't be finished as it stands, and said why. */
  | { kind: 'blocked'; reason: string }
  /** Anything else Hermes gave as its reason, in its own words. */
  | { kind: 'other'; reason: string }

/** Hermes says it in a sentence of its own; its three usual ones are told apart by how they start (`hermes_cli/goals.py`). */
export function goalStopReason(goal: Goal): GoalStopReason | null {
  if (goal.status !== 'paused') return null
  const reason = goal.pausedReason
  if (reason === undefined || reason === 'user-paused') return { kind: 'byYou' }
  if (reason.startsWith('turn budget exhausted')) return { kind: 'outOfTurns' }
  const blocked = 'judged unachievable: '
  if (reason.startsWith(blocked)) return { kind: 'blocked', reason: reason.slice(blocked.length) }
  return { kind: 'other', reason }
}

/** Why a stopped goal stopped, as a sentence. */
export function goalStopSentence(goal: Goal): string {
  const reason = goalStopReason(goal)
  switch (reason?.kind) {
    case 'outOfTurns':
      return `Stopped: it used all ${goal.turnsAllowed} of its turns.`
    case 'blocked':
      return `Stopped: Hermes found it can’t go on. ${reason.reason}`
    case 'other':
      return `Stopped by Hermes: ${reason.reason}`
    default:
      return 'Stopped by you.'
  }
}

/** How a chat's goal stands right now: Hermes's state for it, and whether anything is running. */
export type GoalPhase =
  /** The Bot is replying, or Hermes is about to send it on. */
  | 'working'
  /** Parked by Hermes until something finishes. */
  | 'waiting'
  /** Still set, but nothing is running and nothing will start by itself: a reply was stopped before it said anything, failed, or the gateway restarted. */
  | 'notRunning'
  | 'stopped'
  | 'done'

/** `/goal` and `/subgoal` only change the goal's state, so Hermes runs them while a reply is under way; other commands wait for it to end. */
export const goalCommands = new Set(['/goal', '/subgoal'])

/** Whether `/goal <argument>` controls the goal there is instead of setting a new one (`is_goal_control` in `hermes_cli/goal_command.py`). */
export function controlsGoal(argument: string): boolean {
  const words = argument.trim().toLowerCase()
  if (['', 'clear', 'stop', 'done'].includes(words)) return true
  const first = words.split(/\s/)[0]
  return ['status', 'show', 'pause', 'resume', 'continue', 'unpause', 'unwait', 'wait', 'gate'].includes(first)
}

export const goalWhileReplying = 'A reply is running. Set a new goal when it ends, or stop this one first.'

export function sameGoal(lhs: Goal | null, rhs: Goal | null): boolean {
  return JSON.stringify(lhs) === JSON.stringify(rhs)
}
