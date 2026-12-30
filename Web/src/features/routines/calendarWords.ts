/** The calendar's words and times: its days, its runs, and where New Routine starts from. */
import { separator } from '@/features/routines/routineWords'
import type { CalendarRun, DayPart } from '@/model/routines/calendar'
import { partOf } from '@/model/routines/calendar'
import { routineTitle } from '@/model/routines/routine'
import { makeChoice, type ScheduleChoice } from '@/model/routines/schedule'

export const isSameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

/** "Today", "Yesterday", "Tomorrow", then "Friday, Dec 12". */
export function dayTitle(start: number, now = Date.now()): string {
  const near = (days: number) => {
    const today = new Date(now)
    return isSameDay(start, new Date(today.getFullYear(), today.getMonth(), today.getDate() + days).getTime())
  }
  if (near(0)) return 'Today'
  if (near(1)) return 'Tomorrow'
  if (near(-1)) return 'Yesterday'
  return new Date(start).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}

/** "Dec 30 – Jan 5". */
export function weekTitle(starts: number[]): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).formatRange(starts[0]!, starts.at(-1)!)
}

/** "Thursday, Dec 31, morning". */
export const cellName = (start: number, part: DayPart, now = Date.now()) => `${dayTitle(start, now)}, ${part}`

export const timeOf = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** Under a run's name: when, and how it went where that's worth saying. */
export function runWords(run: CalendarRun): string {
  if (run.state === 'running') return 'Running now…'
  if (!run.wentWrong) return timeOf(run.at)
  const { lastRunBlocked } = run.routine
  if (run.state === 'done') return timeOf(run.at) + separator + (lastRunBlocked ? 'Didn’t start' : 'Failed')
  return timeOf(run.at) + separator + (lastRunBlocked ? 'last run didn’t start' : 'last run failed')
}

/** What a screen reader says for a run. */
export function runName(run: CalendarRun): string {
  return [routineTitle(run.routine, run.group.list.profile), run.group.contact.name, runWords(run), run.state === 'done' && !run.wentWrong ? 'done' : ''].filter(Boolean).join(', ')
}

const usualHour: Record<DayPart, number> = { morning: 9, afternoon: 14, evening: 18 }

/** Where New Routine starts from an empty place in the week: that weekday, at an hour in that part. `null` once it has passed. */
export function timeIn(start: number, part: DayPart, now = Date.now()): ScheduleChoice | null {
  const weekday = new Date(start).getDay()
  const usual = usualHour[part]
  const hour = isSameDay(start, now) ? Math.max(usual, new Date(now).getHours() + 1) : usual
  return hour < 24 && partOf(hour) === part ? makeChoice('weekly', hour, 0, weekday) : null
}
