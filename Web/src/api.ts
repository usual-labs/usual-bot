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
import type { ScoringAnswers, ScoringKeys, ScoringRequest, ScoringService } from '@shared/scoring'
import { ApiFailure } from '@/gateway/apiFailure'
import { serverGone } from '@/lib/desktop'

export { ApiFailure }

/** Calls to our own server (never to a gateway directly: it refuses pages). */
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers }
    })
  } catch {
    throw new ApiFailure(0, 'offline', serverGone)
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
  /** The Mac app, when the saved sign-ins couldn't be opened (`AppInfo.locked`). */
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
  /** A post on X, as X's own embeds read it (server/xPosts.ts). */
  xPost: (id: string) => call<unknown>(`/api/x/posts/${id}?lang=${encodeURIComponent(navigator.language.split('-')[0].toLowerCase())}`),
  /** Which services have the person's key for scoring replies, and changing it (server/scoring.ts). */
  scoringKeys: () => call<ScoringKeys>('/api/scoring'),
  saveScoringKey: (service: ScoringService, key: string) => call<ScoringKeys>(`/api/scoring/${service}/key`, { method: 'PUT', ...json({ key }) }),
  removeScoringKey: (service: ScoringService) => call<ScoringKeys>(`/api/scoring/${service}/key`, { method: 'DELETE' }),
  score: (service: ScoringService, request: ScoringRequest) => call<{ answers: ScoringAnswers }>(`/api/scoring/${service}`, { method: 'POST', ...json(request) }),
  /** Makes this device's keys and the gateway's the same. `joining`: the gateway's count. */
  syncScoringKeys: (gatewayId: string, joining: boolean) => call<ScoringKeys>(`/api/gateways/${gatewayId}/scoring-keys/sync`, { method: 'POST', ...json({ joining }) }),
  /** Adds a Hermes Cloud machine that gateway `homeId` lists, signed in with a pass from it. */
  addCloudMachine: (homeId: string, request: AddCloudMachineRequest) =>
    call<GatewaySummary>(`/api/gateways/${homeId}/cloud-machines`, { method: 'POST', ...json(request) })
}

/** The gateway's own HTTP API through our server, which adds the sign-in. `path` starts with /api/. */
export function gatewayFetch(gatewayId: string, path: string, init?: RequestInit): Promise<Response> {
  return fetch(`/api/gateways/${gatewayId}/http${path}`, init)
}

/** A same-origin socket address under our server, `ws:` or `wss:` to match the page. */
export function socketURL(path: string): string {
  const url = new URL(path, window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}
