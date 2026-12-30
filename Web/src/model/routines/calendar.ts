/**
 * The Routines page's calendar: a week of every Bot's runs, each day in three parts. A routine that runs
 * often is one entry for the whole day, so an hourly one doesn't fill the week. Routines that are off, or
 * on with nothing in this week, are listed apart, so each one is somewhere on the page.
 *
 * Of the past it shows only each routine's last run, and only today's: that's all the list says. A time
 * worked out from the schedule isn't proof it ran, and earlier runs cost the gateway a call per routine.
 */
import { deviceZone, type RoutineClock, wallClock } from '@/model/routines/clock'
import type { RoutineGroup } from '@/model/routines/groups'
import type { Routine } from '@/model/routines/routine'
import { dayStarts, runTimes } from '@/model/routines/week'

export type DayPart = 'morning' | 'afternoon' | 'evening'

export const dayParts: DayPart[] = ['morning', 'afternoon', 'evening']

/** The hour each part starts at. */
const partStart: Record<DayPart, number> = { morning: 0, afternoon: 12, evening: 17 }

export function partOf(hour: number): DayPart {
  return hour < partStart.afternoon ? 'morning' : hour < partStart.evening ? 'afternoon' : 'evening'
}

/** A routine with its Bot. */
export interface BotRoutine {
  group: RoutineGroup
  routine: Routine
}

/** One run in the week. */
export interface CalendarRun extends BotRoutine {
  /** When, in ms. */
  at: number
  state: 'done' | 'running' | 'coming'
  /** The routine's last run went wrong: said once, on that run, or on the next one when it wasn't today. */
  wentWrong: boolean
}

export interface CalendarDay {
  /** Its midnight on the device's clock. */
  start: number
  parts: Record<DayPart, CalendarRun[]>
}

/** A routine that runs often, over the days it runs on. */
export interface AllDayRoutine extends BotRoutine {
  /** Neighbouring days as one stretch, first and last day by their place in the week. */
  spans: Array<{ from: number; to: number }>
}

export interface RoutineCalendar {
  days: CalendarDay[]
  /** What needs a look first, then the soonest to run. */
  allDay: AllDayRoutine[]
  /** On, with nothing in this week. */
  notThisWeek: BotRoutine[]
  /** Paused, then finished. */
  off: BotRoutine[]
}

/** More runs in a day than this and a routine is one entry for the day. */
const mostRuns = 4

export const lastWentWrong = (routine: Routine) => routine.lastRunFailed || routine.lastRunBlocked

/** The week `week` weeks after the one that starts today. */
export function routineCalendar(groups: RoutineGroup[], now = Date.now(), week = 0, zone = deviceZone()): RoutineCalendar {
  const device: RoutineClock = { kind: 'zone', id: zone }
  const starts = dayStarts(now, 7, zone, week * 7)
  const days: CalendarDay[] = starts.slice(0, 7).map((start) => ({ start, parts: { morning: [], afternoon: [], evening: [] } }))
  const calendar: RoutineCalendar = { days, allDay: [], notThisWeek: [], off: [] }
  const place = (day: number, run: CalendarRun) => days[day]!.parts[partOf(wallClock(zone, run.at).hour)].push(run)

  for (const group of groups) {
    for (const routine of group.list.routines) {
      const isRunning = group.list.isRunning(routine)
      const isOff = !routine.isOn || routine.isFinished
      const coming = days.map((_, day) => (isOff ? [] : runTimes(routine, Math.max(starts[day]!, now), starts[day + 1]!, device, mostRuns + 1)))
      if (coming.some((times) => times.length > mostRuns)) {
        calendar.allDay.push({ group, routine, spans: spansOf(coming.map((times) => times.length > 0)) })
        continue
      }
      const ranToday = week === 0 && routine.lastRun !== undefined && routine.lastRun >= starts[0]! && routine.lastRun <= now
      if (ranToday) place(0, { group, routine, at: routine.lastRun!, state: 'done', wentWrong: lastWentWrong(routine) })
      if (week === 0 && isRunning) place(0, { group, routine, at: now, state: 'running', wentWrong: false })
      // A failure from before today has no run here to be on, so the next one says it.
      let owesFailure = week === 0 && !ranToday && lastWentWrong(routine)
      coming.forEach((times, day) => {
        for (const at of times) {
          place(day, { group, routine, at, state: 'coming', wentWrong: owesFailure })
          owesFailure = false
        }
      })
      if (isOff) calendar.off.push({ group, routine })
      else if (coming.every((times) => times.length === 0) && !(week === 0 && isRunning)) calendar.notThisWeek.push({ group, routine })
    }
  }

  for (const day of days) for (const part of dayParts) day.parts[part].sort((a, b) => a.at - b.at)
  const next = ({ routine }: BotRoutine) => routine.nextRun ?? Infinity
  const soonest = (a: BotRoutine, b: BotRoutine) => (next(a) === next(b) ? 0 : next(a) - next(b))
  const wrongFirst = (a: BotRoutine, b: BotRoutine) => Number(lastWentWrong(b.routine)) - Number(lastWentWrong(a.routine))
  calendar.allDay.sort((a, b) => wrongFirst(a, b) || soonest(a, b))
  calendar.notThisWeek.sort((a, b) => wrongFirst(a, b) || soonest(a, b))
  calendar.off.sort((a, b) => Number(a.routine.isFinished) - Number(b.routine.isFinished))
  return calendar
}

function spansOf(runs: boolean[]): AllDayRoutine['spans'] {
  const spans: AllDayRoutine['spans'] = []
  runs.forEach((does, day) => {
    if (!does) return
    const last = spans.at(-1)
    if (last?.to === day - 1) last.to = day
    else spans.push({ from: day, to: day })
  })
  return spans
}
