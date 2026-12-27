/**
 * Port of QueueTests.swift's and GoalTests.swift's scripted cases: the gateway's queue and a goal,
 * with the gateway's answers written out here rather than recorded.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { CanonicalProtocol } from '@/gateway/canonical'
import { goalStopReason, makeGoal, parseGoal } from '@/model/chat/goal'
import { isSendingQueued } from '@/model/chat/queuedMessage'
import type { Content } from '@/model/chat/transcriptItem'
import { type Frame, type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const contents = (items: readonly { content: Content }[]) => items.map((item) => item.content)

function row(id: string, text: string, status: string, { controls = true, steering = false } = {}) {
  return { admission_id: `adm-${id}`, input_id: id, text, status, controls: controls ? ['steer', 'replace'] : [], steering }
}

function info(pending: unknown[], running: boolean, seq: number): Frame {
  return { jsonrpc: '2.0', method: 'event', params: { type: 'session.info', session_id: 'local-chat', replay_epoch: 's1', seq, payload: { pending, running } } }
}

const idle = { session_id: 'local-chat', running: false, display_messages: [], pending: [] }

/** No `replay_epoch`, so attaching doesn't read the reply so far. */
function runningSnapshot(rows: unknown[]) {
  return {
    session_id: 'local-chat',
    running: true,
    execution_generation: 4,
    display_messages: [{ role: 'user', text: 'Start' }],
    pending: [row('first', 'Start', 'started', { controls: false }), ...rows]
  }
}

async function open(resume: unknown, setUp?: (gateway: ScriptedGateway) => void) {
  const opened = await openChat(resume, setUp)
  gateways.push(opened.gateway)
  return opened
}

describe('the queue', () => {
  it('lists a turn the gateway lost, and lets it go', async () => {
    const lost = { ...row('in-1', 'Turn the lights on', 'unknown'), admission_id: 'adm-1', execution_generation: 4 }
    const { thread, gateway } = await open({ ...idle, pending: [lost, row('q1', 'Then the logs', 'queued')] })
    expect(thread.lostTurns).toEqual([{ id: 'adm-1', text: 'Turn the lights on', generation: 4 }])
    // It isn't one of yours waiting to go.
    expect(thread.queue.some((item) => item.text === 'Turn the lights on')).toBe(false)

    const discarded = thread.discardLostTurn(thread.lostTurns[0])
    const params = await gateway.answer(1, 'prompt.resolve_unknown', {})
    await discarded
    expect(params).toEqual({ session_id: 'local-chat', admission_id: 'adm-1', execution_generation: 4 })
    expect(thread.lostTurns).toEqual([])
    // The gateway's list can still have it for a moment.
    gateway.deliver(info([lost], false, 20))
    expect(thread.lostTurns).toEqual([])
  })

  it('puts a lost turn back when the gateway wouldn’t let it go, and says so', async () => {
    const { thread, gateway } = await open({ ...idle, pending: [{ admission_id: 'adm-1', text: 'Turn the lights on', status: 'unknown' }] })
    const discarded = thread.discardLostTurn(thread.lostTurns[0])
    await gateway.answer(1, 'prompt.resolve_unknown', undefined, { code: -32000, message: 'busy' })
    await discarded
    expect(thread.lostTurns.map((turn) => turn.id)).toEqual(['adm-1'])
    expect(contents(thread.state.items).at(-1)).toMatchObject({ kind: 'notice', text: expect.stringMatching(/^Couldn’t discard the lost reply: /) })
  })

  it('shows a message queued before you attached, and starts it once', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Then the logs', 'queued')]))
    expect(thread.queue.map((item) => item.text)).toEqual(['Then the logs'])
    expect(thread.canQueue).toBe(true)

    // The reply ends, and the gateway starts the queued message.
    const events: Array<[string, unknown, number]> = [
      ['message.complete', { status: 'complete', text: 'Done' }, 10],
      ['message.start', {}, 11]
    ]
    for (const [type, payload, seq] of events) {
      gateway.deliver({ jsonrpc: '2.0', method: 'event', params: { type, session_id: 'local-chat', replay_epoch: 's1', seq, execution_generation: 5, payload } })
    }
    gateway.deliver(info([row('q1', 'Then the logs', 'started', { controls: false })], true, 12))
    await until(() => thread.queue.length === 0, 'the queue to empty')
    expect(contents(thread.state.items)).toEqual([
      { kind: 'user', text: 'Start' },
      { kind: 'assistant', text: 'Done' },
      { kind: 'user', text: 'Then the logs' }
    ])
    expect(thread.state.isRunning).toBe(true)
  })

  it('lists only typed messages behind a reply from other apps', async () => {
    const { thread, gateway } = await open(idle)
    // Sent from another app into an idle chat: listed as queued for a moment, then it starts.
    gateway.deliver(info([row('other', 'Hello', 'queued')], false, 1))
    // A routine's result waiting behind a reply has no queue controls.
    gateway.deliver(info([row('cron', 'Report', 'queued', { controls: false })], true, 2))
    // One being steered into the reply is listed as started.
    gateway.deliver(info([row('steer', 'Faster', 'started', { steering: true })], true, 3))
    gateway.deliver(info([row('theirs', 'After this', 'queued')], true, 4))
    await until(() => thread.queue.length > 0, 'the queue')
    expect(thread.queue.map((item) => item.text)).toEqual(['After this'])
    expect(thread.state.items).toEqual([])
  })

  it('holds a message the gateway couldn’t take, and retries it under the same ID', async () => {
    const { thread, gateway } = await open(runningSnapshot([]))
    thread.enqueue('Then the logs')
    const first = await gateway.answer(1, 'prompt.submit', undefined, { code: -32000, message: 'timed out' })
    await until(() => thread.holdsQueue, 'the queue to hold')
    expect(thread.queue.map((item) => item.text)).toEqual(['Then the logs'])
    const last = thread.state.items[thread.state.items.length - 1].content
    expect(last.kind === 'notice' && last.text.startsWith('The gateway couldn’t queue it, so it’s queued here')).toBe(true)

    // The gateway had taken it after all: the same ID gets the first receipt, not a second message.
    thread.resumeQueue()
    const second = await gateway.answer(2, 'prompt.submit', { admission_id: 'adm-1', status: 'queued' })
    expect(second.submission_id).toBe(first.submission_id)
    await until(() => thread.queue[0] !== undefined && !isSendingQueued(thread.queue[0]) && !thread.holdsQueue, 'the queue to go out')
  })

  it('takes a message back, then steers the reply with it, for Send Now', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Skip the tests', 'queued')]))
    thread.sendNow(thread.queue[0])
    const cancelled = await gateway.answer(1, 'prompt.cancel', { status: 'terminal', outcome: 'cancelled' })
    expect(cancelled.admission_id).toBe('adm-q1')
    const steered = await gateway.answer(2, 'session.steer', { status: 'queued' })
    expect(steered.text).toBe('Skip the tests')
    expect(steered.execution_generation).toBe(4)
    expect(thread.queue).toEqual([])
    expect(thread.state.items[thread.state.items.length - 1].content).toEqual({ kind: 'user', text: 'Skip the tests' })
    // The gateway's list a moment later still has it; it doesn't come back.
    gateway.deliver(info([row('q1', 'Skip the tests', 'queued')], true, 20))
    gateway.deliver(info([], true, 21))
    await until(() => thread.lastSeq >= 21, 'the lists')
    expect(thread.queue).toEqual([])
  })

  it('puts a queued message back in the box for Edit', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Skip the tests', 'queued')]))
    thread.editQueued(thread.queue[0])
    await gateway.answer(1, 'prompt.cancel', { status: 'terminal', outcome: 'cancelled' })
    await until(() => thread.prefill === 'Skip the tests', 'the text back in the box')
    expect(thread.queue).toEqual([])
  })

  it('says a message taken back after it started had its reply stopped', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Skip the tests', 'queued')]))
    thread.editQueued(thread.queue[0])
    // The gateway stops a started message in the same call, and its receipt reads `started`.
    await gateway.answer(1, 'prompt.cancel', { status: 'started', outcome: null })
    await until(() => thread.queue.length === 0 && thread.state.items.length === 3, 'the notice')
    expect(contents(thread.state.items.slice(1))).toEqual([
      { kind: 'user', text: 'Skip the tests' },
      { kind: 'notice', text: 'That message had already started, so its reply was stopped.' }
    ])
    expect(thread.prefill).toBeNull()
  })

  it('leaves a message queued when taking it back is refused', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Skip the tests', 'queued')]))
    thread.removeQueued(thread.queue[0])
    await gateway.answer(1, 'prompt.cancel', undefined, { code: -32000, message: 'storage_unavailable' })
    await until(() => thread.queue.length === 1 && thread.state.items.length === 2, 'the refusal')
    expect(thread.queue.map((item) => item.text)).toEqual(['Skip the tests'])
  })

  it('runs a command instead of queueing it', async () => {
    const { thread, gateway } = await open(runningSnapshot([]))
    thread.enqueue('/btw how long is this taking?')
    await gateway.answer(1, 'prompt.btw', {})
    expect(thread.queue).toEqual([])
  })

  it('ends no turn for a queued message steered into the reply', () => {
    const canonical = new CanonicalProtocol()
    const frame = { type: 'message.complete', session_id: 'local-chat', admission_id: 'adm-q1', payload: { text: '', content: '', admission_id: 'adm-q1', outcome: 'steered' } }
    expect(canonical.inbound(frame)).toEqual([])
  })
})

function control(status = 'active', fields: { used?: number; reason?: string; check?: string; subgoals?: string[] } = {}) {
  return {
    goal: {
      title: 'Write the weekly report',
      status,
      turns_used: fields.used ?? 1,
      max_turns: 20,
      subgoals: fields.subgoals ?? [],
      gates: [],
      ...(fields.reason === undefined ? {} : { paused_reason: fields.reason }),
      ...(fields.check === undefined ? {} : { last_reason: fields.check })
    },
    loop: null,
    heartbeat: null,
    revision: 'r'
  }
}

describe('a goal', () => {
  it('shows a goal running elsewhere when the chat opens', async () => {
    const continuation = {
      admission_id: 'adm-next',
      input_id: '["goal-continuation","agent:main:local","1f"]',
      text: '[Continuing toward your standing goal]\nGoal: Write the weekly report\n\nContinue working.',
      status: 'started',
      controls: [],
      steering: false
    }
    const resume = { session_id: 'local-chat', running: true, execution_generation: 4, display_messages: [{ role: 'user', text: 'Write the weekly report' }], pending: [continuation] }
    const { thread } = await open(resume, (gateway) => (gateway.goalControl = control('active', { used: 2, check: 'Two sections left.', subgoals: ['Cite sources'] })))
    await until(() => thread.goal !== null, 'the goal')
    expect(thread.goal).toEqual(makeGoal('Write the weekly report', { turnsUsed: 2, criteria: ['Cite sources'], lastCheck: 'Two sections left.', pausedReason: undefined }))
    expect(thread.goalPhase).toBe('working')
    expect(thread.activity).toBe('working')
  })

  it('shows nothing on a gateway without goals', async () => {
    // This gateway refuses `session.control.read`, which stays out of `sent`.
    const { thread, gateway } = await open(idle)
    expect(thread.goal).toBeNull()
    expect(thread.goalPhase).toBeNull()
    expect(thread.canSend).toBe(true)
    expect(gateway.sent).toHaveLength(1)
  })

  it('says why Hermes stopped a goal', () => {
    const stopped = (reason?: string) => goalStopReason(parseGoal(control('paused', { reason }).goal)!)
    expect(stopped('user-paused')).toEqual({ kind: 'byYou' })
    expect(stopped()).toEqual({ kind: 'byYou' })
    expect(stopped('turn budget exhausted (20/20)')).toEqual({ kind: 'outOfTurns' })
    expect(stopped('judged unachievable: needs the VPN password')).toEqual({ kind: 'blocked', reason: 'needs the VPN password' })
    expect(stopped('judge API unreachable 5 turns in a row')).toEqual({ kind: 'other', reason: 'judge API unreachable 5 turns in a row' })
    expect(goalStopReason(parseGoal(control('active').goal)!)).toBeNull()
    // A state from a newer Hermes shows as nothing, not as something it isn't.
    expect(parseGoal(control('archived').goal)).toBeNull()
    expect(parseGoal(null)).toBeNull()
    const parked = parseGoal({ title: 'Ship it', status: 'active', turns_used: 3, max_turns: 20, wait_barrier: { type: 'pid', target: 4242, reason: 'the CI run' } })
    expect(parked?.isWaiting).toBe(true)
    expect(parked?.waitingOn).toBe('the CI run')
  })
})
