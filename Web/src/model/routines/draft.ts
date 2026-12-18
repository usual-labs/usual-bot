/** Port of HermesKit/Routines/RoutineDraft.swift. */
import { deviceZone, isZone } from '@/model/routines/clock'
import { noFeatures, type RoutineFeatures } from '@/model/routines/features'
import { deliveryOf, deliveryValue, isOneOff, sameDelivery, thisChat, type Routine, type RoutineDelivery } from '@/model/routines/routine'
import { isOneOffSchedule, sameSchedule } from '@/model/routines/schedule'

/** What the New Routine and Edit forms hold. */
export interface RoutineDraft {
  name: string
  /** What to do each time. */
  prompt: string
  /** When, as text the gateway parses: "every day at 9am", "0 9 * * 1-5", "every 2h". */
  schedule: string
  delivery: RoutineDelivery
  /** Stop after this many runs; `null` keeps running. Sent only where the gateway takes it. */
  repeatTimes: number | null
  /** Each run is handed the last one's output. */
  continuity: boolean
  /** Runs missed while the gateway was off: run once when back, skip, or Hermes's default (`null`). */
  catchUp: boolean | null
}

export function emptyDraft(): RoutineDraft {
  return { name: '', prompt: '', schedule: '', delivery: thisChat, repeatTimes: null, continuity: false, catchUp: null }
}

/** A form filled with `routine` as it is. */
export function draftFrom(routine: Routine, profile: string): RoutineDraft {
  return {
    name: routine.name,
    prompt: routine.prompt,
    schedule: routine.scheduleText,
    delivery: deliveryOf(routine.deliver, profile),
    repeatTimes: isOneOff(routine) ? null : (routine.repeatTimes ?? null),
    continuity: routine.continuity,
    catchUp: routine.catchUp ?? null
  }
}

/** Something to do and a time to do it. An existing routine that runs a script or skills may have no prompt. */
export function draftIsComplete(draft: RoutineDraft, editing?: Routine | null): boolean {
  if (draft.schedule.trim() === '') return false
  return draft.prompt.trim() !== '' || editing?.worksWithoutPrompt === true
}

/**
 * The body for `POST /api/cron/jobs`. A blank name lets the gateway name it from the prompt. The
 * job keeps `zone`'s clock, so a time picked here means the same time on the gateway. The options
 * go only where `features` says the gateway takes them, and only when set: an older gateway would
 * drop or refuse a field it doesn't know.
 */
export function createBody(draft: RoutineDraft, profile: string, zone: string = deviceZone(), features: RoutineFeatures = noFeatures): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: draft.name.trim(),
    prompt: draft.prompt.trim(),
    schedule: draft.schedule.trim(),
    deliver: deliveryValue(draft.delivery, profile)
  }
  const pinned = pin(zone)
  if (pinned) body.timezone = pinned
  if (features.stopAfter && draft.repeatTimes !== null && draft.repeatTimes > 0 && !isOneOffSchedule(draft.schedule)) body.repeat = draft.repeatTimes
  if (features.continuity && draft.continuity) body.context_from = ['self']
  if (features.missedRuns && draft.catchUp !== null) body.catch_up = draft.catchUp
  return body
}

/** The name Hermes takes for `zone`: an IANA key the browser knows. A bare offset ("GMT+01:00") isn't one. */
export function pin(zone: string): string | null {
  return zone !== '' && !/^GMT[+-]\d/.test(zone) && isZone(zone) ? zone : null
}

/**
 * The `updates` for `PUT /api/cron/jobs/{id}`: only what changed, so an unchanged schedule keeps its
 * next run and other settings the form doesn't show stay as they are.
 */
export function draftUpdates(draft: RoutineDraft, routine: Routine, profile: string): Record<string, unknown> {
  const updates: Record<string, unknown> = {}
  if (draft.name.trim() !== '' && draft.name.trim() !== routine.name) updates.name = draft.name.trim()
  if (draft.prompt.trim() !== routine.prompt.trim()) updates.prompt = draft.prompt.trim()
  if (!sameSchedule(draft.schedule, routine.scheduleText)) updates.schedule = draft.schedule.trim()
  if (!sameDelivery(draft.delivery, deliveryOf(routine.deliver, profile))) updates.deliver = deliveryValue(draft.delivery, profile)
  // A one-off runs once whatever its count says; Hermes sets it when the schedule changes kind.
  const oneOff = isOneOffSchedule(draft.schedule)
  const times = !oneOff && draft.repeatTimes !== null && draft.repeatTimes > 0 ? draft.repeatTimes : undefined
  if (!oneOff && times !== routine.repeatTimes) {
    // The shape Hermes stores, so the runs counted so far stay counted.
    updates.repeat = { times: times ?? null, completed: routine.repeatCompleted }
  }
  if (draft.continuity !== routine.continuity) {
    // Other routines it reads from stay; an empty list clears the field.
    updates.context_from = [...routine.contextFrom, ...(draft.continuity ? ['self'] : [])]
  }
  if (draft.catchUp !== (routine.catchUp ?? null)) updates.catch_up = draft.catchUp
  return updates
}
