/**
 * The gateway's HTTP API through our server's relay, for the model: JSON in and out, and a failure
 * that keeps the status and the gateway's own answer, which callers read (a 409 that says
 * `revision_conflict`, a 404 that says the route isn't there).
 */
import { ApiFailure, gatewayFetch } from '@/api'
import { errorWords } from '@/gateway/errors'

export class GatewayHTTPFailure extends ApiFailure {
  constructor(
    status: number,
    message: string,
    /** The gateway's answer, parsed when it was JSON. */
    readonly body: unknown
  ) {
    // Our server's own refusals name themselves (`unreachable`, `sign_in_required`…); the gateway's don't.
    const own = (body as { error?: unknown } | null)?.error
    super(status, typeof own === 'string' ? own : status === 401 ? 'sign_in_required' : 'gateway', message)
  }

  /** Whether the answer names `code` anywhere (FastAPI puts it in `detail`, as text or inside an object). */
  says(code: string): boolean {
    return JSON.stringify(this.body ?? '').includes(code)
  }
}

/** Calls the gateway's HTTP API and reads its JSON, keeping the answer of a failure. */
export type GatewayHTTP = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>

export function gatewayHTTP(gatewayId: string): GatewayHTTP {
  return async <T>(path: string, init: { method?: string; body?: unknown } = {}) => {
    let response: Response
    try {
      response = await gatewayFetch(gatewayId, path, {
        method: init.method ?? 'GET',
        headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
        body: init.body === undefined ? undefined : JSON.stringify(init.body)
      })
    } catch {
      throw new ApiFailure(0, 'offline', errorWords.serverUnreachable)
    }
    let text: string
    try {
      text = await response.text()
    } catch {
      // It began to answer, so our server is there: the rest got lost on the way.
      throw new ApiFailure(0, 'offline', errorWords.disconnected)
    }
    let body: unknown
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = text
    }
    if (!response.ok) {
      const detail = (body as { message?: unknown; detail?: unknown } | null)?.message ?? (body as { detail?: unknown } | null)?.detail
      const message = typeof detail === 'string' && detail ? `${detail} (HTTP ${response.status})` : `The gateway answered HTTP ${response.status}.`
      throw new GatewayHTTPFailure(response.status, message, body)
    }
    return body as T
  }
}
