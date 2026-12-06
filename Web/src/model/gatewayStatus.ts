/**
 * Port of HermesKit/Gateway/GatewayStatus.swift and AppModel.loadGatewayDetails.
 *
 * The public `GET /api/status` readout: what a client needs to pick a sign-in flow (our server
 * reads it for that), plus the version and overall health the Machine page and Settings show.
 */
import { api } from '@/api'
import type { GatewayHTTP } from '@/gateway/http'

export interface GatewayStatus {
  version?: string
  authRequired: boolean
  authFlows: string[]
  /** `ok`, or `degraded` when some component (a platform, the scheduler) is unhealthy. */
  overall?: string
}

export function parseGatewayStatus(body: unknown): GatewayStatus {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  return {
    version: typeof value.version === 'string' ? value.version : undefined,
    authRequired: value.auth_required === true,
    authFlows: Array.isArray(value.auth_flows) ? value.auth_flows.filter((flow): flow is string => typeof flow === 'string') : [],
    overall: typeof value.overall === 'string' ? value.overall : undefined
  }
}

/** System browser + loopback redirect + PKCE (RFC 8252), the flow apps sign in with. */
export function supportsNativeSignIn(status: GatewayStatus): boolean {
  return status.authFlows.includes('native_pkce')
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
