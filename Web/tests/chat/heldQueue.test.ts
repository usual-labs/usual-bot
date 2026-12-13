/**
 * Port of QueueTests.swift's held-on-Stop cases (Hermes 1.0): a gateway that says `queue_held`
 * keeps its queue on Stop until you resume or send another, and a Stop that didn't reach it says so.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { queuedRowState } from '@/features/composer/QueuedMessages'
import { makeDemoGateway } from '@/demo'
import { type Frame, type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

function row(id: string, text: string, status: string) {
  return { admission_id: `adm-${id}`, input_id: id, text, status, controls: ['steer', 'replace'], steering: false }
}

function info(pending: unknown[], running: boolean, seq: number, held?: boolean): Frame {
  const payload: Record<string, unknown> = { pending, running }
  if (held !== undefined) payload.queue_held = held
  return { jsonrpc: '2.0', method: 'event', params: { type: 'session.info', session_id: 'local-chat', replay_epoch: 's1', seq, payload } }
}

function event(type: string, payload: unknown, seq: number): Frame {
  return { jsonrpc: '2.0', method: 'event', params: { type, session_id: 'local-chat', replay_epoch: 's1', seq, execution_generation: 4, payload } }
}

/** Running, with `rows` queued behind; `held` as a Hermes 1.0 snapshot says it. */
function runningSnapshot(rows: unknown[], held?: boolean) {
  return {
    session_id: 'local-chat',
    running: true,
    execution_generation: 4,
    display_messages: [{ role: 'user', text: 'Start' }],
    pending: [{ ...row('first', 'Start', 'started'), controls: [] }, ...rows],
    ...(held === undefined ? {} : { queue_held: held })
  }
}

async function open(resume: unknown) {
  const opened = await openChat(resume)
  gateways.push(opened.gateway)
  return opened
}

describe('a queue held on Stop (Hermes 1.0)', () => {
  it('asks the gateway to hold the queue when it can, and keeps it there', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Then the logs', 'queued')], false))
    expect(thread.ownerHoldsQueue).toBe(true)
    thread.stop()
    const params = await gateway.answer(1, 'session.interrupt', {})
    expect(params.hold_queue).toBe(true)
    // Nothing taken back: the gateway keeps it, and says so.
    expect(gateway.sent.some((frame) => frame.method === 'prompt.cancel')).toBe(false)
    gateway.deliver(event('message.complete', { status: 'interrupted', text: 'Half' }, 10))
    gateway.deliver(info([row('q1', 'Then the logs', 'queued')], false, 11, true))
    await until(() => thread.queueHeldByStop, 'the queue to show held')
    const item = thread.queue[0]
    expect(thread.isHeldByStop(item)).toBe(true)
    expect(item.isHeld).toBe(false)
    expect(queuedRowState(thread, item)).toMatchObject({ canSendNow: false, sendNowHint: 'Unavailable while held: Resume sends them in order' })

    thread.resumeQueue()
    expect(thread.queueHeldByStop).toBe(false)
    await gateway.answer(2, 'prompt.resume_queue', {})
  })

  it('sends your next message behind the held ones', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Then the logs', 'queued')], false))
    gateway.deliver(event('message.complete', { status: 'interrupted', text: 'Half' }, 10))
    gateway.deliver(info([row('q1', 'Then the logs', 'queued')], false, 11, true))
    await until(() => thread.queueHeldByStop && !thread.state.isRunning, 'the queue to show held')

    thread.send('And then the metrics')
    const submitted = await gateway.answer(1, 'prompt.submit', { admission_id: 'adm-2', status: 'queued' })
    expect(submitted.text).toBe('And then the metrics')
    expect(submitted.submission_id).toBeDefined()
    expect(thread.queue.map((item) => item.text)).toEqual(['Then the logs', 'And then the metrics'])
    // Not shown as sent: it goes after the held ones.
    expect(thread.state.items.some((item) => item.content.kind === 'user' && item.content.text === 'And then the metrics')).toBe(false)
  })

  it('says when the gateway wouldn’t let the held messages go', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Then the logs', 'queued')], true))
    gateway.deliver(event('message.complete', { status: 'interrupted', text: 'Half' }, 10))
    await until(() => !thread.state.isRunning, 'the reply to end')
    thread.resumeQueue()
    await gateway.answer(1, 'prompt.resume_queue', undefined, { code: -32000, message: 'storage_unavailable' })
    await until(() => thread.queueHeldByStop, 'the hold to come back')
    const notices = thread.state.items.flatMap((item) => (item.content.kind === 'notice' ? [item.content.text] : []))
    expect(notices.some((text) => text.startsWith('Couldn’t send the held messages'))).toBe(true)
  })

  it('takes the queue back on an older gateway, which doesn’t say it can hold it', async () => {
    const { thread, gateway } = await open(runningSnapshot([row('q1', 'Then the logs', 'queued')]))
    expect(thread.ownerHoldsQueue).toBe(false)
    thread.stop()
    const cancelled = await gateway.answer(1, 'prompt.cancel', { status: 'terminal', outcome: 'cancelled' })
    expect(cancelled.admission_id).toBe('adm-q1')
    const params = await gateway.answer(2, 'session.interrupt', {})
    expect(params.hold_queue).toBeUndefined()
    await until(() => thread.holdsQueue, 'the queue held here')
  })
})

describe('a Stop that didn’t reach Hermes', () => {
  it('says so while the reply runs on, with Retry, and goes once the reply ends', async () => {
    const { thread, gateway } = await open(runningSnapshot([]))
    thread.stop()
    await gateway.answer(1, 'session.interrupt', undefined, { code: -32000, message: 'timed out' })
    await until(() => thread.stopFailure !== null, 'the failure')
    thread.stop()
    expect(thread.stopFailure).toBeNull()
    await gateway.answer(2, 'session.interrupt', undefined, { code: -32000, message: 'timed out' })
    await until(() => thread.stopFailure !== null, 'the failure again')
    gateway.deliver(event('message.complete', { status: 'complete', text: 'Done' }, 10))
    await until(() => thread.stopFailure === null, 'the bar to go')
  })
})

describe('the demo’s Scout', () => {
  it('holds two messages after Stop, and your next one goes after them', () => {
    const model = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
    model.start()
    const scout = model.thread('scout')
    expect(scout.queueHeldByStop).toBe(true)
    expect(scout.queue.map((item) => item.text)).toEqual(['Only studios with fewer than 50 people.', 'Then draft a short intro email for the top three.'])
    scout.send('And skip agencies.')
    expect(scout.queueHeldByStop).toBe(false)
    // The first held one starts; the rest wait, yours last.
    expect(scout.state.isRunning).toBe(true)
    expect(scout.queue.map((item) => item.text)).toEqual(['Then draft a short intro email for the top three.', 'And skip agencies.'])
    scout.dispose()
  })
})
