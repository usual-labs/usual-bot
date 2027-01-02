import type { CanonicalClientIdentity } from '@vendor/hermes/gateway-contract.generated'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { ServerRequest, ServerRequestHandler } from '@vendor/hermes/json-rpc-channel'
import { type ConnectionState, JsonRpcGatewayClient } from '@vendor/hermes/json-rpc-gateway'
import { reconnectBackoffDelayMs, isStableOpen } from '@vendor/hermes/reconnect-backoff'
import { socketURL } from '@/api'
import type { PlainRequest } from '@/gateway/canonical'
import { CanonicalChannel } from '@/gateway/channel'
import { describeClose, errorWords, type NamedGateway } from '@/gateway/errors'
import { type HelloReplay, HelloWindows, helloRequest, type ReplayCursor } from '@/gateway/hello'
import { field } from '@/gateway/json'
import type { RPC } from '@/gateway/rpc'
import { page } from '@/lib/page'
import type { RejoinPoint } from '@/model/chat/botChat'
import { Observable } from '@/model/observable'
import { ReplySizes } from '@/model/watch/replySizes'

/**
 * Hermes's own TypeScript client (vendored), announcing itself as Usual Bot, the same on the Mac and the
 * iPhone. Hermes stamps each turn with this (`client.capabilities`), and `webapp` is the kind it knows for
 * a client of its Webapp.
 */
class UsualGatewayClient extends JsonRpcGatewayClient {
  protected override clientIdentity(): CanonicalClientIdentity {
    return { name: 'usual-bot', kind: 'webapp', version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : undefined } as CanonicalClientIdentity
  }
}

export type LinkStatus = 'connecting' | 'online' | 'reconnecting' | 'offline' | 'signedOut'

/**
 * What the model needs of a link: `GatewayLink`, or a fake in tests. Chats and rooms reach it
 * through their context, and only while it's online.
 */
export interface Link extends RPC {
  readonly gatewayId: string
  readonly status: LinkStatus
  readonly problem: string | null
  readonly offlineSince: number | null
  readonly hasNetwork: boolean
  readonly isOnline: boolean
  /** The gateway keeps `client.activity` reports. */
  readonly reportsActivity: boolean
  /** The relay's last close, for the error code a drop shows (`connectionCode`). */
  readonly lastClose?: { code: number; reason: string } | null
  start(): void
  stop(): void
  reconnect(): void
  /** Makes sure the link works now: one that's down tries at once, one that's up is probed, `quickly` when there's little time. Absent on fakes. */
  check?(quickly?: boolean): void
  /** Whether the gateway answers on this link now. Every event it sent before comes first. Absent on fakes. */
  probe?(): Promise<boolean>
  subscribe(listener: () => void): () => void
  /** Every event the gateway sends on this link. Returns the way to stop listening. */
  onEvent(handler: (event: GatewayEvent) => void): () => void
  /**
   * The gateway's requests (approvals, questions, secrets). A handler that returns anything but
   * `false` has taken it; one nobody takes is answered "can't" (-32601), which on the canonical
   * protocol settles it for every app, so the model's handler takes them all.
   */
  onRequest(handler: ServerRequestHandler): () => void
  /**
   * Answers a request by its ID: an approval or question the canonical gateway asked as an event
   * (`approval.respond`, `clarify.respond`), or one it sent as a request and this link still holds.
   * False when there's nothing to answer. Absent on fakes, which answer through the request itself.
   */
  respond?(id: string, result: Record<string, unknown>): boolean
  /** A replay's frames (`session.events.since`) as the events chats see, marked seen like live ones (`BotChat.catchUp`). */
  replayed?(frames: unknown): GatewayEvent[]
  /** Where each open chat left off, for a connection's `client.hello` (Hermes 1.0). The gateway's model sets it. */
  replayCursors?: (() => ReplayCursor[]) | null
  /** This connection's `client.hello` window for the chat catching up from `point`, once. Absent on fakes. */
  takeHelloWindow?(point: RejoinPoint): HelloReplay | null
}

/** For tests: a socket of their own, at an address of their own. */
export interface LinkOptions {
  socketFactory?: (url: string) => WebSocket
  url?: string
}

/**
 * A silent socket is found in seconds, not 45 (decisions.md › A bad network): a ping every 5 s,
 * and 15 s without an answer closes it. Not 4 s: with a build running on the gateway's machine
 * pings took up to 11 s, and a shorter limit closed healthy sockets.
 */
const heartbeatIntervalMs = 5_000
const heartbeatDeadlineMs = 15_000
/**
 * A probe after the network moved keeps 4 s: the old route's socket is the likely dead one. So does an
 * answer sent from a notification, which iOS gives seconds, and which is safe to send twice. Any other
 * probe (back in the app, woken by a push) waits as long as the heartbeat: a slow gateway isn't a dead one.
 */
const quickProbeMs = 4_000
/** How long a connection waits for its ready frame, then for its `client.hello`, as Hermes's own client does (`REPLAY_REQUEST_TIMEOUT_MS`). */
const helloWaitMs = 10_000
/**
 * The longest wait between tries. Hermes takes about a minute to restart, so for two minutes the link
 * looks often enough to be back within 2 s of it; after that a gateway that's off is tried less.
 */
const restartRetryCapMs = 2_000
const longRetryCapMs = 15_000
const restartWindowMs = 120_000

/**
 * One gateway's live connection, on the Mac through our server's relay (decisions.md › A bad network):
 * jittered backoff, reconnect when the network comes back or the app returns, and a sign-in that ended (close code 4401) stops retrying until the user signs in.
 */
export class GatewayLink extends Observable implements Link {
  readonly client: UsualGatewayClient
  /** The canonical protocol's translation (canonical-protocol.md): every call, event and request goes through it. */
  readonly channel: CanonicalChannel
  private readonly eventHandlers = new Set<(event: GatewayEvent) => void>()
  private requestHandlers: ServerRequestHandler[] = []
  /** Requests the gateway sent as requests and nobody answered yet, by ID, so a chat can answer one it adopted from a snapshot. */
  private readonly heldRequests = new Map<string, ServerRequest>()
  status: LinkStatus = 'connecting'
  /** Why the last attempt failed, in words for the strip above the message box. */
  problem: string | null = null
  /** When the link last stopped being online; `null` while it is. */
  offlineSince: number | null = Date.now()
  /** The browser says it has a network (`navigator.onLine`). */
  hasNetwork = page.hasNetwork
  /** What it was on when last told, to know a move from the same network told again. */
  private networkKind = page.networkKind
  private attempt = 0
  private openedAt: number | null = null
  /** When the tries since the last connection that held began. `offlineSince` won't do: a relay's short-lived open clears it. */
  private failingSince: number | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private probing: { answer: Promise<boolean>; by: number } | null = null
  private readonly sizes = new ReplySizes()
  private stopped = true
  private stopWatching: Array<() => void> = []
  lastClose: { code: number; reason: string } | null = null
  /** Where each open chat left off, for `client.hello`; the gateway's model sets it. */
  replayCursors: (() => ReplayCursor[]) | null = null
  /** The last ready frame on this link offered `client.hello` (`resumed_handshake`). */
  private offersHello = false
  /** This socket's ready frame and hello, which the link waits for before it says it's online (`waitsForHello`). */
  private handshake: { token: number; timer: ReturnType<typeof setTimeout> | null } | null = null
  private handshakes = 0
  private readonly helloWindows = new HelloWindows()
  /** The ID the client gave its last call. */
  private requestId: string | null = null

  /** `gateway` names the gateway in the words a failure shows. */
  constructor(
    readonly gatewayId: string,
    private readonly gateway: () => NamedGateway,
    private readonly options: LinkOptions = {}
  ) {
    super()
    this.client = new UsualGatewayClient({
      // Chats catch up themselves (`BotChat.catchUp`), from the place each one left off; the
      // client's own replay would hand them the same frames again.
      replay: false,
      createRequestId: (next) => (this.requestId = `w${next}`),
      heartbeatIntervalMs,
      heartbeatDeadlineMs,
      closedErrorMessage: errorWords.disconnected,
      notConnectedErrorMessage: errorWords.notConnected,
      connectErrorMessage: errorWords.serverUnreachable,
      // Keeps the relay's close code: 4401 means the gateway sign-in ended, 4502 it's unreachable.
      socketFactory: (url) => {
        const socket = options.socketFactory ? options.socketFactory(url) : new WebSocket(url)
        socket.addEventListener('close', (event) => this.noteClose(event.code, event.reason))
        socket.addEventListener('message', (event) => this.sizes.arrived(event.data))
        return socket
      }
    })
    this.channel = new CanonicalChannel((method, params, timeoutMs) => this.send(method, params, timeoutMs))
    this.client.onState((state) => this.onState(state))
    this.client.onEvent((event) => this.inbound(event))
    // Every request is taken here: one the client finds no taker for it answers "can't" (-32601),
    // which on the canonical protocol settles it for every app.
    this.client.onRequest((request) => {
      this.heldRequests.set(request.id, request)
      this.deliver(request)
      return true
    })
  }

  /** A call as it goes out, noted for the log's sizes: the client makes its ID before it returns. */
  private send(method: string, params: Record<string, unknown> | undefined, timeoutMs: number | undefined): Promise<unknown> {
    this.requestId = null
    const answer = this.client.request(method, params, timeoutMs)
    if (this.requestId !== null) this.sizes.asked(this.requestId, method)
    return answer
  }

  start() {
    if (!this.stopped) return
    this.stopped = false
    this.hasNetwork = page.hasNetwork
    this.networkKind = page.networkKind
    this.stopWatching = [page.onNetwork(this.networkChanged), page.onVisibility(this.onVisibility)]
    this.set('connecting', null)
    void this.open()
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    for (const stop of this.stopWatching.splice(0)) stop()
    this.client.close()
    this.set('connecting', null)
  }

  get isOnline() {
    return this.status === 'online'
  }

  /** The gateway keeps `client.activity` reports (`client.capabilities`); send none otherwise. */
  get reportsActivity() {
    return this.client.clientActivity
  }

  /** One call, translated for the canonical gateway (`CanonicalChannel.call`). */
  request<T>(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
    return this.channel.call(method, params, timeoutMs) as Promise<T>
  }

  onEvent(handler: (event: GatewayEvent) => void): () => void {
    this.eventHandlers.add(handler)
    return () => this.eventHandlers.delete(handler)
  }

  onRequest(handler: ServerRequestHandler): () => void {
    this.requestHandlers.push(handler)
    return () => {
      this.requestHandlers = this.requestHandlers.filter((item) => item !== handler)
    }
  }

  respond(id: string, result: Record<string, unknown>): boolean {
    if (this.channel.answerPrompt(id, result)) return true
    const request = this.heldRequests.get(id)
    if (!request) return false
    this.heldRequests.delete(id)
    return request.respond(result) !== false
  }

  replayed(frames: unknown): GatewayEvent[] {
    return this.channel.replayed(frames)
  }

  takeHelloWindow(point: RejoinPoint): HelloReplay | null {
    const replay = this.helloWindows.take(point)
    // As a `session.events.since` answer's fences are (`CanonicalChannel.send`).
    if (replay?.kind === 'events') this.channel.canonical.absorbFences(replay.window, point.sessionId)
    return replay
  }

  /** One event frame from the gateway, as chats see it: translated, deduplicated, approvals and questions as requests. */
  private inbound(event: GatewayEvent) {
    if (event.type === 'gateway.ready') {
      this.offersHello = field(event.payload, 'resumed_handshake') === true
      this.emit(event)
      if (this.handshake) void this.sayHello(this.handshake.token)
      return
    }
    for (const item of this.channel.canonical.inbound(event)) {
      if ('event' in item) {
        if (item.event.type === 'request.cancel') {
          const id = (item.event.payload as { id?: string } | undefined)?.id
          if (id !== undefined) this.heldRequests.delete(id)
        }
        this.emit(item.event)
      } else this.deliver(this.promptRequest(item.request))
    }
  }

  private emit(event: GatewayEvent) {
    for (const handler of [...this.eventHandlers]) handler(event)
  }

  private deliver(request: ServerRequest) {
    for (const handler of [...this.requestHandlers]) {
      if (handler(request) !== false) return
    }
  }

  /** An approval or question asked as an event, as a request: answered with `approval.respond` or `clarify.respond`, never declined. */
  private promptRequest(plain: PlainRequest): ServerRequest {
    return {
      id: plain.id,
      method: plain.method,
      params: plain.params,
      respond: (result) => this.channel.answerPrompt(plain.id, result),
      fail: () => false
    }
  }

  /** Drops the socket and connects again at once: Try Again, or the route to the gateway changed. */
  reconnect() {
    if (this.stopped || this.status === 'signedOut') return
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.startTriesOver()
    if (this.client.connectionState === 'open') {
      // Ours: the close that follows needs no words.
      this.lastClose = { code: 1000, reason: '' }
      this.client.close()
    } else void this.open()
  }

  /** A ping that hears nothing in `waitMs` reconnects. One under way is shared, unless this one is to know sooner. */
  probe(waitMs = heartbeatDeadlineMs): Promise<boolean> {
    const by = Date.now() + waitMs
    if (this.probing && this.probing.by <= by) return this.probing.answer
    const probing = { by, answer: this.ping(waitMs) }
    this.probing = probing
    void probing.answer.finally(() => {
      if (this.probing === probing) this.probing = null
    })
    return probing.answer
  }

  private async ping(waitMs: number): Promise<boolean> {
    if (!this.isOnline) return false
    try {
      await this.client.request('gateway.ping', {}, waitMs)
      return true
    } catch {
      if (this.isOnline) this.reconnect()
      return false
    }
  }

  private async open() {
    if (this.stopped) return
    try {
      this.lastClose = null
      await this.client.connect(this.options.url ?? socketURL(`/api/gateways/${this.gatewayId}/ws`))
    } catch {
      // onState('error'/'closed') schedules the retry.
    }
  }

  private onState(state: ConnectionState) {
    if (state !== 'open') {
      // A socket the gateway knew this app's sessions on is gone: their fences and prompts with it.
      this.channel.reset()
      this.heldRequests.clear()
      this.helloWindows.clear()
      this.sizes.reset()
      this.endHandshake()
    }
    if (this.stopped) return
    if (state === 'open') {
      // Not yet a success: the Mac's relay opens before it knows whether the gateway answers.
      this.openedAt = Date.now()
      if (this.waitsForHello()) return
      this.set('online', null)
      return
    }
    if (state === 'connecting') {
      if (this.status !== 'online') this.set(this.attempt === 0 && this.status === 'connecting' ? 'connecting' : 'reconnecting', this.problem)
      return
    }
    if (state === 'closed' || state === 'error') {
      let close = this.lastClose ?? { code: 1006, reason: '' }
      if (close.code === 4401) {
        // The gateway refusing a ticket on the upgrade (`gateway answered 401`) isn't the sign-in
        // ending: the next attempt gets a fresh one, and one our server can't get closes 4401 again.
        if (!/gateway answered/.test(close.reason)) {
          this.set('signedOut', errorWords.signInRequired)
          return
        }
        close = { code: 4502, reason: close.reason }
      }
      if (isStableOpen(this.openedAt)) this.startTriesOver()
      this.openedAt = null
      const problem = describeClose(close.code, close.reason, this.gateway(), this.hasNetwork)
      this.set(this.hasNetwork ? 'reconnecting' : 'offline', problem)
      this.schedule()
    }
  }

  /**
   * The gateway answers a socket's calls one at a time, so `client.hello` goes first:
   * when the last ready frame offered it and chats have a place to catch up from, the link says it's
   * online only once this socket's ready frame and hello are answered. Otherwise it's online at once,
   * as before Hermes 1.0. The offer comes only in the ready frame, after the socket opens, so it's
   * remembered from the last one, as Hermes's own client does (`helloBackendUrl`).
   */
  private waitsForHello(): boolean {
    if (!this.offersHello || !this.replayCursors?.().length) return false
    const token = ++this.handshakes
    this.handshake = { token, timer: setTimeout(() => this.handshakeDone(token), helloWaitMs) }
    return true
  }

  /** Sends `client.hello` with each chat's place and keeps the windows. Anything wrong, the chats ask for themselves on this socket, as before. */
  private async sayHello(token: number) {
    const handshake = this.handshake
    if (handshake?.token !== token) return
    if (handshake.timer) clearTimeout(handshake.timer)
    handshake.timer = null
    const cursors = this.offersHello ? (this.replayCursors?.() ?? []) : []
    if (cursors.length > 0) {
      const { params, asked } = helloRequest(cursors)
      try {
        const result = await this.client.request('client.hello', params, helloWaitMs)
        if (this.handshake?.token === token) this.helloWindows.keep(result, asked)
      } catch {
        // Refused (`-32601` from a gateway without it) or slow: nothing kept.
      }
    }
    this.handshakeDone(token)
  }

  private handshakeDone(token: number) {
    if (this.handshake?.token !== token) return
    this.endHandshake()
    if (!this.stopped && this.client.connectionState === 'open') this.set('online', null)
  }

  private endHandshake() {
    if (this.handshake?.timer) clearTimeout(this.handshake.timer)
    this.handshake = null
  }

  /** Called by the socket factory's close listener with the relay's code and reason. */
  noteClose(code: number, reason: string) {
    this.lastClose = { code, reason }
  }

  private startTriesOver() {
    this.attempt = 0
    this.failingSince = null
  }

  private schedule() {
    if (this.stopped || this.timer) return
    this.failingSince ??= Date.now()
    const capMs = Date.now() - this.failingSince < restartWindowMs ? restartRetryCapMs : longRetryCapMs
    const delay = reconnectBackoffDelayMs(this.attempt++, { capMs })
    this.timer = setTimeout(() => {
      this.timer = null
      void this.open()
    }, delay)
  }

  /**
   * The browser's network: back, or gone. Back reconnects at once rather than at the next backoff;
   * while online, a move probes the socket, which may have died with the old route. iOS tells the same
   * network again and again (363 of 387 times in one iPhone's log, 30 December 2026): that says
   * nothing about a socket that's up, but one that's down still tries at once, as a VPN may be on now.
   */
  private networkChanged = () => {
    const had = this.hasNetwork
    const kind = this.networkKind
    this.hasNetwork = page.hasNetwork
    this.networkKind = page.networkKind
    if (had !== this.hasNetwork) this.changed()
    if (!this.hasNetwork) return
    if (!this.isOnline) this.check()
    else if (!had || kind !== this.networkKind) void this.probe(quickProbeMs)
  }

  /** Back in the tab. */
  private onVisibility = () => {
    if (page.isVisible) this.check()
  }

  check(quickly = false) {
    // A socket still opening (`waitsForHello`) is left to finish: its wait is bounded.
    if (this.stopped || this.status === 'signedOut' || this.handshake) return
    if (this.isOnline) void this.probe(quickly ? quickProbeMs : heartbeatDeadlineMs)
    else this.reconnect()
  }

  private set(status: LinkStatus, problem: string | null) {
    if (this.status === status && this.problem === problem) return
    if (status === 'online') this.offlineSince = null
    else if (this.offlineSince === null) this.offlineSince = Date.now()
    this.status = status
    this.problem = problem
    this.changed()
  }
}
