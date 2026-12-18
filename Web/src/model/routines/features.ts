/**
 * Port of HermesKit/Routines/RoutineFeatures.swift and DeliveryTarget.swift.
 *
 * What the gateway's cron routes take beyond a routine's name, prompt, schedule and results. Read
 * from the Hermes version `/api/status` names, as the Mac does: no route lists them, and an older
 * gateway drops an unknown field on create or stores it as is on edit, so a choice it can't honour
 * is never offered.
 */
import { isObject, nonBlank } from '@/model/routines/routine'

export interface RoutineFeatures {
  /** Stop a run in flight (`POST /api/cron/jobs/{id}/cancel`). */
  stop: boolean
  /** "Stop after N runs" (`repeat`). */
  stopAfter: boolean
  /** "Each run sees the last one's output" (`self` in `context_from`). */
  continuity: boolean
  /** "Missed runs" (`catch_up`). */
  missedRuns: boolean
}

/** A gateway that didn't say its version: only what every one takes. */
export const noFeatures: RoutineFeatures = { stop: false, stopAfter: false, continuity: false, missedRuns: false }
/** The demo and tests. */
export const allFeatures: RoutineFeatures = { stop: true, stopAfter: true, continuity: true, missedRuns: true }

/** Whether the editor has anything past the basics to show. */
export function hasOptions(features: RoutineFeatures): boolean {
  return features.stopAfter || features.continuity || features.missedRuns
}

/**
 * The cancel route, `catch_up` and the run ledger that `repeat` and Stop count against came in
 * Hermes 0.22.6; `continuity` is in 0.22.7's contract.
 */
export function featuresOf(version: string | null | undefined): RoutineFeatures {
  const parts = version ? versionParts(version) : null
  if (!parts) return noFeatures
  const ledger = atLeast(parts, [0, 22, 6])
  return { stop: ledger, stopAfter: ledger, continuity: atLeast(parts, [0, 22, 7]), missedRuns: ledger }
}

function atLeast(parts: number[], floor: number[]): boolean {
  for (let index = 0; index < floor.length; index++) {
    if (parts[index] !== floor[index]) return parts[index] > floor[index]
  }
  return true
}

/** "0.23.6", "v0.23.6", "0.23.6.dev0", "0.23.6+abc" as `[0, 23, 6]`. */
export function versionParts(version: string): number[] | null {
  const text = version.trim().replace(/^[vV]+/, '')
  const parts: number[] = []
  for (const piece of text.split('.').slice(0, 4)) {
    const digits = /^\d*/.exec(piece)?.[0] ?? ''
    if (digits === '') break
    parts.push(Number(digits))
    if (parts.length === 3 || digits.length !== piece.length) break
  }
  if (parts.length === 0) return null
  return [...parts, ...Array<number>(3 - parts.length).fill(0)]
}

/**
 * A messaging app a routine's results can go to, from `/api/cron/delivery-targets`. Hermes lists
 * the platforms the gateway has connected, each Bot's chat, and "local"; the editor offers the
 * platforms from here, and its own choices for the rest.
 */
export interface DeliveryTarget {
  /** What `deliver` takes: `telegram`, `discord`. */
  id: string
  name: string
  /** Whether the platform has a home channel to send to. Without one, Hermes has nowhere to post. */
  hasHome: boolean
}

/** The messaging apps in the route's answer: not "local", the Inbox or a Bot's chat, which the editor offers as its own choices. */
export function deliveryApps(answer: unknown): DeliveryTarget[] {
  if (!isObject(answer) || !Array.isArray(answer.targets)) return []
  return answer.targets.flatMap((row): DeliveryTarget[] => {
    if (!isObject(row)) return []
    const id = nonBlank(row.id)
    const lower = id?.toLowerCase()
    if (id === undefined || lower === 'local' || lower === 'inbox' || lower?.startsWith('bot-chat')) return []
    return [{ id, name: nonBlank(row.name) ?? id, hasHome: typeof row.home_target_set === 'boolean' ? row.home_target_set : true }]
  })
}
