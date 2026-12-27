/**
 * Port of ThreadStateTests.swift's and CanonicalProtocolTests.swift's cases for a reply whose start
 * was lost: a reconnect can leave only the tail of a running reply, and its end puts the rest back.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describe, expect, it } from 'vitest'
import { ThreadState } from '@/model/chat/threadState'

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 's1', payload }) as GatewayEvent
function played(...events: GatewayEvent[]) {
  const state = new ThreadState()
  state.apply(event('message.start'))
  for (const each of events) state.apply(each)
  return state.items.map((item) => (item.content.kind === 'assistant' ? item.content.text : item.content.kind))
}
const delta = (text: string) => event('message.delta', { text })
const complete = (text: string) => event('message.complete', { text, status: 'complete' })

describe('a reply whose start was lost', () => {
  it('takes the finished text whole, once', () => {
    expect(played(delta('…tail'), delta(' more'), complete('The whole reply …tail more'))).toEqual(['The whole reply …tail more'])
  })

  it('does so when the stream ended in a line break Hermes leaves out', () => {
    expect(played(delta('…tail'), delta(' more\n'), complete('The whole reply …tail more'))).toEqual(['The whole reply …tail more'])
  })

  it('doesn’t repeat what the Bot said before a tool', () => {
    const tool = [event('tool.start', { tool_id: 't1', name: 'search', context: 'files' }), event('tool.complete', { tool_id: 't1', name: 'search' })]
    expect(played(delta('Checking…'), ...tool, delta('…tail'), delta(' more'), complete('The answer …tail more'))).toEqual(['Checking…', 'activity', 'The answer …tail more'])
  })
})
