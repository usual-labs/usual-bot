/**
 * Port of VoiceCallLineTests.swift: a call that came up leaves one line in its chat ("Voice call ·
 * 1:12"), the app's own, kept across a reload of the gateway's history and in the offline cache.
 */
import { describe, expect, it } from 'vitest'
import { returnPointFor } from '@/model/chat/readState'
import { keepLiveDetails } from '@/model/chat/threadKept'
import { stoppedNotice, ThreadState } from '@/model/chat/threadState'
import type { Content, HistoryMessage } from '@/model/chat/transcriptItem'
import { quotable } from '@/model/search/chatFind'

const message = (role: string, text: string, timestamp: number): HistoryMessage => ({ role, text, timestamp, reactions: [] })
const history = [message('user', 'What’s on today?', 100), message('assistant', 'Two meetings.', 101)]
const answered = () => ThreadState.fromHistory(history, false)
const event = (type: string, payload: object = {}) => ({ type, session_id: 'live-1', payload }) as never
const calls = (state: ThreadState) => state.items.flatMap((item) => (item.content.kind === 'voiceCall' ? [item.content.seconds] : []))
const contents = (state: ThreadState) => state.items.map((item) => item.content)

describe('a call’s line', () => {
  it('goes in at once, before a reply that’s streaming, and leaves its words whole', () => {
    const state = answered()
    state.apply(event('message.start'))
    state.apply(event('message.delta', { text: 'Your first meeting' }))
    state.addVoiceCall(72)
    expect(calls(state)).toEqual([72])
    expect(state.draft).toBe('Your first meeting')
    state.apply(event('message.delta', { text: ' is at ten.' }))
    state.apply(event('message.complete', { status: 'complete' }))
    expect(contents(state).slice(-2)).toEqual([
      { kind: 'voiceCall', seconds: 72 },
      { kind: 'assistant', text: 'Your first meeting is at ten.' }
    ])
  })

  it('goes after your words during your turn, and with them on a rewind', () => {
    const state = answered()
    state.addVoiceCall(72)
    state.sendLocally('And tomorrow?')
    state.addVoiceCall(5)
    expect(contents(state).slice(-2)).toEqual([
      { kind: 'user', text: 'And tomorrow?' },
      { kind: 'voiceCall', seconds: 5 }
    ])
    state.endTurnLocally()
    expect(calls(state)).toEqual([72, 5])
    state.rewind(state.items.find((item) => item.content.kind === 'user' && item.content.text === 'And tomorrow?')!.id)
    expect(calls(state)).toEqual([72])
  })

  it('stays after what it followed on a reload, once', () => {
    const live = answered()
    live.addVoiceCall(72)
    live.addVoiceCall(9)
    const loaded = ThreadState.fromHistory([...history, message('user', 'Thanks', 200)], false)
    keepLiveDetails(loaded, live)
    expect(contents(loaded).map((content) => content.kind)).toEqual(['user', 'assistant', 'voiceCall', 'voiceCall', 'user'])
    const again = answered()
    keepLiveDetails(again, loaded)
    expect(calls(again)).toEqual([72, 9])
  })

  const lacking: Content[] = [
    { kind: 'notice', text: stoppedNotice },
    { kind: 'notice', text: 'The reply may be incomplete.' },
    { kind: 'result', title: 'Backup finished', detail: '12 files' }
  ]
  it.each(lacking)('stays after a row history lacks: %o', (row) => {
    const live = answered()
    live.insert(row, live.items[live.items.length - 1].id)
    live.addVoiceCall(72)
    const loaded = answered()
    keepLiveDetails(loaded, live)
    expect(contents(loaded)[0]).toEqual({ kind: 'user', text: 'What’s on today?' })
    expect(contents(loaded).at(-1)).toEqual({ kind: 'voiceCall', seconds: 72 })
  })

  it('is kept by the offline cache, and is no message', () => {
    const state = answered()
    state.addVoiceCall(72)
    const line = state.items.at(-1)!
    expect(calls(ThreadState.fromCache(structuredClone(state.trimmed(150))))).toEqual([72])
    expect(quotable(line)).toBeNull()
    expect(returnPointFor({ id: line.id, kind: line.content.kind, text: undefined, date: line.date })).toBeNull()
  })
})
