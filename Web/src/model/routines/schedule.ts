/** Port of HermesKit/Routines/RoutineSchedule.swift. */

/** Routine schedules in plain words, and the common ones as choices that write a cron expression. */

/** The choices the When picker offers, as the official Hermes app does. */
export type SchedulePreset = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'hourly' | 'every15Minutes' | 'custom'

export const schedulePresets: SchedulePreset[] = ['daily', 'weekdays', 'weekly', 'monthly', 'hourly', 'every15Minutes', 'custom']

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
}

export function makeChoice(preset: SchedulePreset, hour = 9, minute = 0, weekday = 1): ScheduleChoice {
  return { preset, hour, minute, weekday }
}

/** The cron expression the gateway stores, or `null` for Custom. */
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
    case 'custom':
      return null
  }
}

/** The preset `text` is, or Custom with nine o'clock Monday for anything else. */
export function choiceFrom(text: string): ScheduleChoice {
  const custom = makeChoice('custom')
  const cron = parseCron(text)
  if (!cron) return custom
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
 * "Weekdays at 9:00 AM" for "0 9 * * 1-5", "Every 2 hours" for "every 120m". Phrases the gateway
 * kept as typed, like "every monday 9am", come back capitalised.
 */
export function plainWords(schedule: string, locale?: string): string {
  const text = schedule.trim()
  const minutes = /^every (\d+)m$/.exec(text)
  if (minutes) return interval(Number(minutes[1]))
  const cron = parseCron(text)
  const words = cron ? cronWords(cron, locale) : null
  if (words) return words
  return text.charAt(0).toUpperCase() + text.slice(1)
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

/** A time of day as this browser writes it, "9:00 AM" or "09:00". */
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

function cronWords(cron: Cron, locale?: string): string | null {
  if (cron.month !== '*') return null
  if (cron.hour === '*' && cron.day === '*' && cron.weekday === '*') {
    if (cron.minute === '0') return 'Every hour'
    const step = /^\*\/(\d+)$/.exec(cron.minute)
    return step ? `Every ${Number(step[1])} minutes` : null
  }
  const hourStep = /^\*\/(\d+)$/.exec(cron.hour)
  if (cron.minute === '0' && cron.day === '*' && cron.weekday === '*' && hourStep) return `Every ${Number(hourStep[1])} hours`
  const minute = wholeNumber(cron.minute)
  const hour = wholeNumber(cron.hour)
  if (minute === null || hour === null || minute >= 60 || hour >= 24) return null
  const time = timeOfDay(hour, minute, locale)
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

const ordinals = new Intl.PluralRules('en', { type: 'ordinal' })
const suffixes: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' }

function ordinal(number: number): string {
  return `${number}${suffixes[ordinals.select(number)] ?? 'th'}`
}
