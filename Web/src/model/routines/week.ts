/**
 * When routines run, for the Routines page's Week and its calendar (`calendar.ts`). Worked out here from each schedule,
 * as Hermes would: a cron expression on the routine's clock, an interval from its next run, a one-off at
 * its next run. A schedule this can't read shows only its next run.
 *
 * Swift has `Calendar`; here a clock turns wall-clock dates into times and back (`wallClock`).
 */
import { deviceZone, type RoutineClock, wallClock, zoneOffset } from '@/model/routines/clock'
import { isOneOff, type Routine } from '@/model/routines/routine'

/** One routine on one day. */
export interface WeekEntry {
  routineId: string
  /** Its first run that day, in ms. */
  first: number
  /** How many times it runs that day: more than a few show as a count, not as times. */
  count: number
}

/** One day of the week, its entries in time order. `start` is its midnight on the browser's clock. */
export interface WeekDay {
  start: number
  entries: WeekEntry[]
}

interface WallDate {
  year: number
  month: number
  day: number
}

/** The date on `clock` at `at`. */
function dateOn(clock: RoutineClock, at: number): WallDate {
  if (clock.kind === 'zone') return wallClock(clock.id, at)
  const shifted = new Date(at + clock.minutes * 60_000)
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() }
}

/** `date` moved by `days`, months and years rolling over. */
function addDays(date: WallDate, days: number): WallDate {
  const moved = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() }
}

/** The time `hour:minute` on `date` has on `clock`; `null` for a time a clock change skips. */
function timeOn(clock: RoutineClock, date: WallDate, hour: number, minute: number): number | null {
  const local = Date.UTC(date.year, date.month - 1, date.day, hour, minute)
  if (clock.kind === 'offset') return local - clock.minutes * 60_000
  let guess = local - zoneOffset(clock.id, local) * 60_000
  guess = local - zoneOffset(clock.id, guess) * 60_000
  const wall = wallClock(clock.id, guess)
  return wall.day === date.day && wall.hour === hour && wall.minute === minute ? guess : null
}

/** A day's first moment on `clock`: midnight, or the hour a clock change starts it at. */
function startOf(clock: RoutineClock, date: WallDate): number {
  for (let hour = 0; hour < 3; hour++) {
    const at = timeOn(clock, date, hour, 0)
    if (at !== null) return at
  }
  return Date.UTC(date.year, date.month - 1, date.day)
}

/** Midnight on `zone`, the device's, of `count` days and the one after them, starting `skip` days after `now`'s. */
export function dayStarts(now: number, count: number, zone = deviceZone(), skip = 0): number[] {
  const device: RoutineClock = { kind: 'zone', id: zone }
  const first = addDays(dateOn(device, now), skip)
  return Array.from({ length: count + 1 }, (_, offset) => startOf(device, addDays(first, offset)))
}

/** The runs of `routines` over `count` days from the start of `now`'s day on `zone`, the browser's. Paused and finished routines don't run. */
export function weekDays(routines: Routine[], now = Date.now(), count = 7, zone = deviceZone()): WeekDay[] {
  const device: RoutineClock = { kind: 'zone', id: zone }
  const starts = dayStarts(now, count, zone)
  const end = starts[count]!
  const byDay = new Map<number, WeekEntry[]>()
  for (const routine of routines) {
    if (!routine.isOn || routine.isFinished) continue
    const runs = runTimes(routine, now, end, device)
    const grouped = new Map<number, number[]>()
    for (const at of runs) {
      const day = startOf(device, dateOn(device, at))
      grouped.set(day, [...(grouped.get(day) ?? []), at])
    }
    for (const [day, dayRuns] of grouped) {
      byDay.set(day, [...(byDay.get(day) ?? []), { routineId: routine.id, first: Math.min(...dayRuns), count: dayRuns.length }])
    }
  }
  return starts.slice(0, count).map((start) => ({
    start,
    entries: (byDay.get(start) ?? []).sort((a, b) => a.first - b.first || a.routineId.localeCompare(b.routineId))
  }))
}

/** Run times of `routine` from `now` until `end`, at most `limit`. `device`: the clock of one that doesn't say its own. */
export function runTimes(routine: Routine, now: number, end: number, device: RoutineClock = { kind: 'zone', id: deviceZone() }, limit = 2000): number[] {
  const text = routine.schedule.trim().toLowerCase()
  const every = intervalMinutes(text)
  if (every !== null && every > 0 && routine.nextRun !== undefined) {
    const runs: number[] = []
    const step = every * 60_000
    // Straight to the first from `now`: a week far ahead is many steps away.
    const first = routine.nextRun + Math.max(0, Math.ceil((now - routine.nextRun) / step)) * step
    for (let at = first; at < end && runs.length < limit; at += step) runs.push(at)
    return runs
  }
  const cron = isOneOff(routine) ? null : parseCronFields(routine.schedule)
  if (cron) return cronTimes(cron, now, end, routine.timeZone ?? device, limit)
  const next = routine.nextRun
  return next !== undefined && next >= now && next < end ? [next] : []
}

/** "every 30m", "every 2h", "every 1d", as the gateway shows an interval or as one was typed. */
function intervalMinutes(text: string): number | null {
  const match = /^every (\d+)\s*([mhd])$/.exec(text)
  if (!match) return null
  const count = Number(match[1])
  return match[2] === 'h' ? count * 60 : match[2] === 'd' ? count * 1440 : count
}

/** A five-field cron expression as the minutes, hours, days, months and weekdays it allows. */
export interface CronFields {
  minutes: Set<number>
  hours: Set<number>
  days: Set<number>
  months: Set<number>
  /** 0 is Sunday; 7 is read as 0. */
  weekdays: Set<number>
  /** Cron runs on a day that matches either field when both are restricted. */
  daysRestricted: boolean
  weekdaysRestricted: boolean
}

const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const monthNames = ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export function parseCronFields(text: string): CronFields | null {
  const fields = text.trim().split(/\s+/).map((field) => field.toLowerCase())
  if (fields.length !== 5) return null
  const minutes = values(fields[0]!, 0, 59)
  const hours = values(fields[1]!, 0, 23)
  const days = values(fields[2]!, 1, 31)
  const months = values(fields[3]!, 1, 12, monthNames)
  const weekdays = values(fields[4]!, 0, 7, dayNames)
  if (!minutes || !hours || !days || !months || !weekdays) return null
  return { minutes, hours, days, months, weekdays: new Set([...weekdays].map((day) => day % 7)), daysRestricted: fields[2] !== '*', weekdaysRestricted: fields[4] !== '*' }
}

/** `*`, `5`, `1-5`, `*\/15`, `1-30/2`, `mon-fri` and lists of them. */
function values(field: string, low: number, high: number, names: string[] = []): Set<number> | null {
  const result = new Set<number>()
  const number = (text: string) => (/^\d+$/.test(text) ? Number(text) : names.indexOf(text) >= 0 ? names.indexOf(text) : null)
  for (const part of field.split(',')) {
    const [span, stepText] = part.split('/', 2) as [string, string | undefined]
    const step = stepText === undefined ? 1 : /^\d+$/.test(stepText) ? Number(stepText) : 0
    if (step <= 0) return null
    let from = low
    let to = high
    if (span !== '*') {
      const bounds = span.split('-', 2)
      const first = number(bounds[0]!)
      if (first === null) return null
      const last = bounds.length === 2 ? number(bounds[1]!) : stepText !== undefined ? high : first
      if (last === null || first > last || first < low || last > high) return null
      from = first
      to = last
    }
    for (let value = from; value <= to; value += step) result.add(value)
  }
  return result.size === 0 ? null : result
}

function matches(cron: CronFields, date: WallDate): boolean {
  if (!cron.months.has(date.month)) return false
  const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()
  if (cron.daysRestricted && cron.weekdaysRestricted) return cron.days.has(date.day) || cron.weekdays.has(weekday)
  if (cron.daysRestricted) return cron.days.has(date.day)
  if (cron.weekdaysRestricted) return cron.weekdays.has(weekday)
  return true
}

/** Its times from `now` until `end`, on `clock`. */
function cronTimes(cron: CronFields, now: number, end: number, clock: RoutineClock, limit: number): number[] {
  const runs: number[] = []
  const hours = [...cron.hours].sort((a, b) => a - b)
  const minutes = [...cron.minutes].sort((a, b) => a - b)
  for (let date = dateOn(clock, now); startOf(clock, date) < end && runs.length < limit; date = addDays(date, 1)) {
    if (!matches(cron, date)) continue
    for (const hour of hours) {
      for (const minute of minutes) {
        // A time a clock change skips has no time; the scheduler skips it too.
        const at = timeOn(clock, date, hour, minute)
        if (at !== null && at >= now && at < end) runs.push(at)
        if (runs.length >= limit) return runs
      }
    }
  }
  return runs
}
