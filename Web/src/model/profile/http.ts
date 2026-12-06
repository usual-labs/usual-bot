/**
 * What the profile's lists share about calling the gateway: escaping a path part the way the Apple
 * apps do (RFC 3986's unreserved characters only), the gateway's own reason for a refusal, and the
 * error that says there's no gateway to ask.
 */
import { describeError, errorWords } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import type { GatewayHTTP } from '@/gateway/http'
import type { RPC } from '@/gateway/rpc'

/** Letters, digits and `-._~` stay; everything else is percent-encoded (`CharacterSet.urlUnreservedCharacters`). */
export function escapePart(component: string): string {
  return encodeURIComponent(component).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
}

/** `/api/…?profile=<profile>`, the way every call about a Bot names it. */
export function profilePath(route: string, profile: string, query = ''): string {
  return `${route}?profile=${escapePart(profile)}${query}`
}

/** Not signed in, or not connected yet: nothing to ask. Lists treat it as "not now", never as a failure to show. */
export class Disconnected extends Error {
  constructor() {
    super(errorWords.notConnected)
  }
}

export type HTTPSource = () => GatewayHTTP | null
export type RPCSource = () => RPC | null

export function requireHTTP(source: HTTPSource): GatewayHTTP {
  const http = source()
  if (!http) throw new Disconnected()
  return http
}

export function requireRPC(source: RPCSource): RPC {
  const rpc = source()
  if (!rpc) throw new Disconnected()
  return rpc
}

/** The gateway's `detail` or `message`, as it wrote it. */
export function gatewayDetail(error: unknown): string | null {
  if (!(error instanceof GatewayHTTPFailure)) return null
  const body = error.body
  if (typeof body === 'string' && body.trim() !== '') return body
  if (!body || typeof body !== 'object') return null
  const { detail, message } = body as { detail?: unknown; message?: unknown }
  if (typeof detail === 'string' && detail !== '') return detail
  if (typeof message === 'string' && message !== '') return message
  return null
}

/**
 * An error in words for the routine and app screens: the gateway's own reason when it gives one for
 * a 4xx, such as how to write a schedule, without the status code.
 */
export function gatewayReason(error: unknown): string {
  if (error instanceof GatewayHTTPFailure && error.status >= 400 && error.status < 500) {
    const detail = gatewayDetail(error)
    if (detail) return detail
  }
  return describeError(error)
}

/** Whether the gateway answered `status` (a 404 for a route it doesn't have, a 409 for a clash). */
export function isStatus(error: unknown, ...statuses: number[]): boolean {
  return error instanceof GatewayHTTPFailure && statuses.includes(error.status)
}
