/**
 * Port of HermesKit/Stores/AppModel+Routines.swift (`RoutineGroup`, `routineGroups`, `ordered`) and
 * RoutineWeekView's `days` in UsualUI/Routines/AllRoutinesView.swift: every Bot's routines, as
 * the Routines page groups and orders them.
 */
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import type { Routine } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { deviceZone } from '@/model/routines/clock'
import { weekDays } from '@/model/routines/week'

/** One Bot's routines. */
export interface RoutineGroup {
  contact: Contact
  list: RoutineList
}

/** Every Bot's routines, hidden Bots' too: a hidden Bot's routines still run. */
export function routineGroups(model: GatewayModel): RoutineGroup[] {
  const seen = new Set<string>()
  const features = profileFeatures(model)
  return [...model.contacts, ...model.hiddenBots]
    .filter((contact) => contact.kind === 'agent' && !seen.has(contact.id) && seen.add(contact.id))
    .map((contact) => ({ contact, list: features.routines(contact) }))
}

/** When it runs next, while it's on. */
const nextOf = (routine: Routine) => (routine.isOn && !routine.isFinished ? routine.nextRun : undefined)

/** A Bot's routines, one running first, then the next to run; paused and finished ones after, as they came. */
export function orderedRoutines(routines: Routine[]): Routine[] {
  return routines
    .map((routine, index) => ({ routine, index }))
    .sort((a, b) => {
      if (a.routine.isRunningNow !== b.routine.isRunningNow) return a.routine.isRunningNow ? -1 : 1
      const [x, y] = [nextOf(a.routine), nextOf(b.routine)]
      if (x !== undefined && y !== undefined && x !== y) return x - y
      if (x !== undefined && y === undefined) return -1
      if (x === undefined && y !== undefined) return 1
      return a.index - b.index
    })
    .map(({ routine }) => routine)
}

/** Bots with a routine running or due soonest first; Bots with none to run after, by name. */
export function orderedGroups(groups: RoutineGroup[]): RoutineGroup[] {
  const firstOf = (group: RoutineGroup) => orderedRoutines(group.list.routines)[0]
  return [...groups].sort((a, b) => {
    const [x, y] = [firstOf(a), firstOf(b)]
    if ((x?.isRunningNow ?? false) !== (y?.isRunningNow ?? false)) return x?.isRunningNow ? -1 : 1
    const [p, q] = [x?.nextRun, y?.nextRun]
    if (p !== undefined && q !== undefined && p !== q) return p - q
    if (p !== undefined && q === undefined) return -1
    if (p === undefined && q !== undefined) return 1
    return a.contact.name.localeCompare(b.contact.name, undefined, { numeric: true, sensitivity: 'base' })
  })
}

/** How many routines went wrong last time: they failed or didn't start. */
export function wentWrongCount(groups: RoutineGroup[]): number {
  return groups.flatMap((group) => group.list.routines).filter((routine) => routine.lastRunFailed || routine.lastRunBlocked).length
}

/** One routine on one day of the Week, with its Bot. */
export interface GroupWeekEntry {
  group: RoutineGroup
  routine: Routine
  first: number
  count: number
}

/** Each Bot's week, merged day by day in time order. */
export function groupWeek(groups: RoutineGroup[], now = Date.now(), zone = deviceZone()): Array<{ start: number; entries: GroupWeekEntry[] }> {
  const merged = weekDays([], now, 7, zone).map((day) => ({ start: day.start, entries: [] as GroupWeekEntry[] }))
  for (const group of groups) {
    const byId = new Map(group.list.routines.map((routine) => [routine.id, routine]))
    weekDays(group.list.routines, now, 7, zone).forEach((day, index) => {
      for (const entry of day.entries) {
        const routine = byId.get(entry.routineId)
        if (routine) merged[index]?.entries.push({ group, routine, first: entry.first, count: entry.count })
      }
    })
  }
  for (const day of merged) day.entries.sort((a, b) => a.first - b.first)
  return merged
}
