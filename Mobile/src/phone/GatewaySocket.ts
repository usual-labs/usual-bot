/**
 * The gateway's live connection, dialled by the phone: a socket to the shared client, which each
 * time first gets the one-use ticket the gateway asks for. It closes with the codes our server's
 * relay uses (`Web/server/relay.ts`), so the link reads what went wrong the same way.
 */
import { GatewayError, type GatewaySession } from '@server/gateway'
import { stopwatch, watch } from '@/model/watch/watch'
import { goesThrough, TailnetSocket } from './tailnet'

/** `error` is taken and never told: the close that follows says why, and the link reads that. */
type Kind = 'open' | 'message' | 'error' | 'close'
type Handler = (event: { data?: unknown; code?: number; reason?: string }) => void

/** An app, not a web page: the gateway checks a page's `Origin` against its own address and lets this by. iOS would send the address. */
const headers = { Origin: 'usualbot://app' }

/**
 * What a plugin's socket is opened with. Hermes's Webapp takes the plain ticket there only from what
 * sends no `Origin`, and iOS always sends one, so it's asked for that plugin's own, which goes as a
 * sub-protocol and never beside a ticket in the address. An older Hermes has none and takes the plain one.
 */
async function pluginProtocols(session: GatewaySession, plugin: string): Promise<string[]> {
  const response = await session.fetch(`/api/webapp/socket-ticket?${new URLSearchParams({ socket: 'plugin', plugin })}`, { method: 'POST' })
  if (!response.ok) return []
  const { ticket } = (await response.json()) as { ticket?: string }
  return ticket ? ['hermes-plugin-v1', `hermes-plugin-ticket.${ticket}`] : []
}

/** Which of the gateway's sockets; its live connection when nothing is said. */
export interface SocketTarget {
  path: string
  query?: URLSearchParams
  /** The gateway wants a one-use ticket; a screen's address has its own. */
  needsTicket: boolean
}

export class GatewaySocket {
  private readonly handlers: Record<Kind, Map<Handler, boolean>> = { open: new Map(), message: new Map(), error: new Map(), close: new Map() }
  private socket: WebSocket | null = null
  private closed = false

  constructor(
    private readonly session: GatewaySession,
    private readonly target: SocketTarget = { path: '/api/ws', needsTicket: true }
  ) {
    void this.dial()
  }

  get readyState(): number {
    if (this.closed) return WebSocket.CLOSED
    return this.socket?.readyState ?? WebSocket.CONNECTING
  }

  addEventListener(kind: Kind, handler: Handler, options?: { once?: boolean }) {
    this.handlers[kind].set(handler, options?.once === true)
  }

  removeEventListener(kind: Kind, handler: Handler) {
    this.handlers[kind].delete(handler)
  }

  send(data: string | ArrayBuffer | ArrayBufferView) {
    // React Native's own types leave out what it takes.
    this.socket?.send(data as string)
  }

  close(code = 1000, reason = '') {
    if (this.closed) return
    if (this.socket) this.socket.close(code, reason)
    // Still getting its ticket: there's nothing to close, and nothing will be opened.
    else this.end(code, reason)
  }

  private async dial() {
    let address: string
    const ms = stopwatch()
    let ticketMs = 0
    let protocols: string[] = []
    try {
      const query = new URLSearchParams(this.target.query)
      const plugin = /^\/api\/plugins\/([^/]+)\//.exec(this.target.path)?.[1]
      if (this.target.needsTicket && plugin) protocols = await pluginProtocols(this.session, plugin)
      if (this.target.needsTicket && protocols.length === 0) query.set('ticket', await this.session.ticket())
      ticketMs = ms()
      address = await this.session.socketURL(this.target.path, query)
    } catch (error) {
      const signedOut = error instanceof GatewayError && error.status === 401
      watch('dial.failed', { ms: ms(), step: 'ticket', signed_out: signedOut })
      return this.end(signedOut ? 4401 : 4502, error instanceof Error ? error.message : 'gateway unreachable')
    }
    if (this.closed) return
    // React Native's own third argument, which the web's types don't have.
    const isTailnet = goesThrough(address)
    const Dialled = (isTailnet ? TailnetSocket : WebSocket) as unknown as new (url: string, protocols: string[], options: { headers: Record<string, string> }) => WebSocket
    const socket = new Dialled(address, protocols, { headers })
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    let opened = false
    socket.addEventListener('open', () => {
      opened = true
      if (this.target.path === '/api/ws') watch('dial.open', { ms: ms(), ticket_ms: ticketMs, tailscale: isTailnet })
      this.tell('open', {})
    })
    socket.addEventListener('message', (event) => this.tell('message', { data: event.data }))
    socket.addEventListener('close', ({ code, reason }) => {
      if (!opened) watch('dial.failed', { ms: ms(), step: 'socket', code: code ?? null })
      const refused = opened ? null : /response code\D*(\d{3})/i.exec(reason ?? '')?.[1]
      if (refused) this.end(refused === '401' || refused === '403' ? 4401 : 4502, `gateway answered ${refused}`)
      else if (code === undefined || code === 1006 || code === 1001) this.end(4502, 'gateway unreachable')
      else this.end(code, reason ?? '')
    })
  }

  private end(code: number, reason: string) {
    if (this.closed) return
    this.closed = true
    this.tell('close', { code, reason })
  }

  private tell(kind: Kind, event: Parameters<Handler>[0]) {
    for (const [handler, once] of [...this.handlers[kind]]) {
      if (once) this.handlers[kind].delete(handler)
      handler(event)
    }
  }
}
