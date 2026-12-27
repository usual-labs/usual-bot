/** Port of RoutineViewsTests.swift: a routine's row and page in words. */
import { describe, expect, it } from 'vitest'
import { relativeTime } from '@/features/profile/ProfileParts'
import { errorLine, keepingNumberWithUnit, nextRunWords, routineStatus, scheduleLine } from '@/features/routines/routineWords'
import { makeRoutine } from '@/model/routines/routine'
import { plainWords } from '@/model/routines/schedule'

const now = 1_796_602_032_000 // 2026-12-07 00:07 UTC
const minutes = 60_000
const hours = 60 * minutes

const routine = (fields: Partial<Parameters<typeof makeRoutine>[0]>) => makeRoutine({ id: 'r', name: 'R', schedule: '0 8 * * *', isOn: true, ...fields })

describe('a routine in the list', () => {
  it('keeps the schedule and time on their own line, with the gateway’s text apart', () => {
    const failed = routine({ schedule: '0 6 * * *', nextRun: now + 7 * hours, lastRunFailed: true, lastError: 'Provider timed out' })
    const line = scheduleLine(failed, false, now)
    expect(line.words).toContain('next in 7\u00a0hours')
    expect(line.words).not.toContain('\u0020·')
    expect(line.wentWrong).toBe('Last run failed')
    expect(errorLine(failed)).toBe('Provider timed out')
  })

  it('leaves off a next time that has passed', () => {
    const late = routine({ nextRun: now - 5 * minutes })
    expect(scheduleLine(late, false, now)).toEqual({ words: keepingNumberWithUnit(plainWords(late.schedule)) })
  })

  it('reads a one-off as Once, with the live time', () => {
    const invoice = routine({ schedule: 'once in 3h', nextRun: now + 2 * hours })
    expect(scheduleLine(invoice, false, now).words).toBe('Once\u00a0· in 2\u00a0hours')
    expect(scheduleLine(routine({ schedule: 'once in 3h' }), false, now).words).toBe('Once')
    expect(plainWords('once in 3h', 'en-US')).toBe('Once, in 3 hours')
  })

  it('says a run that didn’t start, a result that wasn’t posted, and one running now', () => {
    const blocked = routine({ lastRunBlocked: true, lastError: 'attached skill is not ready' })
    expect(scheduleLine(blocked, false, now).wentWrong).toBe('Last run didn’t start')
    const lost = routine({ deliveryError: 'no such chat' })
    expect([scheduleLine(lost, false, now).wentWrong, errorLine(lost)]).toEqual(['Last result wasn’t posted', 'no such chat'])
    const running = scheduleLine(blocked, true, now)
    expect([running.running, running.wentWrong]).toEqual(['Running now…', undefined])
  })

  it('says the same relative time in the row and on the page', () => {
    for (const offset of [5 * minutes, 90 * minutes, 2 * hours + 40 * minutes, 23 * hours, 36 * hours, 72 * hours]) {
      const next = routine({ nextRun: now + offset })
      const relative = relativeTime(now + offset, now, false)
      expect(scheduleLine(next, false, now).words.replaceAll('\u00a0', ' ')).toContain(`next ${relative}`)
      expect(nextRunWords(next, now)).toContain(relative)
    }
  })
})

describe('a routine’s own page', () => {
  it('says only when it runs next: how the last run went has a line of its own', () => {
    expect(routineStatus(routine({ lastRunBlocked: true, lastError: 'not ready' }), now)).toBe('')
    expect(routineStatus(routine({ isOn: false }), now)).toBe('Paused')
    expect(routineStatus(routine({ nextRun: now + 2 * hours }), now)).toBe('next in 2 hours')
  })
})
