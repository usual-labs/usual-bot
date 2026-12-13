/**
 * Port of UsualUI/Profile/RoutineRunRow.swift's `RoutineDescriptions` and RoutinesView.swift's
 * `RoutineStatus`: routine facts in words, shared by the detail, the editor, the runs and the
 * Routines page.
 */
import { deviceZone, otherClock } from '@/model/routines/clock'
import { deliveryOf, deliveryPlaces, isOneOff, type Routine } from '@/model/routines/routine'
import { type RoutineRun, runDuration } from '@/model/routines/run'
import { plainWords } from '@/model/routines/schedule'
import { dateAndTime, relativeTime } from '@/features/profile/ProfileParts'

/**
 * The schedule in words, its times named with their clock when that isn't this browser's: a job
 * set up elsewhere runs on the gateway's.
 */
export function scheduleWords(routine: Routine, device = deviceZone()): string {
  return plainWords(routine.schedule, undefined, otherClock(routine, device))
}

/** `failure`: whether a failed last run is part of it, as in the list. The detail says it apart. */
export function routineStatus(routine: Routine, failure = true, now = Date.now()): string {
  if (routine.isFinished) return 'Finished'
  if (!routine.isOn) return 'Paused'
  const next = routine.nextRun === undefined ? null : `next ${relativeTime(routine.nextRun, now, false)}`
  const joined = (first: string) => [first, next].filter(Boolean).join(' · ')
  if (failure && routine.lastRunBlocked) return joined(routine.lastError ? `Last run didn’t start: ${routine.lastError}` : 'Last run didn’t start')
  if (failure && routine.lastRunFailed) return joined(routine.lastError ? `Last run failed: ${routine.lastError}` : 'Last run failed')
  if (failure && routine.deliveryError) return joined('Last result wasn’t posted')
  return next ?? ''
}

/** Where a routine's results go, in words. */
export function resultsWords(routine: Routine, profile: string, agentName: string): string {
  const delivery = deliveryOf(routine.deliver, profile)
  if (delivery.kind === 'thisChat') return `Posted in this chat, where ${agentName} reads it and replies.`
  if (delivery.kind === 'pastRunsOnly') return 'Kept in past runs only.'
  if (delivery.kind === 'inbox') return 'Filed in the Inbox, under Routines.'
  return `Sent to ${deliveryPlaces(delivery.raw, profile)}.`
}

/** Stop after, continuity and missed runs, where they differ from the plain routine. */
export function optionsWords(routine: Routine): string | null {
  const parts: string[] = []
  if (routine.repeatTimes !== undefined && !isOneOff(routine)) {
    const left = Math.max(0, routine.repeatTimes - routine.repeatCompleted)
    parts.push(routine.repeatTimes === 1 ? 'Stops after 1 run.' : `Stops after ${routine.repeatTimes} runs; ${left} left.`)
  }
  if (routine.continuity) parts.push('Each run sees the last one’s output.')
  if (routine.catchUp === true) parts.push('A run missed while the gateway was off runs once when it’s back.')
  if (routine.catchUp === false) parts.push('Runs missed while the gateway was off are skipped.')
  return parts.length === 0 ? null : parts.join(' ')
}

/** "Next run tomorrow, 9 Dec 2026, 08:00", or why there's none. */
export function nextRunWords(routine: Routine, now = Date.now()): string | null {
  if (routine.isFinished) return 'It has finished and won’t run again.'
  if (!routine.isOn) return 'Paused, so there’s no next run.'
  if (routine.nextRun === undefined) return null
  return `Next run ${relativeTime(routine.nextRun, now, false)}, ${dateAndTime(routine.nextRun)}`
}

/** Hermes's reason for a stop, said plainly where it's one of its own. */
function stopReason(text: string): string {
  if (text === 'cancelled on request (Stop)') return 'someone pressed Stop.'
  if (text === 'job removed while running') return 'the routine was deleted while it ran.'
  return text
}

/** How a run went, in a sentence. */
export function runOutcome(run: RoutineRun): string {
  switch (run.status) {
    case 'running':
      return 'Running now.'
    case 'finished':
      return run.isScriptOnly ? 'Its script ran.' : 'Finished.'
    case 'incomplete':
      return 'Stopped before giving a final answer.'
    case 'failed':
      return run.reason ? `Failed: ${run.reason}` : 'Failed.'
    case 'didNotRun':
      return run.reason ? `Didn’t run: ${run.reason}` : 'Didn’t run. Hermes stopped it before it started.'
    case 'cancelled':
      return run.reason ? `Stopped: ${stopReason(run.reason)}` : 'Stopped.'
    case 'missed':
      return run.reason ? `Missed: ${run.reason}` : 'Missed while the gateway was off.'
  }
}

/** "8 Dec 2026, 08:00 · took 2 min, 14 sec". */
export function runWhen(run: RoutineRun): string {
  const started = dateAndTime(run.started)
  const duration = runDuration(run)
  return duration === null ? started : `${started} · took ${durationWords(duration)}`
}

/** "14 sec", "2 min, 14 sec", "1 hr, 5 min": the two largest units. */
export function durationWords(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} sec`
  const parts: Array<[number, string]> = [
    [Math.floor(seconds / 3600), 'hr'],
    [Math.floor((seconds % 3600) / 60), 'min'],
    [seconds % 60, 'sec']
  ]
  const first = parts.findIndex(([amount]) => amount > 0)
  return parts
    .slice(first, first + 2)
    .filter(([amount]) => amount > 0)
    .map(([amount, unit]) => `${amount} ${unit}`)
    .join(', ')
}

/** A preview's inline markdown (bold, code) without its marks. */
export function inlineText(markdown: string): string {
  return markdown.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/`([^`]+)`/g, '$1')
}
