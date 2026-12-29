/** Fakes for the model's tests: a link, the gateway's HTTP API, our server's settings and a chat. */
import type { SharedSettings } from '@shared/api'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { ServerRequest, ServerRequestHandler } from '@vendor/hermes/json-rpc-channel'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import type { Link, LinkStatus } from '@/gateway/link'
import { ChatThread } from '@/model/chat/ChatThread'
import type { ReadableItem } from '@/model/chat/readState'
import type { SidebarSummary } from '@/model/chat/sidebarSummary'
import { emptySummary } from '@/model/chat/sidebarSummary'
import type { SharedStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

type Answer = (params: Record<string, unknown>) => unknown

export class FakeLink extends Observable implements Link {
  status: LinkStatus = 'connecting'
  problem: string | null = null
  offlineSince: number | null = Date.now()
  hasNetwork = true
  reportsActivity = true
  started = false
  sent: Array<{ method: string; params: Record<string, unknown> }> = []
  answers: Record<string, Answer> = {}
  private events = new Set<(event: GatewayEvent) => void>()
  private requests: ServerRequestHandler[] = []

  constructor(readonly gatewayId = 'gw') {
    super()
  }

  get isOnline() {
    return this.status === 'online'
  }

  start() {
    this.started = true
  }

  stop() {
    this.started = false
    this.set('connecting', null)
  }

  reconnect() {}

  async request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    this.sent.push({ method, params })
    const answer = this.answers[method]
    if (!answer) throw new Error(`No answer for ${method}`)
    return answer(params) as T
  }

  onEvent(handler: (event: GatewayEvent) => void) {
    this.events.add(handler)
    return () => this.events.delete(handler)
  }

  onRequest(handler: ServerRequestHandler) {
    this.requests.push(handler)
    return () => {
      this.requests = this.requests.filter((item) => item !== handler)
    }
  }

  set(status: LinkStatus, problem: string | null) {
    this.status = status
    this.problem = problem
    this.offlineSince = status === 'online' ? null : (this.offlineSince ?? Date.now())
    this.changed()
  }

  emit(event: Partial<GatewayEvent> & { type: string }) {
    for (const handler of this.events) handler(event as GatewayEvent)
  }

  /** Sends a request as the gateway would; returns how it was answered. */
  ask(method: string, params: Record<string, unknown>) {
    const answer: { taken: boolean; declined: string | null; responded: unknown } = { taken: false, declined: null, responded: null }
    const request: ServerRequest = {
      id: 'r1',
      method,
      params,
      respond: (result) => {
        answer.responded = result
      },
      fail: () => undefined,
      decline: (message) => {
        answer.declined = message
      }
    }
    answer.taken = this.requests.some((handler) => handler(request) !== false)
    return answer
  }
}

/** The gateway's HTTP API, answering from `routes` by `METHOD path`; anything else is a 404. */
export function fakeHTTP(routes: Record<string, (body: unknown) => unknown>): GatewayHTTP & { calls: string[] } {
  const calls: string[] = []
  const http = async <T>(path: string, init: { method?: string; body?: unknown } = {}) => {
    const key = `${init.method ?? 'GET'} ${path}`
    calls.push(key)
    const route = routes[key]
    if (!route) throw new GatewayHTTPFailure(404, 'Not found', { detail: 'Not Found' })
    return route(init.body) as T
  }
  return Object.assign(http, { calls })
}

/** Our server's shared settings, kept in memory and shared by every "browser" made from it. */
export function fakeSharedStore(): SharedStore & { kept: Map<string, SharedSettings>; saves: number } {
  const kept = new Map<string, SharedSettings>()
  const store = {
    kept,
    saves: 0,
    async load(id: string) {
      return structuredClone(kept.get(id) ?? {})
    },
    async save(id: string, settings: SharedSettings) {
      store.saves++
      kept.set(id, { ...(kept.get(id) ?? {}), ...structuredClone(settings) })
    }
  }
  return store
}

/** A chat the test drives: opening, a session, a summary and the requests it shows. */
export class TestThread extends ChatThread {
  opens = 0
  opening = false
  applied: GatewayEvent[] = []
  shows: string[] = []
  /** The transcript as read state sees it. */
  items: ReadableItem[] = []

  override readableItems() {
    return this.items
  }

  /** Opening takes until `attach`, as a real chat's does until the gateway answers. */
  override open() {
    if (this.sessionId !== null || this.opening) return
    this.opens++
    this.opening = true
  }

  override get isOpening() {
    return this.opening
  }

  override apply(event: GatewayEvent) {
    this.applied.push(event)
  }

  override receive(request: ServerRequest) {
    if (!this.shows.includes(request.method)) return false
    return true
  }

  attach(sessionId: string) {
    this.sessionId = sessionId
    this.opening = false
    this.phase = 'ready'
    this.context.chatOpened(sessionId)
    this.context.openEnded()
  }

  /** The gateway says no, as for a Bot that's gone. */
  refuse() {
    this.opening = false
    this.phase = 'failed'
    this.context.openEnded()
  }

  summarize(summary: Partial<SidebarSummary>) {
    this.sidebar = { ...emptySummary, ...summary }
    this.sidebarChanged()
  }
}

/** Lets promises and timers queued now run. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A `profiles.list` row. */
export function profile(name: string, fields: Record<string, unknown> = {}) {
  return {
    name,
    description: '',
    display_name: name[0].toUpperCase() + name.slice(1),
    previous_names: [],
    ui_meta_revisions: {},
    ui_meta: {},
    has_avatar: false,
    canonical_session: { id: `chat-${name}`, resolved_id: `chat-${name}`, preview: `Hello from ${name}`, last_active: 1_700_000_000 },
    ...fields
  }
}
