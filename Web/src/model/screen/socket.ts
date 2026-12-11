/**
 * Port of HermesKit/Screen/RFBClient.swift's `ScreenSocket`: a gateway socket other than the
 * JSON-RPC one (a Bot's terminal, its screen, its browser feed, the speech streams). Browsers
 * can't open them on the gateway, so each goes through our server's relay,
 * `/api/gateways/:id/socket?path=<gateway path>&auth=ticket|none` (server/node.ts): `ticket` has
 * the server add a fresh single-use ws-ticket, `none` passes the query's own (a screen's
 * `display_ticket`).
 */
import { socketURL } from '@/api'

/** What the model needs of a WebSocket: a real one in the page, a script in tests. */
export interface SocketLike {
  binaryType: BinaryType
  readonly readyState: number
  send(data: string | ArrayBufferLike | ArrayBufferView | Blob): void
  close(code?: number, reason?: string): void
  onopen: ((event: Event) => void) | null
  onmessage: ((event: MessageEvent) => void) | null
  onclose: ((event: CloseEvent) => void) | null
  onerror: ((event: Event) => void) | null
  /** For the close code even when a library (noVNC) takes `onclose` for itself. */
  addEventListener(type: 'close', listener: (event: CloseEvent) => void): void
}

/** Opens a socket at a same-origin path under our server. */
export type SocketFactory = (path: string) => SocketLike

export interface RelayTarget {
  /** The gateway's own path, under `/api/`. */
  path: string
  /** `ticket`: our server adds a fresh ws-ticket. `none`: the query carries its own. */
  auth: 'ticket' | 'none'
  query?: Record<string, string | number | null | undefined>
}

/** Our server's address for a gateway socket. */
export function relayPath(gatewayId: string, target: RelayTarget): string {
  const query = new URLSearchParams({ path: target.path, auth: target.auth })
  for (const [key, value] of Object.entries(target.query ?? {})) {
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value))
  }
  return `/api/gateways/${encodeURIComponent(gatewayId)}/socket?${query}`
}

/** A real socket, binary as `ArrayBuffer`. */
export const openBrowserSocket: SocketFactory = (path) => {
  const socket = new WebSocket(socketURL(path))
  socket.binaryType = 'arraybuffer'
  return socket
}

/**
 * The relay's close codes, as the Swift sockets' `ScreenSocketClosed.code`: the gateway's own pass
 * through (4000 someone else took control, 4001 the screen stopped, 4404, 4409…). A refused ticket
 * or credential becomes 4401 ("gateway answered 401/403" on the upgrade) and one our server couldn't
 * dial 4502. The plugin's routes close before accepting, which the gateway answers with a 403, so
 * their 4404 and 4409 arrive as 4401 too: the status routes say those first.
 */
export const RelayClose = {
  normal: 1000,
  /** The browser lost our server. */
  abnormal: 1006,
  signedOut: 4401,
  unreachable: 4502
} as const

/** A message's bytes, whether it came as text or binary. */
export function messageBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if (typeof data === 'string') return new TextEncoder().encode(data)
  return null
}

/** Whether the page can use the microphone and WebCrypto: https, or localhost. */
export function isSecurePage(): boolean {
  return typeof window === 'undefined' || window.isSecureContext !== false
}
