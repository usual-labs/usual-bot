import { describe, expect, it } from 'vitest'
import { chooseNameLine, elapsedMinutes, idleWords, markOf, nameLineOptions, replyWords, spokenMinutes, spokenNameLine, untilNextMinute } from '@/model/chat/nameLine'

const quiet = { link: null, reply: null, work: null, idle: 'Online' }

describe('the line under the name', () => {
  it('puts the link first, then the reply, then what runs in the background', () => {
    const all = { link: 'connecting' as const, reply: { text: 'Working', since: 1 }, work: { since: 2 }, idle: 'Online' }
    expect(chooseNameLine(all)).toEqual({ kind: 'link', note: 'connecting' })
    expect(chooseNameLine({ ...all, link: null })).toEqual({ kind: 'reply', words: 'Working', since: 1 })
    expect(chooseNameLine({ ...all, link: null, reply: null })).toEqual({ kind: 'background', since: 2 })
    expect(chooseNameLine(quiet)).toEqual({ kind: 'idle', words: 'Online' })
  })

  it('says something runs even when Hermes hasn’t said since when', () => {
    const line = chooseNameLine({ ...quiet, work: { since: null } })!
    expect(nameLineOptions(line, null, false)).toEqual(['Running in background'])
    expect(spokenNameLine(line, null)).toBe('Running in the background')
  })

  it('says how many Bots a room has on a wide page only', () => {
    expect(idleWords('room', 3, false)).toBe('3 Bots')
    expect(idleWords('room', 1, false)).toBe('1 Bot')
    expect(idleWords('room', 3, true)).toBeNull()
    expect(idleWords('agent', 0, true)).toBe('Online')
  })

  it('says only Typing or Working, whatever the model or a tool wrote', () => {
    const clock = { began: 40, steps: [], thinkingSince: null, missedEvents: false }
    expect(replyWords({ draft: 'Hel', replyClock: clock })).toEqual({ text: 'Typing' })
    expect(replyWords({ draft: '', replyClock: clock })).toEqual({ text: 'Working', since: 40 })
    expect(replyWords({ draft: '', replyClock: null })).toEqual({ text: 'Working' })
  })

  it('pulses for work, and not for a reply being written', () => {
    expect(markOf({ kind: 'reply', words: 'Working', since: null }, 'agent')).toBe('pulse')
    expect(markOf({ kind: 'reply', words: 'Typing', since: null }, 'agent')).toBe('dot')
    expect(markOf({ kind: 'link', note: 'noNetwork' }, 'agent')).toBe('none')
    expect(markOf({ kind: 'link', note: 'updating' }, 'agent')).toBe('spinner')
    expect(markOf({ kind: 'idle', words: '3 Bots' }, 'room')).toBe('none')
  })
})

describe('how long it has gone', () => {
  it('shows whole minutes, and nothing in the first one', () => {
    expect([59, 60, 3599, 3600, 3900].map(elapsedMinutes)).toEqual([null, '1m', '59m', '1h', '1h 5m'])
    expect([59, 60, 720, 3900].map(spokenMinutes)).toEqual([null, '1 minute', '12 minutes', '1 hour, 5 minutes'])
  })

  it('changes on the minute since it began', () => {
    expect(untilNextMinute(1_000, 1_000)).toBe(60_000)
    expect(untilNextMinute(1_000, 91_000)).toBe(30_000)
  })

  it('drops the time first, then shortens the words on a phone', () => {
    const line = { kind: 'background' as const, since: 0 }
    expect(nameLineOptions(line, 240, false)).toEqual(['Running in background · 4m', 'Running in background'])
    expect(nameLineOptions(line, 240, true)).toEqual(['Running in background · 4m', 'Running in background', 'In background · 4m', 'In background'])
    expect(nameLineOptions({ kind: 'reply', words: 'Working', since: 0 }, 30, false)).toEqual(['Working'])
    expect(spokenNameLine(line, 240)).toBe('Running in the background, 4 minutes')
    expect(spokenNameLine({ kind: 'reply', words: 'Working', since: 0 }, 120)).toBe('Working, 2 minutes')
  })
})
