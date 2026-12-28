/**
 * Built-in Tailscale: the app is a device on your tailnet by itself, so a gateway there answers with
 * the Tailscale app off. While it's on, what goes to a tailnet address goes through it
 * (`globals.ts` for requests, `GatewaySocket.ts` for sockets); the rest takes the phone's network.
 */
import * as WebBrowser from 'expo-web-browser'
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native, type SocketEvent, type TailnetState } from '../../modules/tailnet'
import { bytesOf } from './base64'
import { page } from './page'

const key = 'tailscale'

class BuiltInTailscale extends Observable {
  isOn = false
  state: TailnetState = { kind: 'stopped' }
  problem: string | null = null
  /** Something that has to go on with the app away, such as a call: iOS lets it run then. */
  staysOn: () => boolean = () => false
  private since = stopwatch()
  private showsPage = false
  /** What goes on with the app off screen: the time after you leave, an upload, what iOS woke it for. */
  private underWay = 0

  /** Called once, by the app's start. */
  listen() {
    this.isOn = native !== null && local.get(key) === 'on'
    native?.addListener('onState', (state) => this.became(state))
    native?.addListener('onNeighbours', ({ ms, found }) => watch('tailscale.peers', { ms, found }))
    // Once everything else has heard that you left, and said what goes on.
    page.onVisibility(() => void Promise.resolve().then(() => this.rest()))
  }

  /**
   * iOS cuts a sleeping app's sockets, and the node never gets over it: off screen it runs only for
   * what's under way, and nothing starts it again meanwhile, such as a connection that tries again.
   */
  get mayRun() {
    return page.isVisible || this.underWay > 0 || this.staysOn()
  }

  /** Something goes on with the app off screen; what comes back says it's over. */
  hold(): () => void {
    this.underWay++
    return () => {
      this.underWay--
      this.rest()
    }
  }

  /** Stops it if nothing needs it. Swift keeps the app awake until it has closed. */
  rest() {
    if (this.isOn && !this.mayRun) void native?.suspend()
  }

  get isAvailable() {
    return native !== null
  }

  setOn(isOn: boolean) {
    this.isOn = isOn
    this.problem = null
    local.set(key, isOn ? 'on' : null)
    watch('tailscale.switch', { on: isOn })
    this.changed()
    if (isOn) this.start()
    else void native?.stop()
  }

  start() {
    native?.start().catch((error: unknown) => {
      watch('problem.tailscale', { words: safeWords(error) })
      this.problem = 'Tailscale couldn’t start. Turn it off and on again.'
      this.changed()
    })
  }

  signIn() {
    if (this.state.kind !== 'needsLogin') return
    this.showsPage = true
    void WebBrowser.openBrowserAsync(this.state.page).finally(() => (this.showsPage = false))
  }

  async signOut() {
    try {
      await native?.signOut()
      this.setOn(false)
    } catch (error) {
      watch('problem.tailscale', { words: safeWords(error) })
      this.problem = 'Couldn’t sign out of Tailscale. It has to be connected for that.'
      this.changed()
    }
  }

  private became(state: TailnetState) {
    watch('tailscale.state', { now: state.kind, before: this.state.kind, ms: this.since() })
    if (state.kind === 'failed') watch('problem.tailscale', { words: safeWords(state.reason) })
    this.since = stopwatch()
    this.state = state
    if (state.kind === 'running') {
      this.problem = null
      if (this.showsPage) void WebBrowser.dismissBrowser()
    }
    this.changed()
  }
}

export const tailscale = new BuiltInTailscale()

/** An address only a tailnet has: its numbers, its names, or a machine's bare name. */
export function isTailnetHost(host: string): boolean {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase()
  const [, first, second] = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(name) ?? []
  if (first !== undefined) return first === '100' && Number(second) >= 64 && Number(second) <= 127
  if (name.startsWith('fd7a:115c:a1e0:') || name.endsWith('.ts.net')) return true
  return !name.includes('.') && !name.includes(':') && name !== 'localhost'
}

const hostOf = (url: string) => /^[a-z]+:\/\/(?:[^/@]*@)?(\[[^\]]+\]|[^/:?#]+)/i.exec(url)?.[1] ?? ''

/** Whether `url` goes through it now. */
export const goesThrough = (url: string) => tailscale.isOn && native !== null && isTailnetHost(hostOf(url))

const asleep = 'The built-in Tailscale rests while the app is off screen.'

/** `fetch`, through the tailnet. */
export async function tailnetFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!tailscale.mayRun) throw new TypeError(asleep)
  const headers: Record<string, string> = {}
  new Headers(init.headers).forEach((value, name) => (headers[name] = value))
  const { body } = init
  const bytes = body == null ? null : typeof body === 'string' ? new TextEncoder().encode(body) : body instanceof Uint8Array ? body : body instanceof ArrayBuffer ? new Uint8Array(body) : undefined
  if (bytes === undefined) throw new TypeError('This can’t go through the built-in Tailscale.')
  const asked = native!.request(url, init.method ?? 'GET', headers, bytes, init.redirect !== 'manual')
  const answer = await (init.signal ? Promise.race([asked, aborted(init.signal)]) : asked)
  const given = bytesOf(answer.body)
  const isText = /json|text|xml|javascript/.test(answer.headers['content-type'] ?? 'text')
  const isEmpty = answer.status === 204 || answer.status === 304
  return new Response(isEmpty ? null : isText ? new TextDecoder().decode(given) : (given.buffer as ArrayBuffer), { status: answer.status, headers: answer.headers })
}

function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const stop = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop)
  })
}

/** A file on the tailnet, on this phone at `place`. */
export async function tailnetDownload(url: string, headers: Record<string, string>, place: string): Promise<void> {
  if (!tailscale.mayRun) throw new TypeError(asleep)
  const status = await native!.download(url, headers, place)
  if (status < 200 || status >= 300) throw new Error(`The gateway answered ${status}.`)
}

let count = 0

type SocketHandler = (event: { data?: unknown; code?: number; reason?: string }) => void

/** A `WebSocket`, as far as `GatewaySocket` uses one, through the tailnet. */
export class TailnetSocket {
  binaryType = 'arraybuffer'
  readyState = 0
  private readonly id = ++count
  private readonly handlers = new Map<string, SocketHandler[]>()
  private readonly listener = native!.addListener('onSocket', (event) => event.id === this.id && this.heard(event))

  constructor(url: string, protocols: string[], options: { headers: Record<string, string> }) {
    const headers = protocols.length > 0 ? { ...options.headers, 'Sec-WebSocket-Protocol': protocols.join(', ') } : options.headers
    if (tailscale.mayRun) void native!.openSocket(this.id, url, headers)
    else void Promise.resolve().then(() => this.heard({ id: this.id, kind: 'close', code: 1006, reason: asleep }))
  }

  addEventListener(kind: string, handler: SocketHandler) {
    this.handlers.set(kind, [...(this.handlers.get(kind) ?? []), handler])
  }

  send(data: string | ArrayBuffer | ArrayBufferView) {
    if (typeof data === 'string') void native!.sendText(this.id, data)
    else void native!.sendData(this.id, data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength))
  }

  close(code = 1000, reason = '') {
    if (this.readyState > 1) return
    this.readyState = 2
    void native!.closeSocket(this.id, code, reason)
  }

  private heard(event: SocketEvent) {
    if (event.kind === 'open') {
      this.readyState = 1
      this.tell('open', {})
    } else if (event.kind === 'text') this.tell('message', { data: event.data })
    else if (event.kind === 'data') this.tell('message', { data: bytesOf(event.data).buffer })
    else {
      this.readyState = 3
      this.listener.remove()
      this.tell('close', { code: event.code, reason: event.reason })
    }
  }

  private tell(kind: string, event: Parameters<SocketHandler>[0]) {
    for (const handler of this.handlers.get(kind) ?? []) handler(event)
  }
}
