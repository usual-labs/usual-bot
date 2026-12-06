/** The media models' fakes: the page's JSON-RPC link and the gateway's HTTP API, nothing else. */
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import type { RPC } from '@/gateway/rpc'

type Answer = (params: Record<string, unknown>) => unknown

export class FakeRPC implements RPC {
  sent: Array<{ method: string; params: Record<string, unknown> }> = []
  answers: Record<string, Answer> = {}

  async request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    this.sent.push({ method, params })
    const answer = this.answers[method]
    if (!answer) throw new Error(`No answer for ${method}`)
    return answer(params) as T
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
  return Object.assign(http, { calls }) as GatewayHTTP & { calls: string[] }
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
