import type { CanonicalClientIdentity } from '@vendor/hermes/gateway-contract.generated'
import { type ConnectionState, JsonRpcGatewayClient } from '@vendor/hermes/json-rpc-gateway'
import { reconnectBackoffDelayMs, isStableOpen } from '@vendor/hermes/reconnect-backoff'
import { socketURL } from '@/api'
import { Observable } from '@/model/observable'


/**
 * Hermes's own TypeScript client (vendored), announcing itself as Usual Bot's web app. Hermes
 * stamps each turn with this (`client.capabilities`); `webapp` is the kind it knows for browsers.
 */
class UsualGatewayClient extends JsonRpcGatewayClient {
  protected override clientIdentity(): CanonicalClientIdentity {
    return { name: 'usual-bot', kind: 'webapp', version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : undefined } as CanonicalClientIdentity
  }
}

export type LinkStatus = 'connecting' | 'online' | 'reconnecting' | 'offline' | 'signedOut'

/**
 * One gateway's live connection through our server's relay, kept up like the Mac's link
 * (decisions.md › A bad network): jittered backoff, reconnect when the network comes back or the
 * tab returns, and a sign-in that ended (close code 4401) stops retrying until the user signs in.
 */
export class GatewayLink extends Observable {
  readonly client: UsualGatewayClient
  status: LinkStatus = 'connecting'
  /** Why the last attempt failed, in words for the strip above the message box. */
  problem: string | null = null
  private attempt = 0
  private openedAt: number | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private lastClose: { code: number; reason: string } | null = null

  constructor(readonly gatewayId: string) {
    super()
    this.client = new UsualGatewayClient({
      requestIdPrefix: 'w',
      // Keeps the relay's close code: 4401 means the gateway sign-in ended, 4502 it's unreachable.
      socketFactory: (url) => {
        const socket = new WebSocket(url)
        socket.addEventListener('close', (event) => this.noteClose(event.code, event.reason))
        return socket
      }
    })
    this.client.onState((state) => this.onState(state))
    window.addEventListener('online', this.retryNow)
    document.addEventListener('visibilitychange', this.onVisibility)
  }

  start() {
    this.stopped = false
    void this.open()
  }

  stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    window.removeEventListener('online', this.retryNow)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.client.close()
  }

  get isOnline() {
    return this.status === 'online'
  }

  request<T>(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
    return this.client.request<T>(method, params, timeoutMs)
  }

  private async open() {
    if (this.stopped) return
    try {
      this.lastClose = null
      await this.client.connect(socketURL(`/api/gateways/${this.gatewayId}/ws`))
    } catch {
      // onState('error'/'closed') schedules the retry.
    }
  }

  private onState(state: ConnectionState) {
    if (state === 'open') {
      this.openedAt = Date.now()
      this.attempt = 0
      this.set('online', null)
      return
    }
    if (state === 'connecting') {
      if (this.status !== 'online') this.set(this.attempt === 0 ? 'connecting' : 'reconnecting', this.problem)
      return
    }
    if (state === 'closed' || state === 'error') {
      if (this.lastClose?.code === 4401) {
        this.set('signedOut', 'Sign in to this gateway again: its sign-in ended.')
        return
      }
      if (isStableOpen(this.openedAt)) this.attempt = 0
      this.openedAt = null
      this.set(navigator.onLine ? 'reconnecting' : 'offline', this.lastClose?.reason || null)
      this.schedule()
    }
  }

  /** Called by the socket factory's close listener with the relay's code and reason. */
  noteClose(code: number, reason: string) {
    this.lastClose = { code, reason }
  }

  private schedule() {
    if (this.stopped || this.timer) return
    const delay = reconnectBackoffDelayMs(this.attempt++)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.open()
    }, delay)
  }

  private retryNow = () => {
    if (this.stopped || this.status === 'online' || this.status === 'signedOut') return
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.attempt = 0
    void this.open()
  }

  private onVisibility = () => {
    if (document.visibilityState === 'visible') this.retryNow()
  }

  private set(status: LinkStatus, problem: string | null) {
    if (this.status === status && this.problem === problem) return
    this.status = status
    this.problem = problem
    this.changed()
  }
}
