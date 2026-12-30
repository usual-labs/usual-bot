/** When routines run, and how the calendar and the Inbox lay them out. */
import { describe, expect, it } from 'vitest'
import type { Contact } from '@/model/contact'
import { type DayPart, dayParts, routineCalendar } from '@/model/routines/calendar'
import { type RoutineGroup, wentWrongCount } from '@/model/routines/groups'
import type { InboxResult } from '@/model/routines/inbox'
import { inboxDays } from '@/model/routines/inboxDays'
import { makeRoutine, type Routine } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import { parseCronFields, runTimes } from '@/model/routines/week'

/** Tuesday 8 December 2026, 07:00 UTC. */
const now = 1_796_713_200_000
const minutes = (count: number) => now + count * 60_000

describe('a routine’s times', () => {
  it('reads cron fields', () => {
    const fields = parseCronFields('*/15 9-17 * * mon-fri')!
    expect([...fields.minutes]).toEqual([0, 15, 30, 45])
    expect([...fields.hours]).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17])
    expect([...fields.weekdays]).toEqual([1, 2, 3, 4, 5])
    expect(parseCronFields('0 9 * *')).toBeNull()
    expect(parseCronFields('61 9 * * *')).toBeNull()
  })

  it('runs a routine on its own clock, and puts it on the browser’s day', () => {
    // 8:00 in New York is 13:00 UTC, and 14:00 in Berlin.
    const routine = makeRoutine({ id: 'ny', name: 'NY', schedule: '0 8 * * *', isOn: true, timeZone: { kind: 'zone', id: 'America/New_York' } })
    expect(runTimes(routine, now, now + 86_400_000)[0]).toBe(Date.parse('2026-12-08T13:00:00Z'))
  })

  it('finds an interval’s first run weeks ahead', () => {
    const routine = makeRoutine({ id: 'i', name: 'Watch', schedule: 'every 30m', isOn: true, nextRun: minutes(10) })
    const start = now + 21 * 86_400_000
    expect(runTimes(routine, start, start + 3_600_000)).toEqual([start + 600_000, start + 2_400_000])
  })

  it('skips a time a clock change skips', () => {
    // Europe/Berlin springs forward at 2:00 on 28 March 2027: 2:30 doesn't happen that day.
    const routine = makeRoutine({ id: 'dst', name: 'DST', schedule: '30 2 * * *', isOn: true, timeZone: { kind: 'zone', id: 'Europe/Berlin' } })
    const start = Date.parse('2027-03-27T00:00:00Z')
    const runs = runTimes(routine, start, start + 3 * 86_400_000)
    expect(runs.map((at) => new Date(at).toISOString())).toEqual(['2027-03-27T01:30:00.000Z', '2027-03-29T00:30:00.000Z'])
  })
})

const contact = (id: string, name: string) => ({ id, name, kind: 'agent' }) as Contact

function group(id: string, name: string, routines: Routine[]): RoutineGroup {
  const list = new RoutineList(id, null as never)
  list.showDemo(routines)
  return { contact: contact(id, name), list }
}

const daily = (id: string, hour: number, more: Partial<Routine> = {}) => makeRoutine({ id, name: id, schedule: `0 ${hour} * * *`, isOn: true, timeZone: { kind: 'zone', id: 'UTC' }, ...more })

describe('the calendar', () => {
  /** Tuesday at 15:00. */
  const afternoon = now + 8 * 3_600_000
  const week = (routines: Routine[], at = afternoon, offset = 0, zone = 'UTC') => routineCalendar([group('ops', 'Ops', routines)], at, offset, zone)
  const ids = (calendar: ReturnType<typeof week>, day: number, part: DayPart) => calendar.days[day]!.parts[part].map((run) => `${run.routine.id} ${run.state}${run.wentWrong ? ' wrong' : ''}`)

  it('puts each run on its day and in its part, every Bot’s together in time order', () => {
    const calendar = routineCalendar([group('ops', 'Ops', [daily('late', 9)]), group('atlas', 'Atlas', [daily('early', 8), daily('noon', 12), daily('night', 17)])], now, 0, 'UTC')
    expect(calendar.days).toHaveLength(7)
    expect(ids(calendar, 0, 'morning')).toEqual(['early coming', 'late coming'])
    expect(ids(calendar, 6, 'afternoon')).toEqual(['noon coming'])
    expect(ids(calendar, 6, 'evening')).toEqual(['night coming'])
  })

  it('puts a run on the device’s day', () => {
    // 23:30 in UTC is already tomorrow morning in Berlin.
    const calendar = week([makeRoutine({ id: 'late', name: 'Late', schedule: '30 23 * * *', isOn: true, timeZone: { kind: 'offset', minutes: 0 } })], now, 0, 'Europe/Berlin')
    expect(dayParts.flatMap((part) => ids(calendar, 0, part))).toEqual([])
    expect(ids(calendar, 1, 'morning')).toEqual(['late coming'])
  })

  it('shows today’s last run, and not a time that only the schedule says', () => {
    const ran = daily('ran', 8, { lastRun: afternoon - 7 * 3_600_000 })
    const calendar = week([ran, daily('new', 9)])
    expect(ids(calendar, 0, 'morning')).toEqual(['ran done'])
    expect(ids(calendar, 1, 'morning')).toEqual(['ran coming', 'new coming'])
    expect(ids(week([ran], afternoon, 1), 0, 'morning')).toEqual(['ran coming'])
  })

  it('says a failure once: on today’s run, or on the next one', () => {
    const today = week([daily('a', 8, { lastRun: afternoon - 7 * 3_600_000, lastRunFailed: true })])
    expect(ids(today, 0, 'morning')).toEqual(['a done wrong'])
    expect(ids(today, 1, 'morning')).toEqual(['a coming'])
    const before = week([daily('b', 8, { lastRun: afternoon - 31 * 3_600_000, lastRunBlocked: true })])
    expect(ids(before, 1, 'morning')).toEqual(['b coming wrong'])
    expect(ids(before, 2, 'morning')).toEqual(['b coming'])
  })

  it('makes one entry of a routine that runs more than four times a day, over the days it runs on', () => {
    const calendar = week([
      makeRoutine({ id: 'often', name: 'Often', schedule: '*/30 9-17 * * 1-5', isOn: true, nextRun: afternoon + 1, timeZone: { kind: 'zone', id: 'UTC' } }),
      makeRoutine({ id: 'four', name: 'Four', schedule: 'every 6h', isOn: true, nextRun: afternoon + 60_000 }),
      makeRoutine({ id: 'broken', name: 'Broken', schedule: 'every 5m', isOn: true, nextRun: afternoon + 60_000, lastRunFailed: true })
    ])
    // Tuesday to Friday, then Monday; what needs a look comes first.
    expect(calendar.allDay.map((item) => [item.routine.id, item.spans])).toEqual([
      ['broken', [{ from: 0, to: 6 }]],
      ['often', [{ from: 0, to: 3 }, { from: 6, to: 6 }]]
    ])
    expect(dayParts.flatMap((part) => ids(calendar, 1, part))).toHaveLength(4)
  })

  it('keeps every routine somewhere: running, not this week, paused or finished', () => {
    const calendar = week([
      daily('finished', 8, { isFinished: true }),
      daily('paused', 8, { isOn: false }),
      makeRoutine({ id: 'monthly', name: 'Monthly', schedule: '0 9 1 * *', isOn: true, timeZone: { kind: 'zone', id: 'UTC' } }),
      makeRoutine({ id: 'once', name: 'Once', schedule: 'once in 3h', isOn: true, nextRun: afternoon + 3 * 3_600_000, scheduleKind: 'once' }),
      daily('running', 8, { isRunningNow: true })
    ])
    expect(ids(calendar, 0, 'afternoon')).toEqual(['running running'])
    expect(ids(calendar, 0, 'evening')).toEqual(['once coming'])
    expect(calendar.notThisWeek.map((item) => item.routine.id)).toEqual(['monthly'])
    expect(calendar.off.map((item) => item.routine.id)).toEqual(['paused', 'finished'])
  })

  it('counts the routines that went wrong', () => {
    expect(wentWrongCount([group('ops', 'Ops', [daily('f', 9, { lastRunFailed: true })]), group('atlas', 'Atlas', [daily('b', 8, { lastRunBlocked: true }), daily('ok', 7)])])).toBe(2)
  })
})

it('makes one Inbox row of a routine’s results of a day', () => {
  const at = new Date(2026, 11, 8, 15).getTime()
  const result = (sessionId: string, routineId: string, hoursAgo: number, profile = 'ops'): InboxResult => ({ profile, sessionId, routineId, routineName: 'R', delivered: at - hoursAgo * 3_600_000, preview: '', unread: false, running: false })
  const days = inboxDays([result('1', 'hourly', 0), result('2', 'brief', 1), result('3', 'hourly', 1), result('4', 'hourly', 1, 'atlas'), result('5', 'hourly', 20)])
  expect(days.map((day) => day.rows.map((row) => row.map((item) => item.sessionId)))).toEqual([[['1', '3'], ['2'], ['4']], [['5']]])
})
