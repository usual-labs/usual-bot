/** The card of an artifact a turn made: live, from history and after a reload (src/model/chat/madeArtifacts.ts). */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describe, expect, it } from 'vitest'
import { keepLiveDetails } from '@/model/chat/threadKept'
import { ThreadState } from '@/model/chat/threadState'
import { type Content, parseHistory, type ToolStep } from '@/model/chat/transcriptItem'

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 'local-chat', payload }) as GatewayEvent
const board = { kind: 'artifact', id: 'launch-board', name: 'Launch board', icon: 'board' } satisfies Content
const make = { id: 'launch-board', name: 'Launch board', icon: 'board', page: '<p>', sql: 'CREATE TABLE cards (id)' }

/** What the chat shows, without the tool steps it leaves out. */
const shown = (state: ThreadState) => state.items.map((item) => item.content).filter(({ kind }) => kind !== 'activity' && kind !== 'progress')
const steps = (state: ThreadState): ToolStep[] => state.items.flatMap((item) => (item.content.kind === 'activity' ? item.content.steps : []))
const live = (state: ThreadState) => state.madeArtifacts.map(({ id, name, isBusy }) => ({ id, name, isBusy }))

/** A turn as events, up to `until`. */
function asked(): ThreadState {
  const state = new ThreadState()
  state.sendLocally('Make me a board')
  state.apply(event('message.start'))
  return state
}
const started = (args: object = make, id = 'call-1') => event('tool.start', { tool_id: id, name: 'make_artifact', context: 'Launch board', args })
const ended = (result: object = { ok: true }, id = 'call-1') => event('tool.complete', { tool_id: id, name: 'make_artifact', result: JSON.stringify(result), ...('error' in result ? { is_error: true } : {}) })

describe('while the turn runs', () => {
  it('shows it being made, then made, under the words that follow', () => {
    const state = asked()
    state.apply(started())
    expect(live(state)).toEqual([{ id: 'launch-board', name: 'Launch board', isBusy: true }])
    state.apply(ended())
    expect(live(state)).toEqual([{ id: 'launch-board', name: 'Launch board', isBusy: false }])
    state.apply(event('message.delta', { text: 'Here’s your board.' }))
    expect(shown(state)).toEqual([{ kind: 'user', text: 'Make me a board' }])
    state.apply(event('message.complete', { status: 'complete', text: 'Here’s your board.' }))
    expect(shown(state)).toEqual([{ kind: 'user', text: 'Make me a board' }, { kind: 'assistant', text: 'Here’s your board.' }, board])
    expect(state.madeArtifacts).toEqual([])
  })

  it('has one card for one it goes on to change, by its first name', () => {
    const state = asked()
    state.apply(started())
    state.apply(ended())
    state.apply(started({ id: 'launch-board', edits: [{ old: 'a', new: 'b' }] }, 'call-2'))
    expect(live(state)).toEqual([{ id: 'launch-board', name: 'Launch board', isBusy: true }])
    state.apply(ended({ ok: true }, 'call-2'))
    state.apply(event('message.complete', { status: 'complete', text: 'Done.' }))
    expect(shown(state).filter(({ kind }) => kind === 'artifact')).toEqual([board])
  })

  it('stays busy through a call that failed, and leaves no card when none worked', () => {
    const state = asked()
    state.apply(started())
    state.apply(ended({ ok: false, error: 'near "TABEL": syntax error' }))
    expect(live(state)).toEqual([{ id: 'launch-board', name: 'Launch board', isBusy: true }])
    state.apply(event('message.complete', { status: 'complete', text: 'That didn’t work.' }))
    expect(shown(state).map(({ kind }) => kind)).toEqual(['user', 'assistant'])
  })

  it('is above the line that says the reply was stopped', () => {
    const state = asked()
    state.apply(started())
    state.apply(ended())
    state.apply(event('message.delta', { text: 'Here' }))
    state.apply(event('message.complete', { status: 'interrupted' }))
    expect(shown(state).map(({ kind }) => kind)).toEqual(['user', 'assistant', 'artifact', 'notice'])
  })

  it('leaves the card to the reply when its words show it', () => {
    const state = asked()
    state.apply(started())
    state.apply(ended())
    const words = 'It’s here:\n::artifact{id="launch-board"}'
    state.apply(event('message.delta', { text: words }))
    expect(live(state)).toEqual([])
    state.apply(event('message.complete', { status: 'complete', text: words }))
    expect(shown(state).map(({ kind }) => kind)).toEqual(['user', 'assistant'])
  })

  it('knows a page is being written only once the guide was read', () => {
    const state = asked()
    state.apply(event('tool.generating', { name: 'tool_call' }))
    expect(state.live.artifacts.writingSince).toBeNull()
    state.apply(event('tool.start', { tool_id: 'g', name: 'skill_view', args: { name: 'usual-bot:artifacts' } }))
    state.apply(event('tool.generating', { name: 'tool_call' }))
    expect(state.live.artifacts.writingSince).not.toBeNull()
    state.apply(started())
    expect(state.live.artifacts.writingSince).toBeNull()
    // With a card there, what it writes next is most likely that one again.
    state.apply(ended())
    state.apply(event('tool.generating', { name: 'tool_call' }))
    expect(state.live.artifacts.writingSince).toBeNull()
  })
})

const through = (args: object, id = 'call-1') => ({ role: 'tool', name: 'tool_call', context: 'Make Artifact', tool_call_id: id, timestamp: 101, args, labels: [{ kind: 'tool', name: 'make_artifact', preview: 'Launch board' }] })

describe('from history', () => {
  const history = [
    { role: 'user', text: 'Make me a board', timestamp: 100 },
    through({ calls: [{ name: 'make_artifact', arguments: make }] }),
    { role: 'assistant', text: 'Here’s your board.', timestamp: 110 },
    { role: 'user', text: 'Thanks', timestamp: 120 },
    { role: 'assistant', text: 'Any time.', timestamp: 121 }
  ]

  it('puts it under the reply of the turn that made it, as old as that', () => {
    const state = ThreadState.fromHistory(parseHistory(history), false)
    expect(shown(state).map((content) => ('text' in content ? content.text : content.kind))).toEqual(['Make me a board', 'Here’s your board.', 'artifact', 'Thanks', 'Any time.'])
    expect(state.items.find((item) => item.content.kind === 'artifact')?.date).toBe(110_000)
  })

  it('keeps the running turn’s with what’s live', () => {
    // The gateway leaves the prompt out once it's stored (`legacySnapshot`).
    const state = ThreadState.fromHistory(parseHistory(history.slice(0, 2)), true, { user: '', assistant: 'Here’s' })
    expect(shown(state).map(({ kind }) => kind)).toEqual(['user'])
    expect(live(state)).toEqual([{ id: 'launch-board', name: 'Launch board', isBusy: false }])
    state.apply(event('message.complete', { status: 'complete', text: 'Here’s your board.' }))
    expect(shown(state).map(({ kind }) => kind)).toEqual(['user', 'assistant', 'artifact'])
  })

  it('gives a card to the turn before, when the running one isn’t stored yet', () => {
    const state = ThreadState.fromHistory(parseHistory(history.slice(0, 3)), true, { user: 'Thanks', assistant: '' })
    expect(shown(state).map(({ kind }) => kind)).toEqual(['user', 'assistant', 'artifact', 'user'])
  })

  it('names a tool called through tool_call by itself, in either shape', () => {
    const state = ThreadState.fromHistory(
      parseHistory([through({ calls: [{ name: 'make_artifact', arguments: make }] }), through({ name: 'terminal', arguments: { command: 'ls' } }, 'call-2'), through({ calls: [{ name: 'a' }, { name: 'b' }] }, 'call-3')]),
      false
    )
    expect(steps(state).map(({ id, name, context, command }) => [id, name, context, command])).toEqual([
      ['call-1', 'make_artifact', 'Launch board', undefined],
      ['call-2', 'terminal', '', 'ls'],
      ['call-3', 'tool_call', 'Make Artifact', undefined]
    ])
  })

  it('keeps a Stopped line seen live under the card', () => {
    const before = asked()
    before.apply(started())
    before.apply(ended())
    before.apply(event('message.delta', { text: 'Here’s your board.' }))
    before.apply(event('message.complete', { status: 'interrupted' }))
    const loaded = ThreadState.fromHistory(parseHistory(history.slice(0, 3)), false)
    keepLiveDetails(loaded, before)
    expect(shown(loaded).map(({ kind }) => kind)).toEqual(['user', 'assistant', 'artifact', 'notice'])
  })
})
