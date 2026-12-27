import '../src/phone/globals'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { phoneMath } from '../src/chat/math'
import { dayTitle, outlineOf } from '../src/chat/outline'
import { partsOf, segmentsOf } from '../src/chat/Reply'
import { type ChatRow, sameRow } from '../src/chat/rows'
import { piecesOf } from '../src/chat/tables'
import { longPasteIn } from '../src/composer/longPaste'

const item = (id: number, content: TranscriptItem['content'], date: number | null = null): TranscriptItem => ({ id, content, date }) as TranscriptItem

describe('tables', () => {
  it('stand apart from the words around them', () => {
    const pieces = piecesOf('Before\n\n| Name | Cost |\n| :-- | --: |\n| **Tea** | `a|b` |\n| Milk |\n\nAfter')
    expect(pieces.map(({ kind }) => kind)).toEqual(['words', 'table', 'words'])
    const { table } = pieces[1] as Extract<(typeof pieces)[number], { kind: 'table' }>
    expect(table.alignments).toEqual(['leading', 'trailing'])
    // A bar in code is part of its cell, and a short row is filled up.
    expect(table.rows.map((row) => row.map(({ text }) => text))).toEqual([['Tea', 'a|b'], ['Milk', '']])
  })

  it('aren’t found in code, in a list, or in a line with a bar in it', () => {
    for (const words of ['```\n| a | b |\n| - | - |\n```', '- | a | b |\n  | - | - |', 'one | two\nthree']) expect(piecesOf(words)).toEqual([{ kind: 'words', text: words }])
  })
})

it('keeps money as money, and formulas as formulas', () => {
  expect(phoneMath('It costs $5 to $10')).toBe('It costs \\$5 to \\$10')
  expect(phoneMath('So \\(x^2\\) holds')).toBe('So $x^2$ holds')
  expect(phoneMath('```\necho $HOME\n```\n\n\\(y\\)')).toContain('echo $HOME')
})

describe('a reply', () => {
  it('shows each file once, and pictures that come together as one pile', () => {
    const parts = partsOf('Here they are\n\nMEDIA:/tmp/a.png\nMEDIA:/tmp/b.png\n\nMEDIA:/tmp/report.pdf')
    expect(parts.map(({ kind }) => kind)).toEqual(['words', 'pictures', 'file'])
    expect(parts[1]).toMatchObject({ paths: ['/tmp/a.png', '/tmp/b.png'] })
  })

  it('puts a table on a card between its bubbles, and pictures alone in none', () => {
    const kinds = (text: string) => segmentsOf(partsOf(text)).map(({ kind }) => kind)
    expect(kinds('Before\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nAfter\n\nMEDIA:/tmp/report.pdf')).toEqual(['bubble', 'table', 'bubble'])
    expect(kinds('MEDIA:/tmp/a.png\nMEDIA:/tmp/b.png')).toEqual(['bare'])
    expect(kinds('MEDIA:/tmp/a.png')).toEqual(['bubble'])
  })
})

it('lists the days of a chat, with your messages in them', () => {
  const now = new Date(2026, 11, 27, 12)
  const at = (day: number) => new Date(2026, 11, day, 9).getTime()
  const days = outlineOf([item(1, { kind: 'user', text: 'First' }, at(25)), item(2, { kind: 'assistant', text: 'Yes' }, at(25)), item(3, { kind: 'assistant', text: 'Morning' }, at(27)), item(4, { kind: 'user', text: 'x'.repeat(90) }, at(27))], now)
  expect(days.map(({ day }) => day?.title)).toEqual([new Date(at(25)).toLocaleDateString(undefined, { weekday: 'long' }), 'Today'])
  expect(days[0]!.yours).toEqual([{ item: 1, title: 'First' }])
  expect(days[1]!.yours[0]!.title).toHaveLength(81)
  expect(dayTitle(new Date(2026, 11, 26, 23), now)).toBe('Yesterday')
})

it('takes a row for the same when only its making is new', () => {
  const row = (text: string, answers = 'Forge'): ChatRow => ({ kind: 'replying', key: 'a', author: null, words: { text, detail: answers } as never })
  expect(sameRow(row('Thinking'), row('Thinking'))).toBe(true)
  expect(sameRow(row('Thinking'), row('Reading'))).toBe(false)
  expect(sameRow(row('Thinking'), row('Thinking', 'Atlas'))).toBe(false)
})

it('finds a long paste in the box, and leaves a short one', () => {
  const long = Array.from({ length: 80 }, (_, index) => `line ${index}`).join('\n')
  expect(longPasteIn('before after', `before ${long}after`)).toBe(long)
  expect(longPasteIn('', 'short')).toBeNull()
})
