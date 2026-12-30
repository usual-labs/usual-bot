/** Where the cards of a turn's artifacts go in the chat (`cardsByRow`), and what a card does to the replies around it. */
import { describe, expect, it } from 'vitest'
import type { BotExchange } from '@/model/chat/botTalk'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { isOnlyCards, messageBlocks } from '@/features/thread/markdownBlocks'
import { cardsByRow, joins, liveCards, type ShownCard, transcriptRows } from '@/features/thread/transcriptRows'

const item = (id: number, content: Content): TranscriptItem => ({ id, content, rowId: null, reactions: [], date: null })
const you = (id: number) => item(id, { kind: 'user', text: 'Make me a board' })
const reply = (id: number) => item(id, { kind: 'assistant', text: 'Here it is.' })
const steps = (id: number) => item(id, { kind: 'activity', steps: [] } as unknown as Content)
const card = (id: number, artifact: string) => item(id, { kind: 'artifact', id: artifact, name: artifact, icon: 'board' })
const none = new Set<number>()
const names = (cards: ReadonlyMap<number | null, readonly ShownCard[]>) => [...cards].map(([row, shown]) => [row, shown.map(({ id }) => id)])
const making: ShownCard = { id: 'new', name: 'New', icon: 'page', isBusy: true }

describe('the cards of a turn', () => {
  it('are part of the message before them, and get no row', () => {
    const items = [you(1), steps(2), reply(3), card(4, 'board'), card(5, 'chart'), you(6), steps(7), card(8, 'list')]
    expect(names(cardsByRow(items, [], none))).toEqual([
      [3, ['board', 'chart']],
      // A turn that said nothing: under what you wrote.
      [6, ['list']]
    ])
    expect(transcriptRows(items, items.length).map(({ id }) => id)).toEqual([1, 3, 6, -1, -2])
  })

  it('go with the whole exchange they came in', () => {
    const items = [you(1), reply(2), card(3, 'board'), reply(4)]
    const exchange = { start: 1, end: 4 } as BotExchange
    expect(names(cardsByRow(items, [exchange], none))).toEqual([[2, ['board']]])
  })

  it('are under what the running turn said, or with what’s live before it said anything', () => {
    expect(names(cardsByRow([you(1)], [], none, [making], 1))).toEqual([[null, ['new']]])
    expect(names(cardsByRow([you(1), reply(2)], [], none, [making], 1))).toEqual([[2, ['new']]])
    // The reply before isn't this turn's.
    expect(names(cardsByRow([reply(1), you(2)], [], none, [making], 2))).toEqual([[null, ['new']]])
  })

  it('show one with no name once writing it has taken a moment', () => {
    expect([liveCards([], false), liveCards([], true).map(({ id, name }) => [id, name])]).toEqual([[], [[null, 'New artifact']]])
    expect(liveCards([{ ...making, id: 'board' }], true)).toHaveLength(1)
  })

  it('part two replies that would join', () => {
    const joined = [reply(1), steps(2), reply(3)]
    expect(joins(joined, 0, new Map())).toEqual({ above: false, below: true })
    const parted = [reply(1), card(2, 'board'), reply(3)]
    expect([joins(parted, 0, new Map()).below, joins(parted, 2, new Map()).above]).toEqual([false, false])
  })
})

describe('a line that shows a card', () => {
  it('is no words, wherever it is, but for one in code', () => {
    const kinds = (text: string) => messageBlocks(text).map(({ kind }) => kind)
    expect(kinds('Here:\n::artifact{id="board"}\nTell me what to change.')).toEqual(['markdown', 'artifact', 'markdown'])
    expect(kinds('```\n::artifact{id="board"}\n```')).toEqual(['markdown'])
    expect(kinds('::artifact{id="Not An ID"}')).toEqual(['markdown'])
  })

  it('needs no bubble by itself', () => {
    expect([isOnlyCards('::artifact{id="board"}'), isOnlyCards('::artifact{id="a"}\n\n::artifact{id="b"}'), isOnlyCards('Done.\n::artifact{id="a"}'), isOnlyCards('')]).toEqual([true, true, false, false])
  })
})
