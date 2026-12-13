/** Port of UsualUITests/DateLabelTests.swift (src/features/thread/dateLabels.ts). */
import { describe, expect, it } from 'vitest'
import { dateLabels, dateText } from '@/features/thread/dateLabels'

// Mid-afternoon, so an hour either way stays on the same day.
const now = new Date(2026, 11, 6, 15, 0, 0)
const hour = 3600 * 1000
const item = (id: number, date: Date | null) => ({ id, date: date?.getTime() ?? null })

describe('dateLabels', () => {
  it('starts the chat with a label, and adds one after a quiet hour or a new day', () => {
    const yesterday = new Date(now.getTime() - 24 * hour)
    const items = [
      item(0, yesterday),
      item(1, new Date(yesterday.getTime() + 5 * 60 * 1000)),
      item(2, null),
      item(3, new Date(now.getTime() - 2 * hour)),
      item(4, new Date(now.getTime() - 2 * hour + 59 * 60 * 1000)),
      item(5, now)
    ]
    const labels = dateLabels(items, now, 'en-US')
    expect([...labels.keys()]).toEqual([0, 3, 5])
    expect(labels.get(0)).toMatch(/^Yesterday /)
    expect(labels.get(3)).toMatch(/^Today /)
  })

  it('gives items without dates no labels', () => {
    expect(dateLabels([item(0, null), item(1, null)], now).size).toBe(0)
  })

  it('parts two messages a minute apart across midnight', () => {
    const late = new Date(2026, 11, 5, 23, 59, 30)
    const early = new Date(2026, 11, 6, 0, 0, 30)
    expect([...dateLabels([item(0, late), item(1, early)], now, 'en-US').keys()]).toEqual([0, 1])
  })
})

describe('dateText', () => {
  it('names the weekday within a week, then the date, then the year', () => {
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * hour)
    expect(dateText(threeDaysAgo, now, 'en-US')).toBe(`${threeDaysAgo.toLocaleDateString('en-US', { weekday: 'long' })} ${threeDaysAgo.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`)
    const lastMonth = new Date(2026, 9, 12, 16, 10)
    expect(dateText(lastMonth, now, 'en-US')).toBe('Oct 12, 4:10 PM')
    const lastYear = new Date(2025, 11, 6, 15, 0)
    expect(dateText(lastYear, now, 'en-US')).toContain('2025')
  })

  it('says Today and Yesterday with the time', () => {
    expect(dateText(new Date(2026, 11, 6, 12, 27), now, 'en-US')).toBe('Today 12:27 PM')
    expect(dateText(new Date(2026, 11, 5, 9, 5), now, 'en-US')).toBe('Yesterday 9:05 AM')
  })
})
