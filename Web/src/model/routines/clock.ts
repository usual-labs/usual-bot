/**
 * Port of the time-zone half of HermesKit/Routines/Routine.swift (`timeZone`, `otherClock`) and
 * RoutineSchedule.swift (`clockName`): the clock a routine's schedule keeps. Swift has `TimeZone`;
 * the browser has only zone names, so a clock read from a time's offset ("+01:00") stays an offset.
 */

/** An IANA zone, or a fixed offset from UTC in minutes. */
export type RoutineClock = { kind: 'zone'; id: string } | { kind: 'offset'; minutes: number }

/** This browser's zone, as the system has it. */
export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function partsFormatter(zone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    formatters.set(zone, formatter)
  }
  return formatter
}

/** Whether the browser knows `zone`. */
export function isZone(zone: string): boolean {
  try {
    partsFormatter(zone)
    return true
  } catch {
    return false
  }
}

/** The wall clock in `zone` at `at`, as fields. */
export function wallClock(zone: string, at: number): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = partsFormatter(zone).formatToParts(at)
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') }
}

/** Minutes `zone` is ahead of UTC at `at`. */
export function zoneOffset(zone: string, at: number): number {
  const wall = wallClock(zone, at)
  const asUTC = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)
  return Math.round((asUTC - Math.floor(at / 1000) * 1000) / 60_000)
}

export function clockOffset(clock: RoutineClock, at: number): number {
  return clock.kind === 'zone' ? zoneOffset(clock.id, at) : clock.minutes
}

/** The clock of an ISO 8601 time's offset: `Z`, `+01:00`, `-0530`. */
export function offsetClock(text: string): RoutineClock | null {
  if (text.endsWith('Z')) return { kind: 'offset', minutes: 0 }
  const match = /([+-])(\d{2}):?(\d{2})$/.exec(text)
  if (!match) return null
  const minutes = Number(match[2]) * 60 + Number(match[3])
  return { kind: 'offset', minutes: match[1] === '-' ? -minutes : minutes }
}

/** Whether `clock` keeps the same offset all year. */
function isSteady(clock: RoutineClock, at: number): boolean {
  if (clock.kind === 'offset') return true
  const offset = zoneOffset(clock.id, at)
  const quarter = 91 * 86_400_000
  return [1, 2, 3].every((step) => zoneOffset(clock.id, at + step * quarter) === offset)
}

/** A clock's short name, as people read it beside a time: "UTC", "GMT+1", "EST", "CET". */
export function clockName(clock: RoutineClock, at = Date.now(), locale?: string): string {
  // Browsers say GMT; gateways, Hermes and its Bots say UTC.
  if (clockOffset(clock, at) === 0 && isSteady(clock, at)) return 'UTC'
  if (clock.kind === 'zone') {
    const parts = new Intl.DateTimeFormat(locale ?? 'en-US', { timeZone: clock.id, timeZoneName: 'short' }).formatToParts(at)
    const name = parts.find((part) => part.type === 'timeZoneName')?.value
    if (name) return name
  }
  const minutes = clockOffset(clock, at)
  const sign = minutes < 0 ? '-' : '+'
  const hours = Math.floor(Math.abs(minutes) / 60)
  const rest = Math.abs(minutes) % 60
  return `GMT${sign}${hours}${rest === 0 ? '' : `:${String(rest).padStart(2, '0')}`}`
}

/**
 * The clock its times are on when that isn't `device`'s, to name beside them. A clock that keeps
 * the same offset as the device's at its next or last run reads the same, so it isn't named.
 */
export function otherClock(routine: { timeZone?: RoutineClock; nextRun?: number; lastRun?: number }, device = deviceZone(), now = Date.now()): RoutineClock | null {
  const clock = routine.timeZone
  if (!clock || (clock.kind === 'zone' && clock.id === device)) return null
  const at = routine.nextRun ?? routine.lastRun ?? now
  return clockOffset(clock, at) === zoneOffset(device, at) ? null : clock
}
