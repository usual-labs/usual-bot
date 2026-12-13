/**
 * Port of RoutineOptionsTests.swift's `RoutineWeekTests`, with the Routines page's ordering of
 * Bots and their routines: when routines run over the coming week, and which comes first.
 */
import { describe, expect, it } from 'vitest'
import type { Contact } from '@/model/contact'
import { groupWeek, orderedGroups, orderedRoutines, type RoutineGroup, wentWrongCount } from '@/model/routines/groups'
import { makeRoutine, type Routine } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import { parseCronFields, runTimes, weekDays } from '@/model/routines/week'

/** Tuesday 8 December 2026, 07:00 UTC. */
const now = 1_796_713_200_000
const minutes = (count: number) => now + count * 60_000

describe('the week', () => {
  it('runs weekdays five times a week', () => {
    const routine = makeRoutine({ id: 'w', name: 'Brief', schedule: '0 9 * * 1-5', isOn: true, timeZone: { kind: 'zone', id: 'UTC' } })
    const days = weekDays([routine], now, 7, 'UTC')
    expect(days).toHaveLength(7)
    expect(days.filter((day) => day.entries.length > 0)).toHaveLength(5)
    expect(days[0]!.entries[0]).toEqual({ routineId: 'w', first: Date.parse('2026-12-08T09:00:00Z'), count: 1 })
  })

  it('counts an interval’s runs a day', () => {
    const routine = makeRoutine({ id: 'i', name: 'Watch', schedule: 'every 30m', isOn: true, nextRun: minutes(10) })
    const days = weekDays([routine], now, 7, 'UTC')
    // 07:10 to midnight is 34 runs; every other day 48.
    expect(days[0]!.entries[0]!.count).toBe(34)
    expect(days[1]!.entries[0]!.count).toBe(48)
  })

  it('leaves out paused routines, and shows a one-off once', () => {
    const paused = makeRoutine({ id: 'p', name: 'P', schedule: '0 9 * * *', isOn: false })
    const once = makeRoutine({ id: 'o', name: 'O', schedule: 'once in 3h', isOn: true, nextRun: minutes(180), scheduleText: 'in 3h', scheduleKind: 'once' })
    const days = weekDays([paused, once], now, 7, 'UTC')
    expect(days.flatMap((day) => day.entries).map((entry) => entry.routineId)).toEqual(['o'])
  })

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
    // 23:30 in UTC is already tomorrow in Berlin.
    const late = makeRoutine({ id: 'late', name: 'Late', schedule: '30 23 * * *', isOn: true, timeZone: { kind: 'offset', minutes: 0 } })
    const days = weekDays([late], now, 7, 'Europe/Berlin')
    expect(days[0]!.entries).toEqual([])
    expect(days[1]!.entries[0]!.first).toBe(Date.parse('2026-12-08T23:30:00Z'))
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

describe('the Routines page’s order', () => {
  it('puts a running routine first, then the soonest, then the rest as they came', () => {
    const paused = makeRoutine({ id: 'paused', name: 'Paused', schedule: '0 9 * * *', isOn: false, nextRun: minutes(5) })
    const later = makeRoutine({ id: 'later', name: 'Later', schedule: '0 9 * * *', isOn: true, nextRun: minutes(120) })
    const soon = makeRoutine({ id: 'soon', name: 'Soon', schedule: '0 9 * * *', isOn: true, nextRun: minutes(30) })
    const running = makeRoutine({ id: 'running', name: 'Running', schedule: 'every 30m', isOn: true, nextRun: minutes(600), isRunningNow: true })
    const finished = makeRoutine({ id: 'finished', name: 'Finished', schedule: 'once', isOn: true, isFinished: true })
    expect(orderedRoutines([paused, later, finished, soon, running]).map((routine) => routine.id)).toEqual(['running', 'soon', 'later', 'paused', 'finished'])
  })

  it('puts Bots with a routine running or due soonest first, and the rest by name', () => {
    const due = (id: string, inMinutes: number, running = false) => makeRoutine({ id, name: id, schedule: '0 9 * * *', isOn: true, nextRun: minutes(inMinutes), isRunningNow: running })
    const groups = [
      group('tutor', 'Tutor', []),
      group('atlas', 'Atlas', [due('a', 60)]),
      group('ledger', 'Ledger', []),
      group('ops', 'Ops', [due('o', 600, true)]),
      group('forge', 'Forge', [due('f', 30)])
    ]
    expect(orderedGroups(groups).map((item) => item.contact.name)).toEqual(['Ops', 'Forge', 'Atlas', 'Ledger', 'Tutor'])
  })

  it('counts the routines that went wrong, and merges each Bot’s week', () => {
    const failed = makeRoutine({ id: 'f', name: 'F', schedule: '0 9 * * *', isOn: true, lastRunFailed: true, timeZone: { kind: 'zone', id: 'UTC' } })
    const blocked = makeRoutine({ id: 'b', name: 'B', schedule: '0 8 * * *', isOn: true, lastRunBlocked: true, timeZone: { kind: 'zone', id: 'UTC' } })
    const groups = [group('ops', 'Ops', [failed]), group('atlas', 'Atlas', [blocked])]
    expect(wentWrongCount(groups)).toBe(2)
    const today = groupWeek(groups, now, 'UTC')[0]!
    expect(today.entries.map((entry) => `${entry.group.contact.name} ${entry.routine.id}`)).toEqual(['Atlas b', 'Ops f'])
  })
})
