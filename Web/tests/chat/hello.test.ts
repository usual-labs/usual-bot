/**
 * Port of HelloTests.swift and CatchUpTests.swift's short drop: coming back after the link dropped.
 * On Hermes 1.0 the connection's `client.hello` carries each open chat's place and brings back what
 * it missed, so the chat attaches without asking again. A gateway that refuses it, or one before 1.0
 * that never offers it, gets the calls it got before, on the same socket.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HelloWindows, helloLimit, helloRequest, type ReplayCursor } from '@/gateway/hello'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Content } from '@/model/chat/transcriptItem'
import { chatOn, type Frame, Recording, ScriptedGateway, until } from './gateway'

const gateways: ScriptedGateway[] = []
afterEach(() => {
  vi.useRealTimers()
  gateways.splice(0).forEach((gateway) => gateway.stop())
})

const recording = new Recording('canonical-chat-turn')
const contents = (thread: ChatThread): Content[] => thread.state.items.map((item) => item.content)

/** The recorded ready frame, as Hermes 1.0 sends it (`resumed_handshake`) or as 0.23.6 does. */
function ready(offersHello: boolean): Frame {
  const frame = structuredClone(recording.ready)
  if (offersHello) frame.params.payload.resumed_handshake = true
  return frame
}

/** The reply's numbered frames, as `session.events.since` lists them. */
const frames = (): Frame[] =>
  recording
    .events('prompt.submit')
    .map((frame) => frame.params)
    .filter((params) => params.seq !== undefined)

/** One chat's window in a hello answer, as `session.events.since` gives it. */
const window = (session: string, events: Frame[], epoch: unknown) => ({
  session_id: session,
  events,
  truncated: false,
  snapshot_required: false,
  replay_epoch: epoch,
  open_requests: null,
  error: null
})

/** The empty window Hermes answers for a chat it refused. */
const refused = (session: string, reason: string) => ({
  session_id: session,
  events: [],
  latest_seq: 0,
  last_sequence: 0,
  epoch: '',
  replay_epoch: '',
  truncated: false,
  snapshot_required: false,
  count: 0,
  open_requests: null,
  error: reason
})

/** The recorded attach as the gateway answers one without the transcript, at `last`. */
function resumedWithoutMessages(last: number) {
  const result = structuredClone(recording.result('session.resume')) as Frame
  return { ...result, messages: [], display_messages: [], messages_omitted: true, last_sequence: last }
}

/**
 * A chat attached on a first socket that sent the recorded message and took the reply's frames up to
 * `cut`, then lost the link. Returns the question and the frames it didn't get.
 */
async function startTurnThenDrop(offersHello: boolean, cut = 3) {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect(ready(offersHello))
  const { thread } = chatOn(gateway)
  // As the gateway's model does (`replayCursors`).
  gateway.link.replayCursors = () => (thread.replayCursor ? [thread.replayCursor] : [])
  thread.open('local-chat')
  await gateway.answer(0, 'session.resume', recording.result('session.resume'))
  await until(() => thread.isAttached, 'the chat to attach')
  const question = recording.params('prompt.submit').text as string
  thread.send(question)
  await gateway.answer(1, 'prompt.submit', recording.result('prompt.submit'))
  const all = frames()
  for (const params of all.slice(0, cut)) gateway.deliver({ jsonrpc: '2.0', method: 'event', params })
  await until(() => thread.lastSeq === all[cut - 1].seq, 'the frames before the drop')
  gateway.drop()
  // As `LinkFollower` does when the link goes.
  thread.detach()
  await until(() => !gateway.link.isOnline, 'the link to go')
  return { gateway, thread, question, rest: all.slice(cut) }
}

/** Opens the link's next socket. */
async function reopen(gateway: ScriptedGateway) {
  gateway.link.reconnect()
  await new Promise((resolve) => setTimeout(resolve, 0))
  gateway.socket.open()
}

describe('coming back on Hermes 1.0', () => {
  it('brings back what a chat missed in the connection’s first call, and says online after it', async () => {
    const { gateway, thread, question, rest } = await startTurnThenDrop(true)
    const loads = thread.transcriptLoad
    const cursor = thread.replayCursor!
    const session = cursor.point.sessionId
    const epoch = rest[0].replay_epoch

    await reopen(gateway)
    // The gateway answers calls in order: nothing else goes ahead of the hello.
    expect(gateway.link.isOnline).toBe(false)
    gateway.deliver(ready(true))
    const hello = await gateway.answer(2, 'client.hello', {
      capabilities_result: { server_requests: [], client_activity: true },
      skin_etag: '',
      per_session_replay: [window(session, rest, epoch)],
      open_requests: []
    })
    expect(hello.capabilities).toEqual({ server_requests: true })
    expect(hello.watermarks).toEqual({ [session]: cursor.point.sequence })
    expect(hello.session_epochs).toEqual({ [session]: epoch })
    expect(hello.session_profiles).toEqual({ [session]: 'scout' })
    await until(() => gateway.link.isOnline, 'the link')

    thread.open('local-chat')
    const resumed = await gateway.answer(3, 'session.resume', resumedWithoutMessages(rest[rest.length - 1].seq))
    expect(resumed.omit_messages).toBe(true)
    await until(() => thread.isAttached, 'the chat to catch up')

    expect(contents(thread)).toEqual([
      { kind: 'user', text: question },
      { kind: 'assistant', text: `ECHO: ${question}` }
    ])
    expect(thread.state.isRunning).toBe(false)
    expect(thread.transcriptLoad).toBe(loads)
    expect(gateway.sent.some((frame) => frame.method === 'session.events.since')).toBe(false)
  })

  it('gets the old calls on the same socket from a gateway that refuses the hello', async () => {
    const { gateway, thread, question, rest } = await startTurnThenDrop(true)
    const cursor = thread.replayCursor!

    await reopen(gateway)
    gateway.deliver(ready(true))
    await gateway.answer(2, 'client.hello', null, { code: -32601, message: 'unknown method: client.hello' })
    await until(() => gateway.link.isOnline, 'the link')

    thread.open('local-chat')
    const since = await gateway.answer(3, 'session.events.since', { events: rest, truncated: false, snapshot_required: false, replay_epoch: rest[0].replay_epoch })
    expect(since.last_sequence).toBe(cursor.point.sequence)
    await gateway.answer(4, 'session.resume', resumedWithoutMessages(rest[rest.length - 1].seq))
    await until(() => thread.isAttached, 'the chat to catch up')
    expect(contents(thread)).toEqual([
      { kind: 'user', text: question },
      { kind: 'assistant', text: `ECHO: ${question}` }
    ])
  })

  // `not_found`: the session is gone, so the chat loads in full. Any other refusal keeps the chat's
  // place, and it asks for what it missed itself, as without the hello.
  it.each(['not_found', 'permission_denied'])('opens a chat the hello refused (%s) as before', async (reason) => {
    const { gateway, thread } = await startTurnThenDrop(true)
    const cursor = thread.replayCursor!

    await reopen(gateway)
    gateway.deliver(ready(true))
    await gateway.answer(2, 'client.hello', { capabilities_result: {}, per_session_replay: [refused(cursor.point.sessionId, reason)], open_requests: [] })
    await until(() => gateway.link.isOnline, 'the link')

    thread.open('local-chat')
    if (reason === 'not_found') {
      const resumed = await gateway.answer(3, 'session.resume', recording.result('session.resume'))
      expect(resumed.omit_messages).toBeUndefined()
    } else {
      const since = await gateway.answer(3, 'session.events.since', { events: [], truncated: true, snapshot_required: true })
      expect(since.last_sequence).toBe(cursor.point.sequence)
      const resumed = await gateway.answer(4, 'session.resume', recording.result('session.resume'))
      expect(resumed.omit_messages).toBeUndefined()
    }
    await until(() => thread.isAttached, 'the chat to open')
  })

  it('goes online without the hello when the ready frame doesn’t come in time', async () => {
    const { gateway } = await startTurnThenDrop(true)
    gateway.link.reconnect()
    await new Promise((resolve) => setTimeout(resolve, 0))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    gateway.socket.open()
    expect(gateway.link.isOnline).toBe(false)
    vi.advanceTimersByTime(10_000)
    expect(gateway.link.isOnline).toBe(true)
    vi.useRealTimers()
    // A ready frame after that finds the chats asking for themselves: no hello.
    gateway.deliver(ready(true))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(gateway.sent.some((frame) => frame.method === 'client.hello')).toBe(false)
  })

  it('says online at once with no chat to catch up', async () => {
    const gateway = new ScriptedGateway()
    gateways.push(gateway)
    await gateway.connect(ready(true))
    gateway.link.replayCursors = () => []
    gateway.drop()
    await until(() => !gateway.link.isOnline, 'the link to go')
    await reopen(gateway)
    expect(gateway.link.isOnline).toBe(true)
    gateway.deliver(ready(true))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(gateway.sent.some((frame) => frame.method === 'client.hello')).toBe(false)
  })
})

describe('coming back before Hermes 1.0', () => {
  it('is online as the socket opens, and the chat asks for what it missed', async () => {
    const { gateway, thread, question, rest } = await startTurnThenDrop(false)
    const cursor = thread.replayCursor!

    await reopen(gateway)
    // Hermes 0.23.6 never offered the hello: nothing waits for its ready frame.
    expect(gateway.link.isOnline).toBe(true)
    gateway.deliver(ready(false))
    thread.open('local-chat')
    const since = await gateway.answer(2, 'session.events.since', { events: rest, truncated: false, snapshot_required: false, replay_epoch: rest[0].replay_epoch })
    expect(since).toMatchObject({ profile: 'scout', session_id: cursor.point.sessionId, last_sequence: cursor.point.sequence })
    await gateway.answer(3, 'session.resume', resumedWithoutMessages(rest[rest.length - 1].seq))
    await until(() => thread.isAttached, 'the chat to catch up')
    expect(contents(thread)).toEqual([
      { kind: 'user', text: question },
      { kind: 'assistant', text: `ECHO: ${question}` }
    ])
    expect(gateway.sent.some((frame) => frame.method === 'client.hello')).toBe(false)
  })
})

describe('the hello’s windows', () => {
  const cursor = (session: string, sequence = 4, profile = 'scout'): ReplayCursor => ({ profile, point: { sessionId: session, epoch: 'e1', sequence } })

  it('asks for each session once, the first place given, and at most as many as Hermes takes', () => {
    const many = Array.from({ length: helloLimit + 4 }, (_, index) => cursor(`s${index}`))
    const { params, asked } = helloRequest([cursor('s0', 9, 'ops'), ...many])
    expect(asked.size).toBe(helloLimit)
    expect((params.watermarks as Record<string, number>).s0).toBe(9)
    expect((params.session_profiles as Record<string, string>).s0).toBe('ops')
    expect(Object.keys(params.watermarks as object)).toHaveLength(helloLimit)
  })

  it('hands a window over once, only to the chat still where the hello said', () => {
    const { asked } = helloRequest([cursor('a'), cursor('b'), cursor('c'), cursor('d')])
    const windows = new HelloWindows()
    const kept = windows.keep(
      { per_session_replay: [window('a', [], 'e1'), window('b', [], 'e1'), refused('c', 'not_found'), refused('d', 'profile_mismatch'), window('elsewhere', [], 'e1')] },
      asked
    )
    expect(kept).toBe(3)
    expect(windows.take(cursor('a').point)?.kind).toBe('events')
    expect(windows.take(cursor('a').point)).toBeNull()
    // The chat took in events after the hello went: the window isn't for it.
    expect(windows.take(cursor('b', 6).point)).toBeNull()
    expect(windows.take(cursor('c').point)).toEqual({ kind: 'gone' })
    expect(windows.take(cursor('d').point)).toBeNull()
  })
})
