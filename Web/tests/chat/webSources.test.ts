/**
 * Port of HermesKitTests/WebSourceTests.swift (src/model/chat/webSources.ts): the pages behind a
 * reply, from a live turn's tool events and from history.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describe, expect, it } from 'vitest'
import { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { excerptLimit, keptExcerpt, replySources, shownTitle, sourceSite } from '@/model/chat/webSources'

const event = (type: string, payload: Record<string, unknown>) => ({ type, session_id: 's1', payload }) as unknown as GatewayEvent
const lastReply = (state: ThreadState) => state.items.findLastIndex((item) => item.content.kind === 'assistant')
const history = (messages: Partial<HistoryMessage>[]): HistoryMessage[] => messages.map((message) => ({ role: 'user', reactions: [], ...message }))

describe('web sources', () => {
  it("make a live search and read the reply's sources", () => {
    const state = new ThreadState()
    state.sendLocally("What's new?")
    state.apply(event('message.start', {}))
    state.apply(event('tool.start', { tool_id: 's', name: 'web_search', args: { query: 'news' } }))
    state.apply(
      event('tool.complete', {
        tool_id: 's',
        name: 'web_search',
        result: {
          success: true,
          data: {
            web: [
              { title: 'One', url: 'https://one.example.com/a', description: 'First.' },
              { title: 'Two', url: 'https://www.two.example.com/b', description: 'Second.' },
              { title: 'Not a page', url: 'javascript:alert(1)' }
            ]
          }
        }
      })
    )
    state.apply(event('tool.start', { tool_id: 'e', name: 'web_extract', args: { urls: ['https://one.example.com/a'] } }))
    state.apply(
      event('tool.complete', {
        tool_id: 'e',
        name: 'web_extract',
        result: {
          results: [
            { url: 'https://one.example.com/a', title: 'One, read', content: 'The whole page.' },
            { url: 'https://gone.example.com', title: '', content: '', error: '404' }
          ]
        }
      })
    )
    state.apply(event('message.complete', { text: "Here's what I found." }))
    const sources = replySources(state.items, lastReply(state))
    expect(sources.map((source) => source.url)).toEqual(['https://one.example.com/a', 'https://www.two.example.com/b'])
    expect(sources[0].title).toBe('One, read')
    expect(sources[0].excerpt).toBe('The whole page.')
    expect(sourceSite(sources[1].url)).toBe('two.example.com')
  })

  it('keep only the addresses a reloaded chat read', () => {
    const state = ThreadState.fromHistory(
      history([
        { role: 'user', text: 'Read this' },
        { role: 'tool', name: 'web_search', context: 'q', toolCallId: 'a', args: { query: 'q' } },
        { role: 'tool', name: 'web_extract', toolCallId: 'b', args: { urls: ['https://docs.example.com/x'] } },
        { role: 'assistant', text: 'Done.' }
      ]),
      false
    )
    const sources = replySources(state.items, lastReply(state))
    expect(sources).toEqual([{ url: 'https://docs.example.com/x', title: '' }])
    expect(shownTitle(sources[0])).toBe('docs.example.com')
  })

  it('show under the last reply of a turn only', () => {
    const state = ThreadState.fromHistory(
      history([
        { role: 'user', text: 'Look it up' },
        { role: 'tool', name: 'web_extract', toolCallId: 'b', args: { urls: ['https://docs.example.com/x'] } },
        { role: 'assistant', text: 'Reading.' },
        { role: 'tool', name: 'read_file', context: 'notes.md' },
        { role: 'assistant', text: 'Done.' },
        { role: 'user', text: 'Thanks' },
        { role: 'assistant', text: 'Any time.' }
      ]),
      false
    )
    const replies = state.items.flatMap((item, index) => (item.content.kind === 'assistant' ? [index] : []))
    expect(replies.map((index) => replySources(state.items, index).length)).toEqual([0, 1, 0])
  })

  it("leave out a page that couldn't be read", () => {
    const state = new ThreadState()
    state.sendLocally('Read it')
    state.apply(event('message.start', {}))
    const args = { urls: ['https://gone.example.com'] }
    state.apply(event('tool.start', { tool_id: 'e', name: 'web_extract', args }))
    state.apply(event('tool.complete', { tool_id: 'e', name: 'web_extract', args, result: { results: [{ url: 'https://gone.example.com', error: '404' }] } }))
    state.apply(event('tool.start', { tool_id: 'n', name: 'browser_navigate', args: { url: 'https://x.example.com' } }))
    state.apply(event('tool.complete', { tool_id: 'n', name: 'browser_navigate', result: { error: 'timed out' } }))
    state.apply(event('message.complete', { text: "It's gone." }))
    expect(replySources(state.items, lastReply(state))).toEqual([])
  })

  it('keep a passage of a long page, cut at a word', () => {
    const kept = keptExcerpt('word '.repeat(1000))
    expect(kept?.endsWith('…')).toBe(true)
    expect(Array.from(kept ?? '').length).toBeLessThanOrEqual(excerptLimit + 1)
  })
})
