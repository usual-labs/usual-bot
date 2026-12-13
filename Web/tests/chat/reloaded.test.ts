/**
 * Port of ReloadedChatTests.swift: a chat loaded again from the gateway, after a reload or a
 * reconnect, keeps what this page saw live that Hermes doesn't store: a command's time and
 * failure, where a turn was stopped, and how full the context was.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { afterEach, describe, expect, it } from 'vitest'
import { unwrappingObjectString } from '@/gateway/json'
import { ChatThread } from '@/model/chat/ChatThread'
import { keepLiveDetails } from '@/model/chat/threadKept'
import { ThreadState } from '@/model/chat/threadState'
import { type Content, parseHistory, type ToolStep } from '@/model/chat/transcriptItem'
import type { ScriptedGateway } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 'local-chat', payload }) as GatewayEvent
const contents = (state: ThreadState): Content[] => state.items.map((item) => item.content)
const steps = (state: ThreadState): ToolStep[] => state.items.flatMap((item) => (item.content.kind === 'activity' ? item.content.steps : []))
const stopped: Content = { kind: 'notice', text: 'Stopped' }
const count = (state: ThreadState, content: Content) => contents(state).filter((each) => JSON.stringify(each) === JSON.stringify(content)).length

const command = 'for i in 1 2 3 4 5 6; do echo $i; sleep 4; done'

/** The turn as the page showed it: a reply, then a command stopped after 23 s, then Stopped. */
function stoppedLive(): ThreadState {
  const state = ThreadState.fromHistory(parseHistory([{ role: 'user', text: 'Run it', timestamp: 100 }]), false)
  state.apply(event('message.start'))
  state.apply(event('message.delta', { text: 'Running that now.' }))
  state.apply(event('tool.start', { tool_id: 'call-1', name: 'terminal', context: 'for i in 1 2 3', args: { command } }))
  // An interrupted `terminal` call's result arrives as a string holding the object.
  state.apply(event('tool.complete', { tool_id: 'call-1', name: 'terminal', duration_s: 23, result: JSON.stringify({ output: '1\n2', exit_code: 130, error: 'Interrupted' }) }))
  state.apply(event('message.complete', { status: 'interrupted' }))
  return state
}

/**
 * What `session.resume` sends back for that turn and the one after: the tool row has no result or
 * time, and the stop closed on a hidden row, which isn't sent.
 */
const stoppedHistory = [
  { role: 'user', text: 'Run it', timestamp: 100 },
  { role: 'assistant', text: 'Running that now.', timestamp: 101 },
  { role: 'tool', name: 'terminal', context: 'for i in 1 2 3', tool_call_id: 'call-1', timestamp: 124, args: { command } },
  { role: 'user', text: 'After that, tell me the date.', timestamp: 130 },
  { role: 'assistant', text: "Today's date is December 6, 2026.", timestamp: 135 }
]

describe('a reloaded transcript', () => {
  it('reads a result sent as a string holding an object, and leaves other strings alone', () => {
    expect(unwrappingObjectString('{"exit_code": 130}')).toEqual({ exit_code: 130 })
    expect(unwrappingObjectString('{not json')).toBe('{not json')
    expect(unwrappingObjectString('plain words')).toBe('plain words')
    expect(unwrappingObjectString('[1]')).toBe('[1]')
    expect(unwrappingObjectString(null)).toBeNull()
  })

  it('shows a stopped command as failed live, with its exit code', () => {
    const step = steps(stoppedLive())[0]
    expect(step.state).toBe('failed')
    expect(step.exitCode).toBe(130)
    expect(step.output).toContain('Interrupted')
  })

  it('keeps a stopped command’s time, failure and Stopped line', () => {
    const reloaded = ThreadState.fromHistory(parseHistory(stoppedHistory), false)
    keepLiveDetails(reloaded, stoppedLive())

    const step = steps(reloaded)[0]
    expect(step.state).toBe('failed')
    expect(step.duration).toBe(23)
    expect(step.exitCode).toBe(130)
    expect(step.output).toContain('Interrupted')
    const shown = contents(reloaded)
    const activity = shown.findIndex((content) => content.kind === 'activity')
    expect(shown[activity + 1]).toEqual(stopped)
    expect(shown[activity + 2]).toEqual({ kind: 'user', text: 'After that, tell me the date.' })
    expect(count(reloaded, stopped)).toBe(1)
    // A notice put in the middle takes an ID no other item has.
    expect(new Set(reloaded.items.map((item) => item.id)).size).toBe(reloaded.items.length)
  })

  it('keeps what history says of a call that isn’t the one seen live', () => {
    // Another call, at the same place, isn't this one.
    const history = parseHistory([
      { role: 'user', text: 'Run it', timestamp: 100 },
      { role: 'tool', name: 'terminal', context: 'ls', tool_call_id: 'call-2', timestamp: 104 }
    ])
    const reloaded = ThreadState.fromHistory(history, false)
    const before = reloaded.items
    keepLiveDetails(reloaded, stoppedLive())
    const step = steps(reloaded)[0]
    expect(step.state).toBe('done')
    expect(step.duration).toBeUndefined()
    expect(count(reloaded, stopped)).toBe(0)
    expect(reloaded.items).toEqual(before)
  })

  it('shows a reply stopped midway as stopped from history too, and only once', () => {
    // Hermes marks the words it kept of a stopped reply, so any device can say so.
    const history = parseHistory([
      { role: 'user', text: 'Write a poem', timestamp: 100 },
      { role: 'assistant', text: 'Roses are', timestamp: 104, display_metadata: { interrupted: true } },
      { role: 'user', text: 'Never mind', timestamp: 110 }
    ])
    const reloaded = ThreadState.fromHistory(history, false)
    expect(contents(reloaded)).toEqual([{ kind: 'user', text: 'Write a poem' }, { kind: 'assistant', text: 'Roses are' }, stopped, { kind: 'user', text: 'Never mind' }])

    // The same stop seen live here isn't said twice.
    const live = ThreadState.fromHistory(history.slice(0, 1), false)
    live.apply(event('message.start'))
    live.apply(event('message.delta', { text: 'Roses are' }))
    live.apply(event('message.complete', { status: 'interrupted' }))
    keepLiveDetails(reloaded, live)
    expect(count(reloaded, stopped)).toBe(1)
  })

  it('takes nothing from steps this page numbered itself', () => {
    // `tool-3` in one load is another call in the next.
    const live = ThreadState.fromHistory([], false)
    live.apply(event('message.start'))
    live.apply(event('tool.start', { name: 'terminal', context: 'ls' }))
    live.apply(event('message.complete', { status: 'interrupted' }))
    const reloaded = ThreadState.fromHistory(parseHistory([{ role: 'tool', name: 'terminal', context: 'ls', timestamp: 104 }]), false)
    keepLiveDetails(reloaded, live)
    expect(steps(reloaded)[0].state).toBe('done')
    expect(count(reloaded, stopped)).toBe(0)
  })
})

describe('a chat loaded again', () => {
  async function open(history: unknown[], cached?: ConstructorParameters<typeof ChatThread>[2]) {
    const resume = { session_id: 'local-chat', running: false, execution_generation: 1, revision: 1, subscription_id: 'sub-1', replay_epoch: 'e1', last_sequence: 0, display_messages: history }
    const opened = await openChat(resume, () => {}, cached)
    gateways.push(opened.gateway)
    return opened
  }

  it('keeps what the offline copy showed after a reload', async () => {
    const { thread } = await open(stoppedHistory, { state: stoppedLive().trimmed(60), lastViewed: Date.now(), unreadCount: 0 })
    const step = steps(thread.state)[0]
    expect(step.state).toBe('failed')
    expect(step.duration).toBe(23)
    expect(count(thread.state, stopped)).toBe(1)
    expect(thread.state.items[thread.state.items.length - 1].content).toEqual({ kind: 'assistant', text: "Today's date is December 6, 2026." })
  })

  const usage = { input: 21, output: 1200, calls: 7, context_used: 13600, context_max: 1000000, context_percent: 1, context_estimated: false }

  it('keeps the context it knew when the gateway can’t say it yet', async () => {
    const { thread, gateway } = await open([])
    // The canonical channel reads `session.usage` from `session.info`.
    const first = thread.loadUsage()
    await gateway.answer(1, 'session.info', { usage })
    await first
    // Reconnected to a gateway that hasn't built the chat's agent again yet: it knows nothing.
    const second = thread.loadUsage()
    await gateway.answer(2, 'session.info', {})
    await second
    expect(thread.usage?.context?.used).toBe(13600)
    expect(thread.usage?.calls).toBe(7)
  })

  it('brings the context back with the offline copy', async () => {
    const { thread, gateway } = await open([])
    const first = thread.loadUsage()
    await gateway.answer(1, 'session.info', { usage })
    await first
    const reloaded = new ChatThread(thread.context, 'scout', structuredClone(thread.cacheEntry()))
    expect(reloaded.usage?.context?.max).toBe(1000000)
  })
})
