/** Which rows a conversation shows, in what order (src/features/thread/transcriptRows.ts). */
import { describe, expect, it } from 'vitest'
import { allExchanges } from '@/model/chat/botTalk'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { cardsIndex, isToolActivity, joins, startedByWork, transcriptRows, unansweredFailures, workingWords } from '@/features/thread/transcriptRows'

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

  it('go with the end when the newest messages aren’t shown', () => {
    expect(ids(transcriptRows(items(range(0, 40)), 40, 10, [], new Set(), 13))).toEqual([10, 11, 12])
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
    expect(ids(transcriptRows(list, 7, 0, exchanges))).toEqual([0, 3, 4, 5, -1, -2])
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
    expect(ids(transcriptRows(list, 2, 0, [], kept))).toEqual([0, 1, -1, -2])
    // The Bot said something about it.
    expect([...unansweredFailures([...list, item(2)], false)]).toEqual([])
    // You wrote next: nothing answered it.
    expect([...unansweredFailures([...list, item(2, { kind: 'user', text: 'Hi' })], true)]).toEqual([1])
  })

  it('knows a reply that background work started from one you asked for', () => {
    const ended: Content = { kind: 'result', title: 'Finished', detail: 'Background process proc_1 completed normally (exit code 0).\nCommand: make test\nOutput:\nok' }
    const activity: Content = { kind: 'activity', steps: [] }
    const list = [item(0, { kind: 'user', text: 'Test it' }), item(1, activity), item(2), item(3, ended), item(4), item(5, activity), item(6)]
    expect([2, 4, 6].map((index) => startedByWork(list, index))).toEqual([false, true, true])
    // A routine's output isn't background work, nor is a chat's first line.
    expect(startedByWork([item(0, { kind: 'routine', name: 'Inbox', output: '' }), item(1)], 1)).toBe(false)
    expect(startedByWork([item(0)], 0)).toBe(false)
  })

  it('lets replies join across a hidden tool line, but not across a date', () => {
    const list = items([0, 1, 2, 3])
    list[1] = item(1, { kind: 'activity', steps: [] })
    list[3] = item(3, { kind: 'activity', steps: [] })
    const hidden = joins(list, 2, new Map())
    expect(hidden).toEqual({ above: true, below: false })
    expect(joins(list, 0, new Map()).below).toBe(true)
    expect(joins(list, 2, new Map([[2, 'Today']])).above).toBe(false)
  })
})


describe('workingWords', () => {
  it('says Typing once the words come in, and Working for anything before', () => {
    const clock = { began: 40, steps: [], thinkingSince: null, missedEvents: false }
    expect(workingWords({ draft: '', replyClock: clock })).toEqual({ text: 'Working', since: 40 })
    expect(workingWords({ draft: 'Hel', replyClock: clock })).toEqual({ text: 'Typing' })
  })
})
