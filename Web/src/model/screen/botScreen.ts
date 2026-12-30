import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describeError, errorWords } from '@/gateway/errors'
import type { RPC } from '@/gateway/rpc'
import { otherPages } from '@/model/gateway/otherPages'
import { Observable } from '@/model/observable'
import { demoDesktop, paintDemo } from '@/model/screen/demoDesktop'
import { relayPath, RelayClose, type SocketFactory, type SocketLike } from '@/model/screen/socket'

/**
 * Who drives a Bot's screen. `viewerHash` names the person in control without giving away their
 * viewer ID, which is a capability.
 */
export interface DisplayLease {
  holder: 'agent' | 'human'
  viewerHash: string | null
  epoch: number
  /** What the Bot asked for, when it asked someone to take over. */
  reason: string | null
}

/**
 * `display.status`: whether the Bot's profile has a screen (a headless Linux desktop on the gateway
 * host or in its sandbox), whether it's on, and who drives it.
 */
export interface DisplayStatus {
  supported: boolean
  installed: boolean
  running: boolean
  geometry: string | null
  /** Why it can't start now, in Hermes's words. */
  blocker: string | null
  lease: DisplayLease | null
  /** Names the profile in `display.*` events. */
  profileKey: string | null
}

export type ScreenConnection = { kind: 'idle' } | { kind: 'connecting' } | { kind: 'live' } | { kind: 'failed'; message: string }

export type ScreenControl = 'agent' | 'you' | 'someoneElse'

export function parseLease(value: unknown): DisplayLease | null {
  if (!value || typeof value !== 'object') return null
  const json = value as Record<string, unknown>
  if (json.holder !== 'agent' && json.holder !== 'human') return null
  return {
    holder: json.holder,
    viewerHash: typeof json.viewer_hash === 'string' ? json.viewer_hash : null,
    epoch: typeof json.epoch === 'number' ? json.epoch : 0,
    reason: typeof json.reason === 'string' ? json.reason : null
  }
}

/** `null` unless it has the three switches. */
export function parseDisplayStatus(value: unknown): DisplayStatus | null {
  if (!value || typeof value !== 'object') return null
  const json = value as Record<string, unknown>
  if (typeof json.supported !== 'boolean' || typeof json.installed !== 'boolean' || typeof json.running !== 'boolean') return null
  const text = (key: string) => (typeof json[key] === 'string' && json[key] ? (json[key] as string) : null)
  return {
    supported: json.supported,
    installed: json.installed,
    running: json.running,
    geometry: text('geometry'),
    blocker: text('blocker'),
    lease: parseLease(json.lease),
    profileKey: text('profile_key')
  }
}

/** The lease's short name for a viewer: the first 12 hex digits of its SHA-256, as Hermes's `public_view`. */
export async function viewerHash(viewerId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(viewerId))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 12)
}

export interface BotScreenOptions {
  gatewayId: string
  link: () => RPC | null
  makeSocket: SocketFactory
  /** The gateway's own address, to say when what you type crosses a network unencrypted. */
  isUnencrypted?: () => boolean
  isDemo?: boolean
  /** The demo: a Bot whose computer isn't set up yet. */
  demoLacks?: boolean
}

/**
 * One Bot's computer: its screen streamed live over RFB, and Take Over through the lease.
 * `display.*` calls ride the page's socket; the picture comes on its own socket, through our
 * server's relay with `display.observe`'s single-use ticket. The Mac decodes RFB itself; here
 * noVNC does, in the view, on the socket this opens (`socket`), which this keeps watching for the
 * gateway's close codes.
 */
export class BotScreen extends Observable {
  status: DisplayStatus | null = null
  lease: DisplayLease | null = null
  connection: ScreenConnection = { kind: 'idle' }
  /** The picture's socket for the view to hand to noVNC; a new one each time it connects. */
  socket: SocketLike | null = null
  /** Something that happened to you, such as someone else taking control. */
  notice: string | null = null
  /** The last start, take over or hand back that failed. */
  problem: string | null = null
  /** Starting, taking over or handing back. */
  isBusy = false
  /** You asked for control before the picture was there: taken once it's live, and forgotten when it closes. */
  private takesOver = false
  /** The demo's made-up desktop, as an image address: it has no computer to stream. */
  demoImage: string | null = null
  /** This page's viewer, as the lease names it. */
  private ownHash: string | null = null
  private viewerId: string | null = null
  private staleTickets = 0
  /** Bumps on each connect, so an older one's answers count for nothing. */
  private generation = 0
  private readonly options: BotScreenOptions

  constructor(
    readonly profile: string,
    options: BotScreenOptions
  ) {
    super()
    this.options = options
    if (options.isDemo && options.demoLacks) {
      this.status = { supported: true, installed: false, running: false, geometry: null, blocker: null, lease: null, profileKey: null }
    } else if (options.isDemo) {
      this.ownHash = 'demo'
      this.status = { supported: true, installed: true, running: true, geometry: '1440x900', blocker: null, lease: { holder: 'agent', viewerHash: null, epoch: 0, reason: null }, profileKey: null }
      this.lease = this.status.lease
      this.demoImage = paintDemo(demoDesktop())
      this.connection = { kind: 'live' }
    }
  }

  get isDemo() {
    return this.options.isDemo === true
  }

  /** The Bot has a screen you could watch: the chat shows its way in. */
  get hasScreen(): boolean {
    return this.status ? this.status.supported && this.status.installed : false
  }

  /** `hasScreen`, or `null` until the gateway has said. */
  get isSetUp(): boolean | null {
    return this.status ? this.hasScreen : null
  }

  /** Plain `http` off this device: what you type on the screen could be read on the way. */
  get isUnencrypted(): boolean {
    return this.options.isUnencrypted?.() ?? false
  }

  get control(): ScreenControl {
    if (!this.lease || this.lease.holder !== 'human') return 'agent'
    return this.lease.viewerHash !== null && this.lease.viewerHash === this.ownHash ? 'you' : 'someoneElse'
  }

  /** You're in control, here or in another window of Usual Bot's: the Mac has one model for them all. */
  get isYours(): boolean {
    if (this.control !== 'someoneElse') return this.control === 'you'
    return this.lease?.viewerHash != null && otherPages.isYou(this.lease.viewerHash)
  }

  // MARK: - Status

  /** Reads `display.status`. A Hermes without `display.*` has no screen to show. */
  async refresh() {
    const link = this.options.link()
    if (this.isDemo || !link) return
    try {
      const status = parseDisplayStatus(await link.request('display.status', { profile: this.profile }))
      if (status) this.applyStatus(status)
    } catch (error) {
      if ((error as { code?: number }).code === -32601) {
        this.status = { supported: false, installed: false, running: false, geometry: null, blocker: null, lease: null, profileKey: null }
        this.changed()
      }
    }
  }

  /** Turns the screen on (`display.start`), then shows it. */
  async start() {
    await this.act(async (link) => {
      const status = parseDisplayStatus(await link.request('display.start', { profile: this.profile }, 90_000))
      if (status) this.applyStatus(status)
    })
    if (this.status?.running) this.connect()
  }

  private applyStatus(next: DisplayStatus) {
    this.status = next
    if (next.lease) this.take(next.lease)
    if (!next.running && this.connection.kind !== 'idle') this.disconnect()
    this.changed()
  }

  /** A lease no older than the one shown. */
  private take(next: DisplayLease) {
    if (next.epoch < (this.lease?.epoch ?? -Infinity)) return
    this.lease = next
    this.changed()
  }

  /** `display.status` and `display.lease` from the gateway, for any profile. */
  apply(event: GatewayEvent) {
    const payload = (event.payload ?? {}) as Record<string, unknown>
    const key = payload.profile_key
    if (typeof key !== 'string' || key !== this.status?.profileKey) return
    if (event.type === 'display.lease') {
      const lease = parseLease(payload.lease)
      if (lease) this.take(lease)
    } else if (event.type === 'display.status') {
      const status = parseDisplayStatus(payload)
      if (status) this.applyStatus(status)
    }
  }

  // MARK: - Watching

  /** Opens the live picture. Safe to call again: it starts over. */
  connect() {
    if (this.isDemo) return
    this.stopStream()
    this.notice = null
    this.connection = { kind: 'connecting' }
    this.changed()
    const generation = ++this.generation
    void this.watch(generation).catch((error: unknown) => {
      if (generation !== this.generation) return
      this.connection = { kind: 'failed', message: describeError(error) }
      this.changed()
    })
  }

  /** Closes the picture. Closing hands control back if you had it. */
  disconnect() {
    // The demo's picture is drawn, not streamed: there's nothing to close, and `connect` can't
    // open it again (a view that closes and reopens, as React's strict mode does, would be left
    // with a Watch button that does nothing).
    if (this.isDemo) return
    this.generation++
    this.takesOver = false
    this.stopStream()
    this.connection = { kind: 'idle' }
    this.changed()
  }

  /**
   * The page's socket was replaced, so viewer IDs it was given no longer count: start over to get
   * a new one, keeping control if you had it.
   */
  linkChanged() {
    if (this.connection.kind !== 'idle') this.connect()
  }

  private stopStream() {
    const socket = this.socket
    this.socket = null
    if (socket && socket.readyState <= 1) socket.close(RelayClose.normal)
  }

  private async watch(generation: number) {
    const link = this.options.link()
    if (!link) throw new Error(errorWords.notConnected)
    const previousHash = this.ownHash
    const params: Record<string, unknown> = { profile: this.profile }
    if (this.viewerId) params.viewer_id = this.viewerId
    const reply = await link.request<Record<string, unknown>>('display.observe', params)
    if (generation !== this.generation) return
    const ticket = reply?.ticket
    const id = reply?.viewer_id
    if (typeof ticket !== 'string' || typeof id !== 'string') throw new Error(errorWords.invalidResponse)
    const path = typeof reply.path === 'string' && reply.path.startsWith('/api/') ? reply.path : '/api/display/ws'
    this.viewerId = id
    this.ownHash = await viewerHash(id)
    otherPages.watches(this.ownHash, previousHash)
    const status = parseDisplayStatus(reply)
    if (status) this.applyStatus(status)
    // A new socket mints a new viewer: carry control over if the old one had it.
    if (previousHash && previousHash !== this.ownHash && this.lease?.holder === 'human' && this.lease.viewerHash === previousHash) {
      await this.acquire(link).catch(() => undefined)
    }
    if (generation !== this.generation) return
    const socket = this.options.makeSocket(relayPath(this.options.gatewayId, { path, auth: 'none', query: { display_ticket: ticket } }))
    socket.binaryType = 'arraybuffer'
    // noVNC takes the socket's `onclose` for itself; the gateway's verdict is in the close code.
    socket.addEventListener('close', (event) => {
      if (this.socket !== socket) return
      this.socket = null
      this.ended(event.code, event.reason)
    })
    this.socket = socket
    this.changed()
  }

  /** The view's RFB finished its handshake: the picture is live. */
  streamStarted() {
    if (this.connection.kind !== 'connecting') return
    this.connection = { kind: 'live' }
    this.staleTickets = 0
    this.changed()
    if (this.takesOver) {
      this.takesOver = false
      if (!this.isYours) void this.takeOver()
    }
  }

  /** The view's RFB was refused by the computer (its security result), with the computer's words. */
  streamRefused(reason: string) {
    this.generation++
    this.stopStream()
    this.connection = { kind: 'failed', message: reason ? `The computer refused the connection: ${reason}` : 'Lost the connection to the computer.' }
    this.changed()
  }

  private ended(code: number, reason: string) {
    switch (code) {
      case 4000:
        this.connect()
        this.notice = 'Someone else took control. You’re watching.'
        this.changed()
        return
      case 4001:
        this.connection = { kind: 'idle' }
        this.changed()
        void this.refresh()
        return
      case RelayClose.signedOut:
        if (this.staleTickets < 2) {
          this.staleTickets++
          this.connect()
          return
        }
        this.connection = { kind: 'failed', message: 'The gateway refused the screen’s connection.' }
        break
      case 4403:
        this.connection = { kind: 'failed', message: 'The gateway refused the screen’s connection.' }
        break
      case RelayClose.unreachable:
        this.connection = { kind: 'failed', message: /unreachable/i.test(reason) ? 'Lost the connection to the gateway.' : reason || 'Lost the connection to the computer.' }
        break
      default:
        this.connection = { kind: 'failed', message: 'Lost the connection to the computer.' }
    }
    this.changed()
  }

  // MARK: - Control

  /** Takes control from the Bot, or from whoever has it. */
  async takeOver() {
    if (this.isDemo) {
      this.lease = { holder: 'human', viewerHash: this.ownHash, epoch: (this.lease?.epoch ?? 0) + 1, reason: null }
      return this.changed()
    }
    await this.act((link) => this.acquire(link))
  }

  /** For a way in that means to take over: control comes with the picture. */
  takeOverOnceLive() {
    if (this.connection.kind === 'live') void this.takeOver()
    else this.takesOver = true
  }

  /** Gives control back to the Bot. */
  async handBack() {
    if (this.isDemo) {
      this.lease = { holder: 'agent', viewerHash: null, epoch: (this.lease?.epoch ?? 0) + 1, reason: null }
      return this.changed()
    }
    await this.act(async (link) => {
      const params: Record<string, unknown> = { profile: this.profile }
      if (this.viewerId) params.viewer_id = this.viewerId
      try {
        this.takeFrom(await link.request('display.lease.release', params))
      } catch (error) {
        // Our viewer is from an earlier socket, or another window's; the lease is still ours by its hash.
        if (!this.isYours) throw error
        this.takeFrom(await link.request('display.lease.release', { ...params, force: true }))
      }
    })
  }

  private async acquire(link: RPC) {
    if (!this.viewerId) throw new Error(errorWords.disconnected)
    this.takeFrom(await link.request('display.lease.acquire', { profile: this.profile, viewer_id: this.viewerId }))
    this.notice = null
    this.changed()
  }

  private takeFrom(reply: unknown) {
    const lease = parseLease((reply as { lease?: unknown } | null)?.lease)
    if (!lease) throw new Error(errorWords.invalidResponse)
    this.take(lease)
  }

  private async act(work: (link: RPC) => Promise<void>) {
    if (this.isBusy) return
    const link = this.options.link()
    if (!link) {
      this.problem = errorWords.notConnected
      return this.changed()
    }
    this.isBusy = true
    this.problem = null
    this.changed()
    try {
      await work(link)
    } catch (error) {
      this.problem = describeError(error)
    } finally {
      this.isBusy = false
      this.changed()
    }
  }
}
