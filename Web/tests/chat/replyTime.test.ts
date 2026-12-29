/** How long a reply took and its steps, and the words for them. */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describe, expect, it } from 'vitest'
import { adoptTurnStart, beginReplay, carriedReplyTimes, endReplay, isWorthALine, replyTimeLine, shownSeconds, spokenReplyTimeLine, spokenSeconds, stepTime } from '@/model/chat/replyTime'
import { stepGroups } from '@/features/thread/activitySummary'
import { ThreadState } from '@/model/chat/threadState'
import { startTimes } from '@/model/rooms/roomStatus'

const start = 1_800_000_000_000
const at = (seconds: number) => start + seconds * 1000
const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 's', payload }) as unknown as GatewayEvent
const replyOf = (state: ThreadState, text: string) => state.items.findLast((item) => item.content.kind === 'assistant' && item.content.text === text)

/** A turn watched from start to end: 4 s thinking, a 12.5 s command, a quick thought, then 3 s before the reply's words, 46 s in all. */
function watchedTurn() {
  const state = new ThreadState()
  state.sendLocally('Run the tests')
  state.apply(event('message.start'), at(0))
  state.apply(event('thinking.delta', { text: '(◕‿◕) pondering' }), at(0.5))
  state.apply(event('tool.start', { tool_id: 'call-1', name: 'terminal', context: 'npm test' }), at(4.5))
  state.apply(event('tool.complete', { tool_id: 'call-1', duration_s: 12.5 }), at(17))
  state.apply(event('thinking.delta', { text: '(◔_◔) mulling' }), at(17.2))
  state.apply(event('tool.start', { tool_id: 'call-2', name: 'read_file', context: 'log.txt' }), at(17.6))
  state.apply(event('tool.complete', { tool_id: 'call-2', result: { error: 'No such file' } }), at(18))
  state.apply(event('reasoning.delta', { text: 'The tests pass.' }), at(40))
  state.apply(event('message.delta', { text: 'All ' }), at(43))
  state.apply(event('message.delta', { text: 'green.' }), at(45))
  state.apply(event('message.complete', { status: 'complete' }), at(46))
  return state
}

describe('reply times', () => {
  it('keeps a watched reply’s steps and time under the reply', () => {
    const state = watchedTurn()
    const time = state.replyTimes[replyOf(state, 'All green.')!.id]
    expect(time.seconds).toBe(46)
    // The quick thought between the calls isn't a step of its own.
    expect(time.steps.map((step) => step.tool ?? 'thinking')).toEqual(['thinking', { name: 'terminal', context: 'npm test' }, { name: 'read_file', context: 'log.txt' }, 'thinking'])
    expect(time.steps.map((step) => step.seconds)).toEqual([4, 12.5, null, 3])
    // The gateway sent no time for the failed call, so it has none.
    expect(time.steps.map((step) => step.failed)).toEqual([false, false, true, false])
    expect(state.replyClock).toBeNull()
    expect(replyTimeLine(time, false)).toBe('Worked for 46s')
    expect(replyTimeLine(time, true)).toBe('After a background task · 46s')
    expect(spokenReplyTimeLine(time, false)).toBe('Worked for 46 seconds')
  })

  it('counts the working line from the turn starting', () => {
    const state = new ThreadState()
    state.sendLocally('Hi')
    expect(state.replyClock).toBeNull()
    state.apply(event('message.start'), at(0))
    // A second start in the same turn doesn't restart the count.
    state.apply(event('message.start'), at(9))
    expect(state.replyClock?.began).toBe(at(0))
    state.endTurnLocally()
    expect(state.replyClock).toBeNull()
  })

  it('gives a quick reply no time', () => {
    const state = new ThreadState()
    state.sendLocally('Hi')
    state.apply(event('message.start'), at(0))
    state.apply(event('message.delta', { text: 'Hello' }), at(2))
    state.apply(event('message.complete', { status: 'complete' }), at(3))
    expect(state.replyTimes).toEqual({})
  })

  it('says so only for a reply that did some work and took a while', () => {
    const work = { id: 'a', tool: { name: 'terminal', context: '' }, seconds: 1, failed: false }
    const thought = { id: 'b', seconds: 40, failed: false }
    expect(isWorthALine({ steps: [work], seconds: 30 })).toBe(true)
    expect(isWorthALine({ steps: [work], seconds: 29 })).toBe(false)
    expect(isWorthALine({ steps: [thought], seconds: 45 })).toBe(false)
  })

  it('groups the steps by kind, naming a lone file', () => {
    const step = (name: string, context = '', failed = false) => ({ id: name + context, tool: { name, context }, seconds: 1, failed })
    const groups = stepGroups([step('terminal', 'ls'), step('read_file', '~/notes/MEMORY.md'), { id: 't', seconds: 4, failed: false }, step('terminal', 'make', true), step('patch', 'a.ts'), step('write_file', 'b.ts'), step('delegate_task'), step('image_generate')])
    expect(groups.map(({ words, failed, steps }) => [words, failed, steps.length])).toEqual([
      ['Ran 2 commands', 1, 2],
      ['Read MEMORY.md', 0, 1],
      ['Edited 2 files', 0, 2],
      ['Used helpers', 0, 1],
      ['Used another tool', 0, 1]
    ])
    // One file read twice is one file.
    expect(stepGroups([step('read_file', 'a/x.md'), step('read_file', 'a/x.md')]).map(({ words }) => words)).toEqual(['Read x.md'])
  })

  it('gives a turn joined halfway, or across a drop, no time', () => {
    const joined = ThreadState.fromHistory([{ role: 'user', text: 'Go', reactions: [] }], true)
    expect(joined.replyClock).toBeNull()
    joined.apply(event('message.delta', { text: 'Done.' }), at(30))
    joined.apply(event('message.complete', { status: 'complete' }), at(31))
    expect(joined.replyTimes).toEqual({})

    // Events missed in a drop, replayed at once: the count goes on, the steps aren't kept.
    const dropped = new ThreadState()
    dropped.sendLocally('Go')
    dropped.apply(event('message.start'), at(0))
    beginReplay(dropped, true)
    endReplay(dropped)
    expect(dropped.replyClock?.began).toBe(at(0))
    dropped.apply(event('message.delta', { text: 'Done.' }), at(30))
    dropped.apply(event('message.complete', { status: 'complete' }), at(31))
    expect(dropped.replyTimes).toEqual({})
  })

  it('ends thinking when Hermes clears its spinner', () => {
    const state = new ThreadState()
    state.sendLocally('Hi')
    state.apply(event('message.start'), at(0))
    state.apply(event('tool.start', { tool_id: 'call-1', name: 'terminal' }), at(0))
    state.apply(event('tool.complete', { tool_id: 'call-1', duration_s: 1 }), at(1))
    state.apply(event('thinking.delta', { text: '(◕‿◕) pondering' }), at(1))
    state.apply(event('message.delta', { text: 'Hello.' }), at(4))
    // The model call returned: an empty one, then nothing until the turn ends.
    state.apply(event('thinking.delta', { text: '' }), at(4.5))
    state.apply(event('message.complete', { status: 'complete' }), at(40))
    const time = Object.values(state.replyTimes)[0]
    expect(time.steps.map((step) => [step.tool?.name, step.seconds])).toEqual([['terminal', 1], [undefined, 3]])
  })

  it('gives a turn started in a catch-up no line', () => {
    const state = new ThreadState()
    beginReplay(state, true)
    state.apply(event('message.start'), at(90))
    endReplay(state)
    expect(state.replyClock?.began).toBe(at(90))
    state.apply(event('message.delta', { text: 'Done.' }), at(100))
    state.apply(event('message.complete', { status: 'complete' }), at(120))
    expect(state.replyTimes).toEqual({})
  })

  it('counts a turn running when the chat opened from the gateway’s start', () => {
    const state = ThreadState.fromHistory([{ role: 'user', text: 'Go', reactions: [] }], true)
    const now = at(100)
    adoptTurnStart(state, { turn_started_at: at(40) / 1000 }, now)
    expect(state.replyClock?.began).toBe(at(40))
    // Nonsense, and a turn this page watched start, keep what they have.
    adoptTurnStart(state, { turn_started_at: at(40) }, now)
    expect(state.replyClock?.began).toBe(at(40))
    const watched = new ThreadState()
    watched.sendLocally('Go')
    watched.apply(event('message.start'), at(50))
    adoptTurnStart(watched, { turn_started_at: at(48) / 1000 }, now)
    expect(watched.replyClock?.began).toBe(at(50))
    // It never gets a finished line: its steps weren't seen.
    state.apply(event('message.delta', { text: 'Done.' }), at(110))
    state.apply(event('message.complete', { status: 'complete' }), at(111))
    expect(state.replyTimes).toEqual({})
  })

  it('has nothing to put a turn’s time under when it didn’t reply', () => {
    const state = new ThreadState()
    state.sendLocally('Go')
    state.apply(event('message.start'), at(0))
    state.apply(event('tool.start', { tool_id: 'call-1', name: 'terminal' }), at(1))
    state.apply(event('message.complete', { status: 'interrupted' }), at(20))
    expect(state.replyTimes).toEqual({})
  })

  it('keeps times in the offline copy, and loads copies from before them', () => {
    const state = watchedTurn()
    const restored = ThreadState.fromCache(JSON.parse(JSON.stringify(state.trimmed(500))))
    expect(restored.replyTimes).toEqual(state.replyTimes)
    // A trim that cuts the reply drops its time.
    expect(state.trimmed(1).replyTimes).toEqual(state.items.at(-1)?.content.kind === 'assistant' ? state.replyTimes : {})
    expect(ThreadState.fromCache({ items: [], draft: '', isRunning: false, nextId: 0, turnStart: 0 }).replyTimes).toEqual({})
  })

  it('keeps the times a reloaded chat had', () => {
    const live = watchedTurn()
    const reloaded = ThreadState.fromHistory(
      [
        { role: 'user', text: 'Run the tests', timestamp: start / 1000, reactions: [] },
        { role: 'tool', name: 'terminal', context: 'npm test', toolCallId: 'call-1', reactions: [] },
        { role: 'assistant', text: 'All green.', timestamp: at(46) / 1000, reactions: [] }
      ],
      false
    )
    const times = carriedReplyTimes(live, reloaded.items, reloaded.replyTimes)
    expect(times[replyOf(reloaded, 'All green.')!.id]?.seconds).toBe(46)
    expect(Object.keys(times)).toHaveLength(1)
  })

  it('drops the times of what an undo took away', () => {
    const state = watchedTurn()
    state.rewind(state.items.find((item) => item.content.kind === 'user')!.id)
    expect(state.replyTimes).toEqual({})
  })

  it('counts room members from when the gateway says they started', () => {
    const now = at(0)
    const rows = [
      { member_id: 'atlas', status: 'running', started_at: at(-12) / 1000 },
      { member_id: 'forge', status: 'queued', started_at: at(-3) / 1000 },
      { member_id: 'scribe', status: 'running' },
      // Not a time this could be: milliseconds.
      { member_id: 'ledger', status: 'running', started_at: at(-5) },
      { member_id: 'tutor', status: 'stopping', started_at: at(-40) / 1000 }
    ]
    expect(startTimes(rows, now)).toEqual({ atlas: at(-12), tutor: at(-40) })
  })

  it('says times as the chat shows and a screen reader reads them', () => {
    expect([0, 1, 46, 61, 80, 3600, 3900].map(shownSeconds)).toEqual(['0s', '1s', '46s', '1m 1s', '1m 20s', '1h', '1h 5m'])
    expect([1, 46, 80, 3660].map(spokenSeconds)).toEqual(['1 second', '46 seconds', '1 minute, 20 seconds', '1 hour, 1 minute'])
    expect(stepTime({ id: 'a', seconds: 0.4, failed: false })).toBeNull()
    expect(stepTime({ id: 'a', seconds: null, failed: false })).toBeNull()
    expect(stepTime({ id: 'a', seconds: 12.5, failed: false })).toBe('12s')
  })
})
