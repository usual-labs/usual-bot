/** Which messages sit together (src/features/thread/messageRuns.ts). */
import { describe, expect, it } from 'vitest'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { messageRuns, type RunsAsked } from '@/features/thread/messageRuns'

const noon = new Date(2027, 0, 2, 12).getTime()
const minute = 60_000
const item = (id: number, content: Content, date: number | null = noon): TranscriptItem => ({ id, content, rowId: null, reactions: [], date })
const bot = (id: number, text = 'Done.', date?: number | null) => item(id, { kind: 'assistant', text }, date)
const you = (id: number, text = 'Yes', date?: number | null) => item(id, { kind: 'user', text }, date)
/** The pairs that join, as "1-2". */
const pairs = (items: TranscriptItem[], asked: Partial<RunsAsked> = {}) => {
  const runs = messageRuns(items, { kept: new Set(), exchanges: [], inBubbles: true, newLine: null, cardsAt: items.length, hasLineUnder: () => false, ...asked })
  const below = items.filter(({ id }) => runs.get(id)?.below).map(({ id }) => id)
  const above = items.filter(({ id }) => runs.get(id)?.above).map(({ id }) => id)
  return below.map((id, index) => `${id}-${above[index]}`)
}
const table = '| Flight | Total |\n|---|---:|\n| Morning | €491 |'

describe('messages in a row', () => {
  it('join on both sides, and not across them', () => {
    expect(pairs([you(1), bot(2), bot(3), bot(4), you(5), you(6), bot(7)])).toEqual(['2-3', '3-4', '5-6'])
  })

  it('join across a hidden tool line, but not an artifact’s card', () => {
    expect(pairs([bot(1), item(2, { kind: 'activity', steps: [] }), bot(3)])).toEqual(['1-3'])
    expect(pairs([bot(1), item(2, { kind: 'artifact', id: 'board', name: 'Board', icon: 'page' } as Content), bot(3)])).toEqual([])
  })

  it('part after 15 minutes, and at midnight', () => {
    expect(pairs([bot(1), bot(2, 'a', noon + 15 * minute - 1), bot(3, 'b', noon + 30 * minute - 1)])).toEqual(['1-2'])
    const midnight = new Date(2027, 0, 3).getTime()
    expect(pairs([bot(1, 'a', midnight - minute), bot(2, 'b', midnight + minute)])).toEqual([])
    // An old copy has no dates.
    expect(pairs([bot(1, 'a', null), bot(2, 'b', null)])).toEqual(['1-2'])
  })

  it('part at a table on the side it’s on', () => {
    expect(pairs([bot(1), bot(2, `Totals:\n\n${table}`), bot(3)])).toEqual(['1-2'])
    expect(pairs([bot(1), bot(2, `${table}\n\nNothing booked.`), bot(3)])).toEqual(['2-3'])
    expect(pairs([bot(1), bot(2, `Before\n\n${table}\n\nAfter`), bot(3)])).toEqual(['1-2', '2-3'])
    // Not one: a line between two paragraphs, and a table in code.
    expect(pairs([bot(1), bot(2, 'One | two\n\n---\n\nThree'), bot(3)])).toEqual(['1-2', '2-3'])
    expect(pairs([bot(1), bot(2, `\`\`\`\n${table}\n\`\`\``), bot(3)])).toEqual(['1-2', '2-3'])
  })

  it('part at a file, a reaction, the NEW line, waiting cards, a line under one and a folded exchange', () => {
    expect(pairs([bot(1, 'Here:\nMEDIA:/tmp/a.png'), bot(2)])).toEqual([])
    expect(pairs([{ ...bot(1), reactions: [{ emoji: '👍', byAgent: false }] as TranscriptItem['reactions'] }, bot(2)])).toEqual([])
    expect(pairs([bot(1), bot(2)], { newLine: 2 })).toEqual([])
    expect(pairs([you(1), you(2)], { cardsAt: 1 })).toEqual([])
    expect(pairs([bot(1), bot(2)], { hasLineUnder: ({ id }) => id === 1 })).toEqual([])
    expect(pairs([bot(1), bot(2), bot(3)], { exchanges: [{ start: 0, end: 2 }] as unknown as RunsAsked['exchanges'] })).toEqual([])
  })

  it('with bubbles off, join as replies did before: until a date', () => {
    expect(pairs([you(1), you(2), bot(3), bot(4, table, noon + 20 * minute), bot(5, 'x', noon + 90 * minute)], { inBubbles: false })).toEqual(['3-4'])
  })
})
