/**
 * The calls whose canonical form differs from what the chat asks for, through the real link and canonical
 * channel. The last Swift case, declining a request the app doesn't show, is the vendored client's: it
 * answers -32601 itself.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { GatewayRPCError } from '@/gateway/channel'
import { openBotChat } from '@/model/chat/botChat'
import { parseApproval } from '@/model/chat/prompts'
import { rewindRefusal } from '@/model/chat/threadEdit'
import { ScriptedGateway } from './gateway'

const snapshot = {
  session_id: 'local-1',
  running: false,
  execution_generation: 3,
  revision: 5,
  subscription_id: 'sub-1',
  replay_epoch: 'e1',
  last_sequence: 0,
  display_messages: []
}

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

async function connected() {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
  return gateway
}

/** A gateway with Scout's chat `local-1` attached: generation 3, revision 5. */
async function attach() {
  const gateway = await connected()
  const opened = openBotChat('scout', 'local-1', gateway.link)
  await gateway.answer(0, 'session.resume', snapshot)
  await opened
  const call = (method: string, params: Record<string, unknown>) => gateway.link.request<Record<string, unknown>>(method, params)
  return { gateway, call }
}

describe('canonical calls', () => {
  it('reads the reply so far and what it asked when a chat opens mid-reply', async () => {
    const gateway = await connected()
    const opening = openBotChat('scout', 'local-1', gateway.link)
    await gateway.answer(0, 'session.resume', {
      ...snapshot,
      running: true,
      last_sequence: 2000,
      pending: [{ admission_id: 'a1', status: 'started', input_id: 'in-1', text: 'Clean up' }]
    })
    // The gateway keeps a session's last 512 frames, so earlier ones only make it say "truncated".
    const tooMuch = await gateway.answer(1, 'session.events.since', { replay_epoch: 'e1', truncated: true, events: [] })
    expect(tooMuch.last_sequence).toBe(1489)
    const replay = await gateway.answer(2, 'session.events.since', {
      replay_epoch: 'e1',
      truncated: false,
      events: [
        { type: 'message.delta', admission_id: 'a1', payload: { text: 'On it. ' } },
        {
          type: 'approval.request',
          admission_id: 'a1',
          payload: { kind: 'approval', prompt_id: 'p1', execution_generation: 3, command: 'rm -rf build', choices: ['once', 'deny'] }
        }
      ]
    })
    expect(replay.replay_epoch).toBe('e1')
    expect(replay.last_sequence).toBe(1873)
    const opened = await opening
    expect(opened.inflight?.assistant).toBe('On it. ')
    expect(opened.openRequests.map((request) => parseApproval(request)?.command)).toEqual(['rm -rf build'])
  })

  // The copy isn't attached here, so it's named with its Bot's profile, and hiding takes no generation.
  it('copies a chat into a hidden one, and takes the copy back when it can’t be hidden', async () => {
    const { gateway, call } = await attach()
    const copied = call('session.branch', { profile: 'scout', session_id: 'local-1', title: 'Side chat 0123abcd: Names' })
    const branch = await gateway.answer(1, 'session.mutate', { branched_session_id: 'local-2' })
    expect(branch).toMatchObject({ profile: 'scout', session_id: 'local-1', operation: 'branch', payload: { title: 'Side chat 0123abcd: Names' }, expected_generation: 3, expected_revision: 5 })
    const hide = await gateway.answer(2, 'session.mutate', {})
    expect(hide).toMatchObject({ profile: 'scout', session_id: 'local-2', operation: 'sidebar', payload: { hidden: true }, expected_revision: 0 })
    expect(hide).not.toHaveProperty('expected_generation')
    expect(await copied).toEqual({ session_id: 'local-2' })

    const failing = call('session.branch', { profile: 'scout', session_id: 'local-1', title: 'Side chat 0123abce' })
    const refused = expect(failing).rejects.toThrow()
    await gateway.answer(3, 'session.mutate', { branched_session_id: 'local-3' })
    await gateway.answer(4, 'session.mutate', {}, { code: 4001, message: 'permission_denied', data: { reason: 'permission_denied' } })
    expect(await gateway.answer(5, 'session.mutate', {})).toMatchObject({ session_id: 'local-3', operation: 'delete' })
    await refused
  })

  it('sends staged images with the next message', async () => {
    const { gateway, call } = await attach()
    const staged = call('image.attach_bytes', { session_id: 'local-1', content_base64: 'AA==', filename: 'a.png' })
    await gateway.answer(1, 'image.attach_bytes', { attached: true, path: '/cache/images/a.png', mime: 'image/png' })
    await staged
    const second = call('image.attach_bytes', { session_id: 'local-1', content_base64: 'AA==', filename: 'b.png' })
    await gateway.answer(2, 'image.attach_bytes', { attached: true, path: '/cache/images/b.png', mime: 'image/png' })
    await second
    // Taking one back sends nothing: it just stays out of the message.
    await call('image.detach', { session_id: 'local-1', path: '/cache/images/b.png' })

    const sent = call('prompt.submit', { session_id: 'local-1', text: 'Look' })
    const submitted = await gateway.answer(3, 'prompt.submit', { status: 'queued' })
    await sent
    expect(submitted.attachments).toEqual([{ path: '/cache/images/a.png', mime: 'image/png' }])

    const next = call('prompt.submit', { session_id: 'local-1', text: 'Again' })
    expect((await gateway.answer(4, 'prompt.submit', {})).attachments).toBeUndefined()
    await next
  })

  // A queued message names its images: it takes only those, with the gateway's type for them, and
  // leaves an image staged for another message where it was.
  it('sends only the images a message names', async () => {
    const { gateway, call } = await attach()
    for (const [index, name] of ['a.png', 'b.png'].entries()) {
      const staged = call('image.attach_bytes', { session_id: 'local-1', content_base64: 'AA==', filename: name })
      await gateway.answer(index + 1, 'image.attach_bytes', { attached: true, path: `/cache/images/${name}`, mime: 'image/webp' })
      await staged
    }
    const queued = call('prompt.submit', { session_id: 'local-1', text: 'Queued', attachments: [{ path: '/cache/images/b.png', mime: 'image/png' }] })
    const submitted = await gateway.answer(3, 'prompt.submit', { status: 'queued' })
    await queued
    expect(submitted.attachments).toEqual([{ path: '/cache/images/b.png', mime: 'image/webp' }])

    // None named: none sent, and the staged one still waits.
    const plain = call('prompt.submit', { session_id: 'local-1', text: 'Text only', attachments: [] })
    expect((await gateway.answer(4, 'prompt.submit', {})).attachments).toBeUndefined()
    await plain
    const next = call('prompt.submit', { session_id: 'local-1', text: 'Next' })
    const nextParams = await gateway.answer(5, 'prompt.submit', {})
    await next
    expect(nextParams.attachments).toEqual([{ path: '/cache/images/a.png', mime: 'image/webp' }])
  })

  it('says a steer on an ended turn was rejected, so the chat sends it', async () => {
    const { gateway, call } = await attach()
    const steered = call('session.steer', { session_id: 'local-1', text: 'Also cats' })
    const params = await gateway.answer(1, 'session.steer', undefined, { code: 4001, message: 'stale_generation', data: { reason: 'stale_generation' } })
    expect(params.execution_generation).toBe(3)
    expect(await steered).toEqual({ status: 'rejected' })
  })

  // Only `delivered: false` says no Bot saw it. A plain "rejected" can follow delivery (a steer
  // whose acknowledgement timed out), so sending it again could ask twice.
  it("doesn't send again a steer the Bot may have taken", async () => {
    const { gateway, call } = await attach()
    const unsure = call('session.steer', { session_id: 'local-1', text: 'Also cats' })
    await gateway.answer(1, 'session.steer', { status: 'rejected', text: 'Also cats', execution_generation: 3 })
    expect((await unsure).status).toBe('unconfirmed')

    const unseen = call('session.steer', { session_id: 'local-1', text: 'Also dogs' })
    await gateway.answer(2, 'session.steer', { status: 'rejected', text: 'Also dogs', execution_generation: 3, delivered: false })
    expect((await unseen).status).toBe('rejected')
  })

  it('undoes by rewinding to your last message, on the newest fences', async () => {
    const { gateway, call } = await attach()
    const undone = call('session.undo', { session_id: 'local-1' })
    await gateway.answer(1, 'session.history', {
      messages: [
        { role: 'user', content: 'Plan my week', row_id: 8 },
        { role: 'assistant', row_id: 9 },
        // A routine's result after it isn't yours to take back.
        { role: 'user', text: '[Cronjob "Brief" output — scheduled job, not the user.]\n\nHi', display_kind: 'internal_notification', row_id: 10 },
        { role: 'assistant', row_id: 11 }
      ]
    })
    const first = await gateway.answer(2, 'session.mutate', undefined, {
      code: 4001,
      message: 'revision_conflict',
      data: { reason: 'revision_conflict', revision: 6, execution_generation: 4 }
    })
    expect(first.operation).toBe('rewind')
    expect(first.payload).toEqual({ target_message_id: 8 })
    expect(first.expected_revision).toBe(5)
    expect(first.expected_generation).toBe(3)
    // Tried again once on the fences the refusal carried, as a new request.
    const second = await gateway.answer(3, 'session.mutate', { revision: 7, execution_generation: 5, rewound_count: 2 })
    expect(second.expected_revision).toBe(6)
    expect(second.expected_generation).toBe(4)
    expect(second.request_id).not.toEqual(first.request_id)
    expect(await undone).toEqual({ removed: 2 })
  })

  // The Webapp's `prompt.submit` takes no truncation keys: the cut is a `rewind` on the row.
  it('rewinds, then sends, to replace an earlier message', async () => {
    const { gateway, call } = await attach()
    const sent = call('prompt.submit', {
      session_id: 'local-1',
      text: 'Plan my month',
      truncate_before_row_id: 8,
      confirm_truncate: true,
      confirm_deep_truncate: true
    })
    const rewind = await gateway.answer(1, 'session.mutate', { revision: 6, execution_generation: 4, rewound_count: 6 })
    expect(rewind.operation).toBe('rewind')
    expect(rewind.payload).toEqual({ target_message_id: 8 })
    expect(rewind.expected_revision).toBe(5)
    const submit = await gateway.answer(2, 'prompt.submit', { status: 'queued' })
    expect(submit.text).toBe('Plan my month')
    expect(submit).not.toHaveProperty('truncate_before_row_id')
    expect(submit).not.toHaveProperty('confirm_truncate')
    expect(submit).not.toHaveProperty('confirm_deep_truncate')
    await sent
  })

  it('sends nothing when the rewind is refused', async () => {
    const { gateway, call } = await attach()
    const sent = call('prompt.submit', { session_id: 'local-1', text: 'Plan my month', truncate_before_row_id: 8, confirm_truncate: true })
    await gateway.answer(1, 'session.mutate', undefined, {
      code: 4004,
      message: 'invalid_params',
      data: { reason: 'invalid_params', field: 'target_message_id', detail: 'compacted: target user message was summarized when the session was compressed' }
    })
    const error = await sent.then(
      () => null,
      (failure: unknown) => failure
    )
    expect(error).toBeInstanceOf(Error)
    expect(rewindRefusal(error).startsWith('it was summarised')).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(gateway.sent).toHaveLength(2)
  })

  // The gateway moves the generation when it takes a message, before the turn's first event, so
  // Stop pressed straight after sending carries the old one.
  it('stops the new turn when Stop comes right after sending', async () => {
    const { gateway, call } = await attach()
    const stopped = call('session.interrupt', { session_id: 'local-1' })
    const first = await gateway.answer(1, 'session.interrupt', undefined, {
      code: 4001,
      message: 'stale_generation',
      data: { reason: 'stale_generation', execution_generation: 4 }
    })
    expect(first.execution_generation).toBe(3)
    const second = await gateway.answer(2, 'session.interrupt', { running: true })
    expect(second.execution_generation).toBe(4)
    await stopped
  })

  it('detaches only this browser when a chat closes', async () => {
    const { gateway, call } = await attach()
    const closed = call('session.close', { session_id: 'local-1' })
    expect(await gateway.answer(1, 'session.detach', { detached: true })).toEqual({ session_id: 'local-1', subscription_id: 'sub-1', profile: 'scout' })
    await closed
  })

  it('reads usage from session.info', async () => {
    const { gateway, call } = await attach()
    const usage = call('session.usage', { session_id: 'local-1' })
    await gateway.answer(1, 'session.info', { usage: { input: 12, context_max: 100 } })
    expect(await usage).toEqual({ input: 12, context_max: 100 })
  })

  it('reports gateway refusals as GatewayRPCError with their code', async () => {
    const { gateway, call } = await attach()
    const failed = call('session.steer', { session_id: 'local-1', text: 'x' }).catch((error: unknown) => error)
    await gateway.answer(1, 'session.steer', undefined, { code: 4003, message: 'forbidden', data: { reason: 'forbidden' } })
    const error = await failed
    expect(error).toBeInstanceOf(GatewayRPCError)
  })
})
