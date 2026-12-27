/**
 * Port of UsualUITests/CardPlacementTests.swift, TranscriptWindowTests.swift and WorkingRowTests:
 * which rows a conversation shows, in what order (src/features/thread/transcriptRows.ts).
 */
import { describe, expect, it } from 'vitest'
import { allExchanges } from '@/model/chat/botTalk'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { cardsIndex, isToolActivity, joins, newestPage, showingEarlier, transcriptRows, unansweredFailures, windowFirst, windowPage, windowStart, workingWords } from '@/features/thread/transcriptRows'

const item = (id: number, content: Content = { kind: 'assistant', text: String(id) }): TranscriptItem => ({ id, content, rowId: null, reactions: [], date: null })
const items = (ids: number[]) => ids.map((id) => item(id))
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => from + index)
const ids = (rows: { id: number }[]) => rows.map((row) => row.id)

describe('cards', () => {
  it('sit at the end under the reply being written while nothing follows them', () => {
    const list = items([0, 1, 2])
    expect(cardsIndex(list, null)).toBe(3)
    expect(cardsIndex(list, 2)).toBe(3)
    expect(ids(transcriptRows(list, 3))).toEqual([0, 1, 2, -1, -2])
  })

  it('stay above a message sent while they wait', () => {
    // The card came after item 1; you wrote 2 and the Bot answered 3.
    const list = items([0, 1, 2, 3])
    const split = cardsIndex(list, 1)
    expect(split).toBe(2)
    expect(ids(transcriptRows(list, split))).toEqual([0, 1, -2, 2, 3, -1])
  })

  it('keep their place when the message before them goes', () => {
    // Undo took back items 1 and 2; an item inserted earlier keeps a newer ID.
    expect(cardsIndex(items([0, 3]), 1)).toBe(1)
    expect(cardsIndex(items([0, 7, 1, 2]), 1)).toBe(3)
    expect(cardsIndex(items([4, 5]), 1)).toBe(0)
    expect(cardsIndex(items([0, 1]), -1)).toBe(0)
  })

  it('stay when the window starts after them', () => {
    const list = items([0, 1, 2, 3, 4])
    expect(ids(transcriptRows(list, 5, 3))).toEqual([3, 4, -1, -2])
    expect(ids(transcriptRows(list, 1, 3))).toEqual([-2, 3, 4, -1])
  })
})

describe('exchanges with other Bots', () => {
  it('fold into one row, with a card that came during one after the whole of it', () => {
    const list = items([0, 1, 2, 3, 4])
    list[1] = item(1, { kind: 'botMessage', from: 'CMO', text: 'Move the routines.', isNote: false })
    const exchanges = allExchanges(list)
    expect(exchanges.map((exchange) => [exchange.start, exchange.end])).toEqual([[1, 5]])
    expect(ids(transcriptRows(list, 5, 0, exchanges))).toEqual([0, 1, -1, -2])
    expect(ids(transcriptRows(list, 3, 0, exchanges))).toEqual([0, 1, -1, -2])
    // A window starting inside it still shows it.
    expect(ids(transcriptRows(list, 5, 3, exchanges))).toEqual([1, -1, -2])
  })
})

describe('hidden tool activity', () => {
  it('leaves only what was said', () => {
    const list = items(range(0, 7))
    list[1] = item(1, { kind: 'activity', steps: [] })
    list[2] = item(2, { kind: 'progress', todos: [], helpers: [] })
    list[3] = item(3, { kind: 'routine', name: 'Inbox', output: 'Nothing new.' })
    list[5] = item(5, { kind: 'botMessage', from: 'CMO', text: 'Move the routines.', isNote: false })
    list[6] = item(6, { kind: 'activity', steps: [] })
    const exchanges = allExchanges(list)
    expect(ids(transcriptRows(list, 7, 0, exchanges))).toEqual([0, 1, 2, 3, 4, 5, -1, -2])
    expect(ids(transcriptRows(list, 7, 0, exchanges, false))).toEqual([0, 3, 4, 5, -1, -2])
  })

  it('hides a background command’s report with the tools, and keeps other results', () => {
    expect(isToolActivity(item(0, { kind: 'result', title: 'Done', detail: 'The weekly report is ready.' }))).toBe(false)
    const report = '[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: make test\nOutput:\nok]'
    expect(isToolActivity(item(1, { kind: 'result', title: 'Background Process Finished', detail: report }))).toBe(true)
    // A heartbeat, and Hermes's notes about watching, keep their brackets.
    expect(isToolActivity(item(2, { kind: 'result', title: 'Note', detail: '[Background process proc_1 is still running.]' }))).toBe(true)
    expect(isToolActivity(item(3, { kind: 'result', title: 'Note', detail: '[IMPORTANT: Watch patterns disabled for process proc_1.]' }))).toBe(true)
  })

  it('keeps a failed command no reply followed, once its turn is over', () => {
    const failed: Content = { kind: 'result', title: 'Failed', detail: 'Background process proc_1 exited (exit code 2).\nCommand: make test\nOutput:\nno' }
    const list = [item(0), item(1, failed)]
    expect([...unansweredFailures(list, true)]).toEqual([])
    const kept = unansweredFailures(list, false)
    expect([...kept]).toEqual([1])
    expect(ids(transcriptRows(list, 2, 0, [], false, kept))).toEqual([0, 1, -1, -2])
    // The Bot said something about it.
    expect([...unansweredFailures([...list, item(2)], false)]).toEqual([])
    // You wrote next: nothing answered it.
    expect([...unansweredFailures([...list, item(2, { kind: 'user', text: 'Hi' })], true)]).toEqual([1])
  })

  it('lets replies join across a hidden tool line, but not across a shown one or a date', () => {
    const list = items([0, 1, 2, 3])
    list[1] = item(1, { kind: 'activity', steps: [] })
    list[3] = item(3, { kind: 'activity', steps: [] })
    const hidden = joins(list, 2, new Map(), false)
    expect(hidden).toEqual({ above: true, below: false })
    expect(joins(list, 0, new Map(), false).below).toBe(true)
    expect(joins(list, 2, new Map(), true)).toEqual({ above: false, below: false })
    expect(joins(list, 2, new Map([[2, 'Today']]), false).above).toBe(false)
  })
})

describe('the window of built messages', () => {
  it('opens a long conversation on its newest page', () => {
    const list = items(range(0, 100))
    expect(windowStart(list, newestPage(list))).toBe(100 - windowFirst)
    const short = items(range(0, 10))
    expect(windowStart(short, newestPage(short))).toBe(0)
  })

  it('doesn’t push the top messages out as new ones come', () => {
    const first = newestPage(items(range(0, 100)))
    expect(windowStart(items(range(0, 130)), first)).toBe(100 - windowFirst)
  })

  it('adds pages scrolling up until the first message', () => {
    const list = items(range(0, windowFirst + windowPage + 3))
    let first = newestPage(list)
    expect(windowStart(list, first)).toBe(windowPage + 3)
    first = showingEarlier(list, first)
    expect(windowStart(list, first)).toBe(3)
    first = showingEarlier(list, first)
    expect(windowStart(list, first)).toBe(0)
    expect(showingEarlier(list, first)).toBeNull()
  })

  it('keeps a message a search jumped to shown', () => {
    const list = items(range(0, 100))
    const first = newestPage(list)
    expect(windowStart(list, first, 12)).toBe(12)
    expect(windowStart(list, showingEarlier(list, first, windowPage, 12), 12)).toBe(Math.max(12 - windowPage, 0))
  })

  it('starts at the next message when the first one shown is undone', () => {
    const first = newestPage(items(range(0, windowFirst + 10)))
    expect(first).toBe(10)
    expect(windowStart(items([...range(0, 10), 11, 12]), first)).toBe(10)
  })
})

describe('workingWords', () => {
  const state = (overrides: Partial<{ draft: string; status: string | null; thought: string | null; mood: { face: string; verb: string } | null; items: TranscriptItem[] }>) =>
    ({
      draft: overrides.draft ?? '',
      items: overrides.items ?? [],
      live: { status: overrides.status ?? null, thought: overrides.thought ?? null, mood: overrides.mood ?? null }
    }) as unknown as Parameters<typeof workingWords>[0]

  it('says a reply is being typed once its words come in', () => {
    expect(workingWords(state({}))).toEqual({ text: 'Thinking…' })
    expect(workingWords(state({ draft: 'Hel' }))).toEqual({ text: 'Typing…' })
  })

  it('says what kind of tool runs, and Hermes’s mood between tools without its face to screen readers', () => {
    expect(workingWords(state({ mood: { face: '(¬‿¬)', verb: 'pondering' } }))).toEqual({ text: '(¬‿¬) pondering…', spoken: 'pondering…' })
    const reading = item(0, { kind: 'activity', steps: [{ id: '1', name: 'read_file', context: 'notes.md', state: 'running' }] })
    expect(workingWords(state({ items: [reading] }))).toEqual({ text: 'Reading…' })
    expect(workingWords(state({ thought: 'Check the logs next.' }))).toEqual({ text: 'Check the logs next.' })
  })
})
