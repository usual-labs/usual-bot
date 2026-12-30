import { clockName, type RoutineClock } from '@/model/routines/clock'

/** Routine schedules in plain words, and the common ones as choices that write a cron expression. */

/** The choices the When picker offers, as the official Hermes app does. */
export type SchedulePreset = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'hourly' | 'every15Minutes' | 'interval' | 'once' | 'custom'

export const schedulePresets: SchedulePreset[] = ['daily', 'weekdays', 'weekly', 'monthly', 'hourly', 'every15Minutes', 'interval', 'once', 'custom']

/** The units of an interval or a delay, as Hermes writes them: `30m`, `2h`, `1d`. */
export type ScheduleUnit = 'm' | 'h' | 'd'

export const scheduleUnits: ScheduleUnit[] = ['m', 'h', 'd']

const unitMinutes: Record<ScheduleUnit, number> = { m: 1, h: 60, d: 1440 }

export function unitTitle(unit: ScheduleUnit, amount: number): string {
  const one = amount === 1
  return unit === 'm' ? (one ? 'minute' : 'minutes') : unit === 'h' ? (one ? 'hour' : 'hours') : one ? 'day' : 'days'
}

/** Whether a number of minutes, hours or days goes with it. */
export function presetHasAmount(preset: SchedulePreset): boolean {
  return preset === 'interval' || preset === 'once'
}

/** Whether a time of day goes with it. */
export function presetHasTime(preset: SchedulePreset): boolean {
  return preset === 'daily' || preset === 'weekdays' || preset === 'weekly' || preset === 'monthly'
}

export function presetTitle(preset: SchedulePreset): string {
  switch (preset) {
    case 'daily':
      return 'Every day'
    case 'weekdays':
      return 'Weekdays'
    case 'weekly':
      return 'Every week'
    case 'monthly':
      return 'Every month, on the 1st'
    case 'hourly':
      return 'Every hour'
    case 'every15Minutes':
      return 'Every 15 minutes'
    case 'interval':
      return 'Interval'
    case 'once':
      return 'Once'
    case 'custom':
      return 'Custom'
  }
}

/** A preset with its time, read from or written as a cron expression. */
export interface ScheduleChoice {
  preset: SchedulePreset
  hour: number
  minute: number
  /** 0 is Sunday, as in cron. Weekly only. */
  weekday: number
  /** Interval and Once: how many `unit`s. */
  amount: number
  unit: ScheduleUnit
}

export function makeChoice(preset: SchedulePreset, hour = 9, minute = 0, weekday = 1, amount = 2, unit: ScheduleUnit = 'h'): ScheduleChoice {
  return { preset, hour, minute, weekday, amount, unit }
}

/** What the gateway stores, or `null` for Custom: a cron expression, "every 2h" or "in 30m". */
export function choiceExpression(choice: ScheduleChoice): string | null {
  const { minute, hour, weekday } = choice
  switch (choice.preset) {
    case 'daily':
      return `${minute} ${hour} * * *`
    case 'weekdays':
      return `${minute} ${hour} * * 1-5`
    case 'weekly':
      return `${minute} ${hour} * * ${weekday}`
    case 'monthly':
      return `${minute} ${hour} 1 * *`
    case 'hourly':
      return '0 * * * *'
    case 'every15Minutes':
      return '*/15 * * * *'
    case 'interval':
      return `every ${Math.max(1, choice.amount)}${choice.unit}`
    case 'once':
      return `in ${Math.max(1, choice.amount)}${choice.unit}`
    case 'custom':
      return null
  }
}

/** `minutes` in the largest unit that holds it whole: 120 is 2 hours. */
export function largestUnit(minutes: number): { amount: number; unit: ScheduleUnit } {
  if (minutes % 1440 === 0) return { amount: minutes / 1440, unit: 'd' }
  if (minutes % 60 === 0) return { amount: minutes / 60, unit: 'h' }
  return { amount: minutes, unit: 'm' }
}

/** Minutes in "every 120m" or "in 2h" (`kind` says which), or `null`. */
function spanMinutes(text: string, kind: 'every' | 'in'): number | null {
  const match = new RegExp(`^${kind} (\\d+)\\s*([mhd])$`).exec(text.trim().toLowerCase())
  if (!match) return null
  const count = Number(match[1])
  return count > 0 ? count * unitMinutes[match[2] as ScheduleUnit] : null
}

/** The preset `text` is, or Custom with nine o'clock Monday for anything else. */
export function choiceFrom(text: string): ScheduleChoice {
  const custom = makeChoice('custom')
  // The gateway shows an interval as "every 120m"; one typed reads "every 2h".
  const every = spanMinutes(text, 'every')
  if (every !== null) return { ...custom, preset: 'interval', ...largestUnit(every) }
  const delay = spanMinutes(text, 'in')
  if (delay !== null) return { ...custom, preset: 'once', ...largestUnit(delay) }
  const cron = parseCron(text)
  // A month or a year of its own is Custom: no preset keeps it.
  if (!cron || cron.month !== '*') return custom
  if (cron.minute === '0' && cron.hour === '*' && cron.day === '*' && cron.weekday === '*') return { ...custom, preset: 'hourly' }
  if (cron.minute === '*/15' && cron.hour === '*' && cron.day === '*' && cron.weekday === '*') return { ...custom, preset: 'every15Minutes' }
  const minute = wholeNumber(cron.minute)
  const hour = wholeNumber(cron.hour)
  if (minute === null || hour === null || minute >= 60 || hour >= 24) return custom
  const timed = { ...custom, hour, minute }
  if (cron.day === '*' && cron.weekday === '*') return { ...timed, preset: 'daily' }
  if (cron.day === '*' && cron.weekday === '1-5') return { ...timed, preset: 'weekdays' }
  if (cron.day === '1' && cron.weekday === '*') return { ...timed, preset: 'monthly' }
  if (cron.day === '*') {
    const day = cronWeekday(cron.weekday)
    if (day === null) return custom
    return { ...timed, preset: 'weekly', weekday: day }
  }
  return custom
}

/**
 * The same schedule however it's written: Hermes stores "every 120m" and the form writes "every
 * 2h". Sending one that only reads differently would move the routine's next run.
 */
export function sameSchedule(a: string, b: string): boolean {
  const [x, y] = [a.trim(), b.trim()]
  if (x === y) return true
  const p = choiceFrom(x)
  return p.preset !== 'custom' && choiceExpression(p) === choiceExpression(choiceFrom(y))
}

/** Runs once: a delay ("in 30m") or a date ("2026-03-15T09:00"). */
export function isOneOffSchedule(schedule: string): boolean {
  const text = schedule.trim().toLowerCase()
  return /^in \d+\s*[mhd]$/.test(text) || /^\d{4}-\d{2}-\d{2}/.test(text) || text.startsWith('once')
}

/**
 * "Weekdays at 9:00 AM" for "0 9 * * 1-5", "Every 2 hours" for "every 120m". Phrases the gateway
 * kept as typed, like "every monday 9am", come back capitalised. `clock`: the zone its times are in
 * when that isn't the browser's, named after each time ("8:00 AM UTC").
 */
export function plainWords(schedule: string, locale?: string, clock?: RoutineClock | null): string {
  const text = schedule.trim()
  const every = spanMinutes(text, 'every')
  if (every !== null) return interval(every)
  // The gateway writes "once in 3h" once, when the routine is made, and never updates it.
  const delay = spanMinutes(text.replace(/^once\s+/i, ''), 'in')
  if (delay !== null) return `Once, in ${delayWords(delay)}`
  const cron = parseCron(text)
  const words = cron ? cronWords(cron, locale, clock ?? null) : null
  if (words) return words
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** "2 hours", "30 minutes", "1 day". */
export function delayWords(minutes: number): string {
  const { amount, unit } = largestUnit(minutes)
  return `${amount} ${unitTitle(unit, amount)}`
}

function interval(minutes: number): string {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440
    return days === 1 ? 'Every day' : `Every ${days} days`
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return hours === 1 ? 'Every hour' : `Every ${hours} hours`
  }
  return minutes === 1 ? 'Every minute' : `Every ${minutes} minutes`
}

/** A time of day as this app writes it, "9:00 AM" or "09:00". */
export function timeOfDay(hour: number, minute: number, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(Date.UTC(2000, 0, 1, hour, minute))
}

/** The day names cron's 0–6 stand for, Sunday first. */
export function weekdayName(day: number, locale?: string): string {
  // 2 January 2000 was a Sunday.
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, 0, 2 + (day % 7)))
}

/** The five fields of a cron expression. */
interface Cron {
  minute: string
  hour: string
  day: string
  month: string
  weekday: string
}

function parseCron(text: string): Cron | null {
  const fields = text.split(' ').filter((field) => field !== '')
  if (fields.length !== 5 || !fields.every((field) => /^[A-Za-z\d*\-,/]+$/.test(field))) return null
  const [minute, hour, day, month, weekday] = fields as [string, string, string, string, string]
  return { minute, hour, day, month, weekday }
}

function wholeNumber(text: string): number | null {
  return /^\d+$/.test(text) ? Number(text) : null
}

function cronWeekday(field: string): number | null {
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  const index = names.indexOf(field.toLowerCase())
  if (index >= 0) return index
  const day = wholeNumber(field)
  return day !== null && day <= 7 ? day % 7 : null
}

function cronWords(cron: Cron, locale: string | undefined, clock: RoutineClock | null): string | null {
  if (cron.month !== '*') return null
  if (cron.hour === '*' && cron.day === '*' && cron.weekday === '*') {
    if (cron.minute === '0') return 'Every hour'
    const step = /^\*\/(\d+)$/.exec(cron.minute)
    return step ? `Every ${Number(step[1])} minutes` : null
  }
  const hourStep = /^\*\/(\d+)$/.exec(cron.hour)
  if (cron.minute === '0' && cron.day === '*' && cron.weekday === '*' && hourStep) return `Every ${Number(hourStep[1])} hours`
  const zone = clock ? ` ${clockName(clock, Date.now(), locale)}` : ''
  const repeated = repeatedWords(cron, locale, zone)
  if (repeated) return repeated
  const minute = wholeNumber(cron.minute)
  const hours = cron.hour.split(',').map(wholeNumber)
  if (minute === null || minute >= 60 || hours.length > 4 || hours.some((hour) => hour === null || hour >= 24)) return null
  const times = (hours as number[]).map((hour) => timeOfDay(hour, minute, locale))
  const time = (times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times.at(-1)}` : times[0]) + zone
  const { day, weekday } = cron
  if (day === '*' && weekday === '*') return `Every day at ${time}`
  if (day === '*' && ['1-5', 'mon-fri', 'MON-FRI'].includes(weekday)) return `Weekdays at ${time}`
  if (day === '*' && ['0,6', '6,0', 'sat,sun', 'SAT,SUN'].includes(weekday)) return `Weekends at ${time}`
  if (day === '*') {
    const index = cronWeekday(weekday)
    return index === null ? null : `Every ${weekdayName(index, locale)} at ${time}`
  }
  if (weekday === '*') {
    const date = wholeNumber(day)
    if (date === null || date < 1 || date > 31) return null
    return `Monthly on the ${ordinal(date)} at ${time}`
  }
  return null
}

/** "Every 30 minutes, 7:00 AM–11:30 PM" for a cron that repeats within the day, with its days when those aren't all. */
function repeatedWords(cron: Cron, locale: string | undefined, zone: string): string | null {
  if (cron.day !== '*') return null
  const hours = /^(?:\*|(\d+)-(\d+))(?:\/(\d+))?$/.exec(cron.hour)
  const minutes = /^(?:(\d+)|\*(?:\/(\d+))?)$/.exec(cron.minute)
  if (!hours || !minutes) return null
  const from = Number(hours[1] ?? 0)
  const to = Number(hours[2] ?? 23)
  const hourStep = Number(hours[3] ?? 1)
  const fixed = minutes[1] === undefined ? null : Number(minutes[1])
  const minuteStep = Number(minutes[2] ?? 1)
  if (from > to || to > 23 || hourStep < 1 || minuteStep < 1 || minuteStep > 59 || (fixed ?? 0) > 59) return null
  // Some minutes of some hours: no short way to say it.
  if (fixed === null && hourStep > 1) return null
  const weekday = cronWeekday(cron.weekday)
  const days =
    cron.weekday === '*'
      ? ''
      : ['1-5', 'mon-fri'].includes(cron.weekday.toLowerCase())
        ? ' on weekdays'
        : ['0,6', '6,0', 'sat,sun'].includes(cron.weekday.toLowerCase())
          ? ' on weekends'
          : weekday === null
            ? null
            : ` on ${weekdayName(weekday, locale)}`
  if (days === null) return null
  const often = interval(fixed === null ? minuteStep : hourStep * 60)
  if (hours[1] === undefined) return often + days
  const last = to - ((to - from) % hourStep)
  if (fixed !== null && last === from) return null
  return `${often}${days}, ${timeOfDay(from, fixed ?? 0, locale)}–${timeOfDay(last, fixed ?? 59 - (59 % minuteStep), locale)}${zone}`
}

const ordinals = new Intl.PluralRules('en', { type: 'ordinal' })
const suffixes: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' }

function ordinal(number: number): string {
  return `${number}${suffixes[ordinals.select(number)] ?? 'th'}`
}
