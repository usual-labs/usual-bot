/**
 * The gateway's other sockets (a Bot's speech, its screen, its browser), dialled by the phone. The
 * shared code names them by our server's address for them (`relayPath`), which this reads.
 */
import type { SocketFactory, SocketLike } from '@/model/screen/socket'
import { stopwatch, watch } from '@/model/watch/watch'
import { session } from './api'
import { GatewaySocket } from './GatewaySocket'

class PhoneSocket implements SocketLike {
  onopen: SocketLike['onopen'] = null
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  private readonly socket: GatewaySocket

  constructor(gatewayId: string, path: string, query: URLSearchParams, needsTicket: boolean) {
    const kind = path.replace(/^\/api\//, '').replace(/[^a-z/_-].*$/i, '')
    const ms = stopwatch()
    let [received, bytes, sent] = [0, 0, 0]
    this.socket = new GatewaySocket(session(gatewayId), { path, query, needsTicket })
    this.sending = (size) => (sent += size)
    this.socket.addEventListener('open', () => {
      watch('socket.open', { kind, ms: ms() })
      this.onopen?.({} as Event)
    })
    this.socket.addEventListener('message', ({ data }) => {
      if (received++ === 0) watch('socket.first', { kind, ms: ms() })
      bytes += typeof data === 'string' ? data.length : ((data as ArrayBuffer).byteLength ?? 0)
      this.onmessage?.({ data } as MessageEvent)
    })
    this.socket.addEventListener('close', ({ code, reason }) => {
      watch('socket.closed', { kind, ms: ms(), code, received, kb: Math.round(bytes / 1024), sent_kb: Math.round(sent / 1024) })
      this.onclose?.({ code, reason } as CloseEvent)
    })
  }
  private readonly sending: (size: number) => void

  /** Always `arraybuffer`: the phone has no use for a `Blob`. */
  get binaryType(): BinaryType {
    return 'arraybuffer'
  }
  set binaryType(_type: BinaryType) {}

  get readyState() {
    return this.socket.readyState
  }

  send(data: string | ArrayBufferLike | ArrayBufferView | Blob) {
    this.sending(typeof data === 'string' ? data.length : ((data as ArrayBufferView).byteLength ?? 0))
    this.socket.send(data as string)
  }

  close(code?: number, reason?: string) {
    this.socket.close(code, reason)
  }

  addEventListener(_type: 'close', listener: (event: CloseEvent) => void) {
    this.socket.addEventListener('close', ({ code, reason }) => listener({ code, reason } as CloseEvent))
  }
}

/** Which gateway and which of its sockets the shared code means. */
export function targetOf(address: string): { gatewayId: string; path: string; query: URLSearchParams; needsTicket: boolean } {
  const [, gatewayId = '', search = ''] = /^\/api\/gateways\/([^/]+)\/socket\?(.*)$/.exec(address) ?? []
  const query = new URLSearchParams(search)
  const path = query.get('path') ?? ''
  const needsTicket = query.get('auth') === 'ticket'
  const own = new URLSearchParams()
  query.forEach((value, key) => {
    if (key !== 'path' && key !== 'auth') own.append(key, value)
  })
  return { gatewayId: decodeURIComponent(gatewayId), path, query: own, needsTicket }
}

export const openPhoneSocket: SocketFactory = (address) => {
  const { gatewayId, path, query, needsTicket } = targetOf(address)
  return new PhoneSocket(gatewayId, path, query, needsTicket)
}
