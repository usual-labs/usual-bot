import { type NativeModule, requireOptionalNativeModule } from 'expo'

export type TailnetState =
  | { kind: 'stopped' | 'starting' }
  /** This iPhone isn't in a tailnet yet: `page` is Tailscale's sign-in. */
  | { kind: 'needsLogin'; page: string }
  | { kind: 'running'; name: string; address: string }
  | { kind: 'failed'; reason: string }

export type SocketEvent = { id: number; kind: 'open' } | { id: number; kind: 'text'; data: string } | { id: number; kind: 'data'; data: string } | { id: number; kind: 'close'; code: number; reason: string }

type Events = {
  onState: (state: TailnetState) => void
  onSocket: (event: SocketEvent) => void
  /** How long after it ran it knew another machine, or that it gave up waiting for one. */
  onNeighbours: (heard: { ms: number; found: boolean }) => void
}

declare class BuiltInTailnet extends NativeModule<Events> {
  start(): Promise<void>
  stop(): Promise<void>
  /** For the background, where iOS cuts its sockets; the next request starts it again. Both keep the app awake until it has closed. */
  suspend(): Promise<void>
  /** Takes this device out of the tailnet. */
  signOut(): Promise<void>
  /** `body` comes back as base64. `follows: false` gives a redirect back as the answer. */
  request(url: string, method: string, headers: Record<string, string>, body: Uint8Array | null, follows: boolean): Promise<{ status: number; headers: Record<string, string>; body: string; url: string }>
  /** Straight to a file. The gateway's status; nothing is kept unless it's 2xx. */
  download(url: string, headers: Record<string, string>, place: string): Promise<number>
  openSocket(id: number, url: string, headers: Record<string, string>): Promise<void>
  sendText(id: number, text: string): Promise<void>
  sendData(id: number, data: Uint8Array): Promise<void>
  closeSocket(id: number, code: number, reason: string): Promise<void>
  proxyPages(on: boolean): Promise<void>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<BuiltInTailnet>('BuiltInTailnet')
