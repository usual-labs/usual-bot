/**
 * A gateway on the far side of a fake WebSocket, for the chat port's tests (HermesKitTests'
 * `ScriptedGateway`, `FakeSocket` and `Recording`): the real `GatewayLink` and canonical channel
 * talk to it, and each test answers the calls in turn, from a recording or by hand.
 */
import { readFileSync } from 'node:fs'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { GatewayLink } from '@/gateway/link'
import type { AgentAlert, CachedThread } from '@/model/chat/cachedThread'
import { ChatThread, type ThreadContext } from '@/model/chat/ChatThread'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Frame = Record<string, any>

/** Polls until `condition` holds, as the Swift tests' `waitUntil`. */
export async function until(condition: () => boolean, what = 'the condition', timeoutMs = 3000) {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
}

/** A recorded session (`Packages/HermesKit/Tests/HermesKitTests/Fixtures`): each line `{"dir", "frame"}`. */
export class Recording {
  readonly entries: Array<{ dir: 'in' | 'out'; frame: Frame }>

  constructor(name: string) {
    const url = new URL(`../../../Packages/HermesKit/Tests/HermesKitTests/Fixtures/${name}.jsonl`, import.meta.url)
    this.entries = readFileSync(url, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line))
  }

  get ready(): Frame {
    return this.entries.find((entry) => entry.dir === 'in' && entry.frame.params?.type === 'gateway.ready')!.frame
  }

  /** The `result` the gateway gave the `occurrence`th call of `method`. */
  result(method: string, occurrence = 0): unknown {
    const calls = this.entries.filter((entry) => entry.dir === 'out' && entry.frame.method === method)
    const id = calls[occurrence]?.frame.id
    const reply = this.entries.find((entry) => entry.dir === 'in' && entry.frame.id === id && entry.frame.method === undefined)
    if (!reply) throw new Error(`No reply to ${method} #${occurrence}`)
    return reply.frame.result ?? null
  }

  /** What the app that recorded this sent for `method`. */
  params(method: string): Frame {
    return this.entries.find((entry) => entry.dir === 'out' && entry.frame.method === method)!.frame.params
  }

  /** The events after the reply to `method`'s first call, in order. */
  events(after: string): Frame[] {
    const id = this.entries.find((entry) => entry.dir === 'out' && entry.frame.method === after)!.frame.id
    const reply = this.entries.findIndex((entry) => entry.dir === 'in' && entry.frame.id === id && entry.frame.method === undefined)
    return this.entries
      .slice(reply + 1)
      .filter((entry) => entry.dir === 'in' && entry.frame.method === 'event')
      .map((entry) => entry.frame)
  }
}

type Listener = (event: { data?: unknown; code?: number; reason?: string }) => void

/** Enough of a WebSocket for Hermes's client. */
class FakeSocket {
  readyState = 0
  private listeners = new Map<string, Set<Listener>>()

  constructor(private readonly gateway: ScriptedGateway) {}

  addEventListener(type: string, listener: Listener) {
    const set = this.listeners.get(type) ?? new Set()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener)
  }

  send(text: string) {
    this.gateway.heard(JSON.parse(text))
  }

  close(code = 1000, reason = '') {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', { code, reason })
  }

  emit(type: string, event: Parameters<Listener>[0]) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  open() {
    this.readyState = 1
    this.emit('open', {})
  }
}

export class ScriptedGateway {
  /** The socket the link has now; `drop` gives it a new one. */
  socket = new FakeSocket(this)
  /** What the app sent, but the calls answered here by themselves. */
  readonly sent: Frame[] = []
  /** The goal a chat reads when it attaches (`session.control.read`); `null` refuses the call, as a gateway without goals does. Stays out of `sent`. */
  goalControl: unknown = null
  /** The background processes a chat reads (`process.list`); `null` refuses the call. Stays out of `sent`. */
  processes: unknown = null
  processReads = 0
  /** The helpers a chat reads (`subagent.list`); `null` refuses the call, as a gateway without helper controls does. Stays out of `sent`. */
  helpers: unknown[] | null = null
  /** Answers `session.transcript`, a stored chat's pages; `null` refuses the call, as Hermes before 0.23.1 does. Stays out of `sent`. */
  transcript: ((params: Frame) => unknown) | null = null
  /** Each `session.transcript` call's params, in order. */
  readonly transcriptReads: Frame[] = []
  /** Each `subagent.list` call's params, in order. */
  readonly helperReads: Frame[] = []
  readonly link = new GatewayLink('gw', () => ({ name: 'Test', address: 'https://hermes.example.com' }), {
    socketFactory: () => this.socket as unknown as WebSocket,
    url: 'ws://gateway.test/ws'
  })

  /** Opens the link and delivers `ready` (`gateway.ready`). */
  async connect(ready: Frame = { jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true, replay_epoch: 'e1' } } }) {
    this.link.start()
    await new Promise((resolve) => setTimeout(resolve, 0))
    this.socket.open()
    await until(() => this.link.isOnline, 'the link')
    this.deliver(ready)
  }

  stop() {
    this.link.stop()
  }

  /** Loses the socket, as a dropped network does. The link's next attempt gets a new one. */
  drop() {
    const lost = this.socket
    this.socket = new FakeSocket(this)
    lost.close(1006, '')
  }

  /** @internal A frame the app sent. */
  heard(frame: Frame) {
    const method: string | undefined = frame.method
    if (method === 'client.capabilities' || method === 'gateway.ping') return this.reply(frame.id, {})
    if (method === 'session.control.read') {
      return this.goalControl === null ? this.fail(frame.id, -32601, `unknown method: ${method}`) : this.reply(frame.id, { control: this.goalControl })
    }
    if (method === 'process.list') {
      this.processReads += 1
      return this.processes === null ? this.fail(frame.id, -32601, `unknown method: ${method}`) : this.reply(frame.id, { processes: this.processes })
    }
    if (method === 'subagent.list') {
      this.helperReads.push(frame.params ?? {})
      return this.helpers === null ? this.fail(frame.id, -32601, `unknown method: ${method}`) : this.reply(frame.id, { subagents: this.helpers })
    }
    if (method === 'session.transcript') {
      this.transcriptReads.push(frame.params ?? {})
      return this.transcript === null ? this.fail(frame.id, -32601, `unknown method: ${method}`) : this.reply(frame.id, this.transcript(frame.params ?? {}))
    }
    this.sent.push(frame)
  }

  /** Waits for request number `index` (0-based), checks its method, and answers it. Returns its params. */
  async answer(index: number, method: string, result: unknown = {}, error?: { code: number; message: string; data?: unknown }): Promise<Frame> {
    await until(() => this.sent.length > index, `request ${index} (${method})`)
    const request = this.sent[index]
    if (request.method !== method) throw new Error(`Request ${index} is ${request.method}, not ${method}`)
    if (error) this.fail(request.id, error.code, error.message, error.data)
    else this.reply(request.id, result)
    return request.params ?? {}
  }

  reply(id: unknown, result: unknown) {
    this.deliver({ jsonrpc: '2.0', id, result })
  }

  fail(id: unknown, code: number, message: string, data?: unknown) {
    this.deliver({ jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } })
  }

  deliver(frame: Frame) {
    this.socket.emit('message', { data: JSON.stringify(frame) })
  }
}

/** What a chat heard from its context, for tests to check. */
export interface Heard {
  alerts: AgentAlert[]
  withdrawn: string[]
  reads: number
  opened: string[]
}

/** A chat for `profile` on `gateway`'s link, its events and requests routed to it as the gateway model does (`routing.ts`). */
export function chatOn(gateway: ScriptedGateway, profile = 'scout', extra: Partial<ThreadContext> = {}, cached?: CachedThread): { thread: ChatThread; heard: Heard } {
  const heard: Heard = { alerts: [], withdrawn: [], reads: 0, opened: [] }
  const context: ThreadContext = {
    gatewayId: 'gw',
    isDemo: false,
    link: () => (gateway.link.isOnline ? gateway.link : null),
    profile: () => profile,
    wasRead: () => (heard.reads += 1),
    openEnded: () => undefined,
    earlyEvents: () => [],
    sidebarChanged: () => undefined,
    alert: (alert) => heard.alerts.push(alert),
    alertWithdrawn: (id) => heard.withdrawn.push(id),
    chatOpened: (session) => heard.opened.push(session),
    http: () => null,
    ...extra
  }
  const thread = new ChatThread(context, profile, cached)
  gateway.link.onEvent((event: GatewayEvent) => {
    if (event.session_id && event.session_id === thread.sessionId) thread.apply(event)
  })
  // Taken whether shown or not, as `routing.ts` does: secrets for another chat get no answer.
  gateway.link.onRequest((request) => (request.params?.session_id === thread.sessionId && thread.receive(request)) || true)
  return { thread, heard }
}

/** An event frame for the chat's session. */
export function eventFrame(type: string, payload: unknown = {}, session = 'local-chat', seq?: number): Frame {
  return { jsonrpc: '2.0', method: 'event', params: { type, session_id: session, payload, ...(seq === undefined ? {} : { seq, replay_epoch: 's1' }) } }
}
