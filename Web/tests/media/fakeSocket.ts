/** A scripted WebSocket for the media models: records what's sent, and plays the gateway's side. */
import type { SocketLike } from '@/model/screen/socket'

export class FakeSocket implements SocketLike {
  binaryType: BinaryType = 'blob'
  readyState = 0
  sent: Array<string | Uint8Array> = []
  closedWith: number | null = null
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  private closeListeners: Array<(event: CloseEvent) => void> = []

  constructor(readonly path: string) {}

  send(data: string | ArrayBufferLike | ArrayBufferView | Blob) {
    if (typeof data === 'string') this.sent.push(data)
    else if (ArrayBuffer.isView(data)) this.sent.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice())
    else if (data instanceof ArrayBuffer) this.sent.push(new Uint8Array(data))
  }

  close(code = 1000) {
    if (this.readyState === 3) return
    this.closedWith = code
    this.readyState = 3
  }

  addEventListener(_type: 'close', listener: (event: CloseEvent) => void) {
    this.closeListeners.push(listener)
  }

  // The gateway's side.

  open() {
    this.readyState = 1
    this.onopen?.(new Event('open'))
  }

  receive(data: string | Uint8Array) {
    const payload = typeof data === 'string' ? data : data.slice().buffer
    this.onmessage?.({ data: payload } as MessageEvent)
  }

  closeFromServer(code: number, reason = '') {
    this.readyState = 3
    const event = { code, reason } as CloseEvent
    this.onclose?.(event)
    for (const listener of this.closeListeners) listener(event)
  }

  /** The query the socket was opened with. */
  get query(): URLSearchParams {
    return new URLSearchParams(this.path.split('?')[1] ?? '')
  }
}

/** A factory that keeps every socket it made. */
export function socketFactory() {
  const sockets: FakeSocket[] = []
  const make = (path: string) => {
    const socket = new FakeSocket(path)
    sockets.push(socket)
    return socket
  }
  return Object.defineProperties(make, {
    sockets: { value: sockets },
    last: { get: () => sockets[sockets.length - 1]! }
  }) as typeof make & { sockets: FakeSocket[]; last: FakeSocket }
}
