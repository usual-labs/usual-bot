/** Port of UsualUI's outline test in ChatFinderTests: a chat's days and your messages, for the rail and Go To. */
import { describe, expect, it } from 'vitest'
import { isOutlineWorthShowing, outlineDay, outlineMarks, outlineSections } from '@/model/chat/chatOutline'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

const now = new Date(2026, 9, 14, 12)
const day = 86_400_000
const item = (id: number, content: Content, date: number | null): TranscriptItem => ({ id, content, date, rowId: null, reactions: [] })

describe('a chat’s outline', () => {
  it('marks each day and your messages', () => {
    const yesterday = now.getTime() - day
    const marks = outlineMarks(
      [
        item(0, { kind: 'user', text: 'plan the launch' }, yesterday),
        item(1, { kind: 'assistant', text: 'Here’s a plan' }, yesterday + 60_000),
        item(2, { kind: 'notice', text: 'A note' }, now.getTime() - 60_000),
        item(3, { kind: 'user', text: 'go' }, now.getTime())
      ],
      now
    )
    expect(marks.map((mark) => `${mark.kind} ${mark.item}`)).toEqual(['day 0', 'yours 0', 'day 3', 'yours 3'])
    expect(marks[0].title).toBe('Yesterday')
    expect(marks[3].place).toBe(1)
    expect(outlineSections(marks).map((section) => section.yours.map((mark) => mark.item))).toEqual([[0], [3]])
    expect(isOutlineWorthShowing(marks)).toBe(true)
  })

  it('has nothing to show for a short chat of one day', () => {
    const marks = outlineMarks([item(0, { kind: 'user', text: 'hi' }, now.getTime()), item(1, { kind: 'assistant', text: 'Hello' }, now.getTime())], now)
    expect(isOutlineWorthShowing(marks)).toBe(false)
  })

  it('keeps messages without a date apart, and cuts a long one', () => {
    const marks = outlineMarks([item(0, { kind: 'user', text: 'a'.repeat(90) }, null)], now)
    expect(outlineSections(marks)).toEqual([{ day: null, yours: marks }])
    expect(marks[0].title).toBe(`${'a'.repeat(80)}…`)
  })

  it('names a day by how long ago it was', () => {
    const named = (date: Date) => outlineDay(date, now, 'en-US')
    expect(named(now)).toBe('Today')
    expect(named(new Date(2026, 9, 13, 23, 59))).toBe('Yesterday')
    expect(named(new Date(2026, 9, 10))).toBe('Saturday')
    expect(named(new Date(2026, 9, 5))).toBe('Mon, Oct 5')
    expect(named(new Date(2025, 9, 12))).toBe('Oct 12, 2025')
  })
})
