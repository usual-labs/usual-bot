/** Port of UsualUI/Thread/GoalBar.swift's `GoalWording`: what the goal bar says, apart from the view so the words can be checked. */
import { type Goal, type GoalPhase, goalStopSentence } from '@/model/chat/goal'

export type GoalAction = 'stop' | 'carryOn' | 'clear'

export const goalActionLabel: Record<GoalAction, string> = { stop: 'Stop Goal', carryOn: 'Continue', clear: 'Clear' }
export const goalActionSpoken: Record<GoalAction, string> = { stop: 'Stop the goal', carryOn: 'Continue the goal', clear: 'Clear the goal' }
export const goalActionHint: Record<GoalAction, string> = {
  stop: 'Stops the goal and the reply that’s running. You can continue it later.',
  carryOn: 'Carries on with the goal, with a full set of turns',
  clear: 'Removes the goal. The conversation stays.'
}

export function goalTitle(phase: GoalPhase): string {
  switch (phase) {
    case 'working':
      return 'Goal'
    case 'waiting':
      return 'Goal waiting'
    case 'notRunning':
      return 'Goal not running'
    case 'stopped':
      return 'Goal stopped'
    case 'done':
      return 'Goal done'
  }
}

/** The one button on the closed bar. */
export function mainGoalAction(phase: GoalPhase): GoalAction {
  if (phase === 'working' || phase === 'waiting') return 'stop'
  return phase === 'done' ? 'clear' : 'carryOn'
}

export function goalActions(phase: GoalPhase): GoalAction[] {
  if (phase === 'working' || phase === 'waiting') return ['stop']
  return phase === 'done' ? ['clear'] : ['carryOn', 'clear']
}

function turns(goal: Goal): string {
  return `${goal.turnsUsed} of ${goal.turnsAllowed} turns used`
}

/** The closed bar for screen readers: state, the goal, and how far along. */
export function goalSpoken(goal: Goal, phase: GoalPhase, offline: boolean): string {
  const parts = [`${goalTitle(phase)}: ${goal.text}`]
  if ((phase === 'working' || phase === 'waiting') && goal.turnsAllowed > 0) parts.push(turns(goal))
  if (offline) parts.push('Offline, so this is how it stood when last seen.')
  return parts.join('. ')
}

/** The count beside the closed bar's words. */
export function goalSideNote(goal: Goal, phase: GoalPhase, offline: boolean): string | null {
  if (offline) return 'Offline'
  if ((phase !== 'working' && phase !== 'waiting') || goal.turnsAllowed <= 0) return null
  return `${goal.turnsUsed} of ${goal.turnsAllowed}`
}

/** The lines under the goal's words in the open bar: how it stands and why, how far along, what Hermes last made of it, and what else has to hold. */
export function goalDetails(goal: Goal, phase: GoalPhase, agent: string, offline: boolean): string[] {
  const lines: string[] = []
  switch (phase) {
    case 'working':
      lines.push(`${agent} keeps working on this by itself. After each reply, Hermes checks whether it’s done.`)
      break
    case 'waiting':
      lines.push(goal.waitingOn ? `Waiting for ${goal.waitingOn}. It goes on by itself after that.` : 'Waiting for something that’s still running. It goes on by itself after that.')
      break
    case 'notRunning':
      lines.push('Nothing is running for this goal. Continue picks it up, and so does a message.')
      break
    case 'stopped':
      lines.push(goalStopSentence(goal))
      break
    case 'done':
      lines.push(goal.lastCheck ? `Hermes judged it done: ${goal.lastCheck}` : 'Hermes judged it done.')
      break
  }
  if (goal.turnsAllowed > 0 && phase !== 'done') lines.push(turns(goal))
  if ((phase === 'working' || phase === 'waiting' || phase === 'notRunning') && goal.lastCheck) lines.push(`Last check: ${goal.lastCheck}`)
  if (goal.criteria.length > 0) lines.push(`Also has to hold: ${goal.criteria.join(' · ')}`)
  if (offline) lines.push('You’re offline, so this is how it stood when last seen.')
  return lines
}
