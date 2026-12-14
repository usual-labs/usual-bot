/** A scrolling list ends partway through a row (src/lib/partRow.ts). */
import { describe, expect, it } from 'vitest'
import { partRowHeight } from '@/lib/partRow'

const rows = (count: number, height: number, top = 8) => Array.from({ length: count }, (_, index) => ({ top: top + index * height, bottom: top + (index + 1) * height }))

describe('partRowHeight', () => {
  it('cuts the row that crosses the limit through its middle', () => {
    // 50 px rows after 8 px of padding: the eighth (358–408) crosses 400, so the list ends at its middle.
    expect(partRowHeight(rows(17, 50), 400, 866)).toBe(383)
  })

  it('cuts the row before when the crossing row’s middle is past the limit', () => {
    // The eighth row (358–408 at 50 px) has its middle at 383; with a 380 limit the seventh's (333) is used.
    expect(partRowHeight(rows(17, 50), 380, 866)).toBe(333)
  })

  it('keeps whole rows when everything fits', () => {
    expect(partRowHeight(rows(5, 50), 400, 266)).toBeNull()
  })
})
