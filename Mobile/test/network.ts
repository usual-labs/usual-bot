/** Puts a `FakeGateway` where the phone's network is: `fetch` and `WebSocket` reach it, and nothing else. */
import type { FakeGateway } from './fakeGateway'

type Told = { data?: string | ArrayBuffer; code?: number; reason?: string }

export function installGateway(gateway: FakeGateway) {
  const dialled: Array<{ url: string; origin: string | undefined; protocols?: string[] }> = []
  let current: Socket | null = null

  class Socket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSED = 3
    readyState = 0
    private readonly listeners = new Map<string, Array<(event: Told) => void>>()
    private hear: ((frame: Record<string, unknown>) => void) | null = null

    constructor(url: string, protocols: string[], options?: { headers?: Record<string, string> }) {
      dialled.push({ url, origin: options?.headers?.Origin, ...(protocols.length > 0 && { protocols }) })
      current = this
      setTimeout(() => {
        if (!gateway.isUp) return this.drop()
        // As iOS tells an upgrade that was refused.
        if (gateway.refuses(new URL(url), protocols)) return this.drop('Received bad response code from server: 403.')
        this.readyState = 1
        if (url.includes('/api/plugins/')) return this.watchPage()
        this.hear = gateway.connect((frame) => setTimeout(() => this.tell('message', { data: JSON.stringify(frame) }), 0))
        this.tell('open', {})
      }, 0)
    }

    addEventListener(kind: string, listener: (event: Told) => void) {
      this.listeners.set(kind, [...(this.listeners.get(kind) ?? []), listener])
    }

    send(text: string) {
      if (!this.isDead) this.hear?.(JSON.parse(text))
    }

    /** Its other end is gone and nothing says so, as after a long sleep. */
    isDead = false

    close(code = 1000, reason = '') {
      if (this.readyState === 3) return
      this.readyState = 3
      this.tell('close', { code, reason })
    }

    /** As iOS tells a lost connection: an error, then a close without the gateway's own code. */
    drop(reason = 'The network connection was lost.') {
      if (this.readyState === 3) return
      this.readyState = 3
      this.tell('error', {})
      this.tell('close', { code: 1006, reason })
    }

    /** A Bot's browser: the page it's on, then a picture of it. */
    private watchPage() {
      this.tell('open', {})
      this.tell('message', { data: JSON.stringify({ type: 'tab', url: 'https://example.com/', title: 'Example' }) })
      this.tell('message', { data: new Uint8Array([0xff, 0xd8, 0xff]).buffer })
    }

    private tell(kind: string, event: Told) {
      for (const listener of this.listeners.get(kind) ?? []) listener(event)
    }
  }

  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    if (!gateway.isUp) throw new TypeError('Network request failed')
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((value, name) => (headers[name] = value))
    const answer = gateway.http(init.method ?? 'GET', new URL(input), headers, init.body as string)
    const told = new Headers()
    // iOS gives several cookies as one header.
    for (const [name, value] of Object.entries(answer.headers)) told.set(name, Array.isArray(value) ? value.join(', ') : value)
    return new Response(answer.body, { status: answer.status, headers: told })
  }) as typeof fetch
  globalThis.WebSocket = Socket as unknown as typeof WebSocket

  return { dialled, drop: () => current?.drop(), dieUnheard: () => current && (current.isDead = true) }
}
