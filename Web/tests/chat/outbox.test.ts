/**
 * Port of OutboxTests.swift: messages written while the chat couldn't reach the gateway wait at the
 * end of the chat, go in order once it's back, and say "Not sent" when the gateway turns one down.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { GatewayRPCError } from '@/gateway/channel'
import { errorWords } from '@/gateway/errors'
import { isTemporary } from '@/model/chat/threadOutbox'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const idle = { session_id: 'local-chat', running: false, display_messages: [{ role: 'user', text: 'Hi' }], pending: [] }

/** A chat that was open and lost its session: what it shows stays, and a message can wait. */
async function reconnecting(saved: QueuedMessage[] = []) {
  const heardOutbox: QueuedMessage[][] = []
  const opened = await openChat(idle)
  gateways.push(opened.gateway)
  const { thread } = opened
  thread.context.outboxChanged = (outbox) => heardOutbox.push(outbox)
  thread.detach()
  thread.restoreOutbox(saved)
  return { ...opened, heardOutbox }
}

/** Opens the chat again: `session.resume` is request `index`. */
async function comeBack(opened: Awaited<ReturnType<typeof reconnecting>>, index: number) {
  opened.thread.open('local-chat')
  await opened.gateway.answer(index, 'session.resume', idle)
  await until(() => opened.thread.isAttached, 'the chat to attach again')
}

const texts = (items: readonly QueuedMessage[]) => items.map((item) => [item.text, item.outbox])

describe('the outbox', () => {
  it('keeps what you write while the chat reconnects, and sends it in order once it’s back', async () => {
    const opened = await reconnecting()
    const { thread, gateway, heardOutbox } = opened
    expect(thread.canHold).toBe(true)
    thread.send('First')
    thread.send('Second')
    expect(texts(thread.outbox)).toEqual([
      ['First', 'waiting'],
      ['Second', 'waiting']
    ])
    expect(thread.outboxStatus(thread.outbox[0])).toEqual({ kind: 'waitingForGateway' })
    // Kept beside the drafts as it changes.
    expect(heardOutbox[heardOutbox.length - 1].map((item) => item.text)).toEqual(['First', 'Second'])

    await comeBack(opened, 1)
    const first = await gateway.answer(2, 'prompt.submit', { status: 'started' })
    expect(first.text).toBe('First')
    expect(first.submission_id).toBe(heardOutbox[heardOutbox.length - 1][0].id)
    const second = await gateway.answer(3, 'prompt.submit', { status: 'queued', admission_id: 'adm-2' })
    expect(second.text).toBe('Second')
    await until(() => thread.outbox.length === 0, 'the outbox to empty')
    // The second waits in the gateway's queue behind the first's reply.
    expect(thread.queuedOnGateway.map((item) => item.text)).toEqual(['Second'])
    expect(thread.state.items.some((item) => item.content.kind === 'user' && item.content.text === 'First')).toBe(true)
    expect(heardOutbox[heardOutbox.length - 1]).toEqual([])
  })

  it('keeps an answer given away from the app before it goes, and says which message it is', async () => {
    const { thread, gateway } = await openChat(idle)
    gateways.push(gateway)
    const kept: string[][] = []
    thread.context.outboxChanged = (outbox) => kept.push(outbox.map((item) => item.id))
    // The chat is here, so it goes at once, under the ID a second try would have too.
    const id = thread.sendWhenAble('On my way')
    expect(kept[0]).toEqual([id])
    expect(await gateway.answer(1, 'prompt.submit', { status: 'started' })).toMatchObject({ text: 'On my way', submission_id: id })
    await until(() => thread.outbox.length === 0, 'the answer to go')
    expect(kept[kept.length - 1]).toEqual([])
  })

  it('says “Not sent” when the gateway turns one down, and the ones behind it wait for it', async () => {
    const opened = await reconnecting()
    const { thread, gateway } = opened
    thread.send('First')
    thread.send('Second')
    await comeBack(opened, 1)
    await gateway.answer(2, 'prompt.submit', undefined, { code: -32000, message: 'Too many messages are waiting.' })
    await until(() => thread.outbox[0]?.outbox === 'failed', 'the refusal')
    expect(thread.outboxStatus(thread.outbox[0])).toEqual({ kind: 'notSent', reason: 'Too many messages are waiting.' })
    expect(thread.outboxStatus(thread.outbox[1])).toEqual({ kind: 'waitingBehind' })
    // A new message goes behind them, not ahead.
    thread.send('Third')
    expect(texts(thread.outbox).map(([text]) => text)).toEqual(['First', 'Second', 'Third'])

    const id = thread.outbox[0].id
    thread.retryUnsent(thread.outbox[0])
    const again = await gateway.answer(3, 'prompt.submit', { status: 'started' })
    expect(again.submission_id).toBe(id)
    await gateway.answer(4, 'prompt.submit', { status: 'queued', admission_id: 'adm-2' })
    await gateway.answer(5, 'prompt.submit', { status: 'queued', admission_id: 'adm-3' })
    await until(() => thread.outbox.length === 0, 'the outbox to empty')
  })

  it('puts a command back in the box, as it needs the gateway', async () => {
    const { thread } = await reconnecting()
    thread.send('/compress')
    expect(thread.outbox).toEqual([])
    expect(thread.prefill).toBe('/compress')
  })

  it('lets you edit or delete one that waits', async () => {
    const { thread } = await reconnecting()
    thread.send('First')
    thread.send('Second')
    thread.editUnsent(thread.outbox[0])
    expect(thread.prefill).toBe('First')
    thread.deleteUnsent(thread.outbox[0])
    expect(thread.outbox).toEqual([])
  })

  it('holds what waits after you stop a reply, until you send something or choose Send', async () => {
    const opened = await openChat({ ...idle, running: true })
    gateways.push(opened.gateway)
    const { thread, gateway } = opened
    thread.queue = [{ id: 'w1', text: 'Waiting', isHeld: false, outbox: 'waiting' }]
    gateway.deliver({ jsonrpc: '2.0', method: 'event', params: { type: 'message.complete', session_id: 'local-chat', seq: 5, payload: { status: 'interrupted', text: 'Half' } } })
    await until(() => !thread.state.isRunning, 'the reply to stop')
    expect(thread.outboxPaused).toBe(true)
    expect(thread.outboxStatus(thread.outbox[0])).toEqual({ kind: 'heldByStop' })
    expect(thread.canRetryUnsent(thread.outbox[0])).toBe(true)
    thread.retryUnsent(thread.outbox[0])
    const sent = await gateway.answer(1, 'prompt.submit', { status: 'started' })
    expect(sent.submission_id).toBe('w1')
  })

  it('takes back what this browser kept, one that was on its way waiting again', async () => {
    const { thread } = await reconnecting([
      { id: 'kept-1', text: 'Kept', isHeld: false, outbox: 'sending' },
      { id: 'kept-2', text: 'Refused', isHeld: false, outbox: 'failed', failure: 'No.' }
    ])
    expect(texts(thread.outbox)).toEqual([
      ['Kept', 'waiting'],
      ['Refused', 'failed']
    ])
  })

  it('counts only a link that went, a timeout and a restarting Hermes as worth another try', () => {
    expect(isTemporary(new Error(errorWords.disconnected))).toBe(true)
    expect(isTemporary(new Error('request timed out after 30s: prompt.submit'))).toBe(true)
    expect(isTemporary(new GatewayRPCError(4009, 'Hermes is restarting. Try again in a moment.', 'runtime_draining'))).toBe(true)
    expect(isTemporary(new GatewayRPCError(4009, 'Too many messages are waiting.', 'queue_full'))).toBe(false)
  })
})
