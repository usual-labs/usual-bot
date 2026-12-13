import type {
  AccountInfo,
  AddCloudMachineRequest,
  AddGatewayRequest,
  ApiError,
  AppInfo,
  GatewaySummary,
  PasswordSignInRequest,
  SharedSettings,
  SignInProvider
} from '@shared/api'
import { isDesktop, serverGone } from '@/lib/desktop'

/** Calls to our own server (never to a gateway directly: browsers can't, see docs/agents/web.md). */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers }
    })
  } catch {
    throw new ApiFailure(0, 'offline', isDesktop ? serverGone : 'Can’t reach the Usual Bot server. Check your connection.')
  }
  if (response.status === 204) return undefined as T
  const body = (await response.json().catch(() => null)) as (T & Partial<ApiError>) | null
  if (!response.ok) {
    throw new ApiFailure(response.status, body?.error ?? 'failed', body?.message ?? `The server answered ${response.status}.`)
  }
  return body as T
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) })

export const api = {
  app: () => call<AppInfo>('/api/app'),
  /** Usual Bot Desktop, when the saved sign-ins couldn't be opened (`AppInfo.locked`). */
  startOverSavedSignIns: () => call<{ ok: true }>('/api/saved-sign-ins/start-over', { method: 'POST' }),
  addGateway: (request: AddGatewayRequest) => call<GatewaySummary>('/api/gateways', { method: 'POST', ...json(request) }),
  renameGateway: (id: string, name: string) => call<GatewaySummary>(`/api/gateways/${id}`, { method: 'PATCH', ...json({ name }) }),
  removeGateway: (id: string) => call<void>(`/api/gateways/${id}`, { method: 'DELETE' }),
  providers: (id: string) => call<SignInProvider[]>(`/api/gateways/${id}/providers`),
  signIn: (id: string, request: PasswordSignInRequest) =>
    call<GatewaySummary>(`/api/gateways/${id}/sign-in`, { method: 'POST', ...json(request) }),
  startBrowserSignIn: (id: string, provider: string) =>
    call<{ url: string }>(`/api/gateways/${id}/sign-in/browser`, { method: 'POST', ...json({ provider }) }),
  finishBrowserSignIn: (id: string, url: string) =>
    call<GatewaySummary>(`/api/gateways/${id}/sign-in/finish`, { method: 'POST', ...json({ url }) }),
  signOut: (id: string) => call<void>(`/api/gateways/${id}/sign-out`, { method: 'POST' }),
  shared: (id: string) => call<SharedSettings>(`/api/gateways/${id}/shared`),
  saveShared: (id: string, settings: SharedSettings) =>
    call<void>(`/api/gateways/${id}/shared`, { method: 'PUT', ...json(settings) }),
  account: (id: string) => call<AccountInfo>(`/api/gateways/${id}/account`),
  /** Adds a Hermes Cloud machine that gateway `homeId` lists, signed in with a pass from it. */
  addCloudMachine: (homeId: string, request: AddCloudMachineRequest) =>
    call<GatewaySummary>(`/api/gateways/${homeId}/cloud-machines`, { method: 'POST', ...json(request) })
}

/** The gateway's own HTTP API through our server, which adds the sign-in. `path` starts with /api/. */
export function gatewayFetch(gatewayId: string, path: string, init?: RequestInit): Promise<Response> {
  return fetch(`/api/gateways/${gatewayId}/http${path}`, init)
}

export async function gatewayJSON<T>(gatewayId: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await gatewayFetch(gatewayId, path, {
    ...init,
    headers: { ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...init.headers }
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = (body as { message?: string; detail?: string } | null)?.message ?? (body as { detail?: string } | null)?.detail
    throw new ApiFailure(response.status, 'gateway', detail ?? `The gateway answered ${response.status}.`)
  }
  return body as T
}

/** A same-origin socket address under our server, `ws:` or `wss:` to match the page. */
export function socketURL(path: string): string {
  const url = new URL(path, window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}
