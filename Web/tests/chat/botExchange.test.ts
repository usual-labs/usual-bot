/** Where one Bot's talk with another ends, when nothing in the history says so (`ExchangeEnd` in src/model/chat/botTalk.ts). */
import { describe, expect, it } from 'vitest'
import { allExchanges, lastExchange } from '@/model/chat/botTalk'
import { news } from '@/model/chat/gatewayTurn'
import { summarizeState } from '@/model/chat/summary'
import { ThreadState } from '@/model/chat/threadState'
import { parseHistory } from '@/model/chat/transcriptItem'

const minute = 60
const hour = 60 * minute
const start = 1_700_000_000

const ask = { role: 'user', display_kind: 'internal_notification', text: 'Message from 🤖 Atlas (@atlas): Please check the draft.', timestamp: start }
const said = (after: number, text: string) => ({ role: 'assistant', text, timestamp: start + after })
const tool = (after: number) => ({ role: 'tool', name: 'terminal', tool_call_id: `call-${after}`, timestamp: start + after })
const you = (after: number) => ({ role: 'user', text: 'Yes, please.', timestamp: start + after })

/** The chat after `rows`: which items fold, whether the newest ones do, and what counts as unread. */
function chat(...rows: object[]) {
  const history = parseHistory([ask, ...rows])
  const state = ThreadState.fromHistory(history, false)
  return {
    folded: allExchanges(state.items).map(({ start: from, end }) => [from, end]),
    isLast: lastExchange(state.items) !== null,
    unread: news(history).map((message) => message.text),
    line: summarizeState(state, lastExchange(state.items) !== null).line?.text
  }
}

describe('what a Bot says later, by itself', () => {
  it('is a message to you, not a part of its talk with another Bot', () => {
    // #428: a reminder a day and a half later, whose prompt Hermes leaves out.
    const reminder = 'Would you like to schedule the review?'
    const later = chat(said(45, 'I checked the draft.'), said(37 * hour, reminder))
    expect(later).toEqual({ folded: [[0, 2]], isLast: false, unread: [reminder], line: reminder })
    // Nor once you answered it.
    expect(chat(said(45, 'I checked the draft.'), said(37 * hour, reminder), you(40 * hour)).folded).toEqual([[0, 2]])
  })

  it('is one a few minutes later too, when no tool was used in between', () => {
    expect(chat(said(45, 'I checked the draft.'), said(6 * minute, 'Time for your walk.')).folded).toEqual([[0, 2]])
  })

  it('takes the tools it used with it', () => {
    const later = chat(said(45, 'I checked the draft.'), tool(9 * hour), said(9 * hour + 5, 'It’s raining in Berlin.'))
    expect(later).toMatchObject({ folded: [[0, 2]], isLast: false, unread: ['It’s raining in Berlin.'] })
  })

  it('is one after a note the Bot didn’t answer', () => {
    expect(chat(said(5, 'NO_REPLY'), said(20 * hour, 'Good morning.'))).toMatchObject({ folded: [[0, 1]], unread: ['Good morning.'] })
  })
})

describe('the talk with another Bot', () => {
  it('stays whole while the Bot works on it, however long that takes', () => {
    const rows = [said(20, 'Let me look.'), tool(10 * minute), tool(3 * hour), said(3 * hour + 30, 'All good.')]
    expect(chat(...rows)).toEqual({ folded: [[0, 4]], isLast: true, unread: [], line: 'Talked with Atlas' })
  })

  it('keeps a reply in two parts', () => {
    expect(chat(said(20, 'First part.'), said(35, 'Second part.'))).toMatchObject({ folded: [[0, 3]], isLast: true, unread: [] })
  })

  it('ends at your message, and stays whole when Hermes gave no times', () => {
    expect(chat(said(20, 'Done.'), you(30), said(40, 'On it.'))).toMatchObject({ folded: [[0, 2]], isLast: false, unread: ['On it.'] })
    const untimed = parseHistory([{ ...ask, timestamp: undefined }, { role: 'assistant', text: 'One.' }, { role: 'assistant', text: 'Two.' }])
    expect(allExchanges(ThreadState.fromHistory(untimed, false).items)).toMatchObject([{ start: 0, end: 3 }])
  })
})
