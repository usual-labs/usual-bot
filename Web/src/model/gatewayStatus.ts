/**
 * The public `GET /api/status` readout: the version and overall health the Machine page and Settings
 * show. Which ways to sign in it offers, the small server reads for itself.
 */
import { api } from '@/api'
import type { GatewayHTTP } from '@/gateway/http'

export interface GatewayStatus {
  version?: string
  /** `ok`, or `degraded` when some component (a platform, the scheduler) is unhealthy. */
  overall?: string
}

export function parseGatewayStatus(body: unknown): GatewayStatus {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  return {
    version: typeof value.version === 'string' ? value.version : undefined,
    overall: typeof value.overall === 'string' ? value.overall : undefined
  }
}

/** What the Machine page and Settings › Connection show about the gateway. Parts it doesn't answer stay empty. */
export interface GatewayDetails {
  version?: string
  /** Absent when the gateway didn't say. */
  isHealthy?: boolean
  /** Who you're signed in as: a name or email from the gateway's identity provider. */
  account?: string
}

export async function loadGatewayDetails(gatewayId: string, http: GatewayHTTP): Promise<GatewayDetails> {
  const [status, account] = await Promise.all([
    http<unknown>('/api/status').then(parseGatewayStatus, () => null),
    api.account(gatewayId).catch(() => null)
  ])
  return {
    version: status?.version,
    isHealthy: status?.overall === undefined ? undefined : status.overall === 'ok',
    account: account?.displayName ?? account?.email
  }
}
