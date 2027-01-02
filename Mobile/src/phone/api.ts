/**
 * Stands in for `@/api`: the same calls, with no server in the middle. The phone signs in to the
 * gateway and calls it by itself, with the server's own code (`Web/server/gateway.ts`), and keeps
 * the sign-in in the Keychain.
 */
import { addCloudMachine } from '@server/cloud'
import { GatewayError, GatewaySession } from '@server/gateway'
import { accountOf, addGateway, removeGateway, renameGateway, saveShared, summaryOf } from '@server/gateways'
import { removeKey, saveKey, savedKeys, score, syncKeys } from '@server/scoring'
import type { AddCloudMachineRequest, AddGatewayRequest, AppInfo, PasswordSignInRequest, SharedSettings } from '@shared/api'
import type { ScoringRequest, ScoringService } from '@shared/scoring'
import { xPostAddress } from '@shared/xPosts'
import { downloadPath } from '@/features/files/fileSource'
import { ApiFailure } from '@/gateway/apiFailure'
import { numbers } from '../pages/made/numbers'
import { deviceLanguage } from './device'
import { KeychainState } from './signIns'
import { goesThrough, tailnetDownload } from './tailnet'
import { Directory, File, Paths } from 'expo-file-system'

export { ApiFailure }

const store = new KeychainState()
const sessions = new Map<string, GatewaySession>()

export function session(id: string): GatewaySession {
  let found = sessions.get(id)
  if (!found) sessions.set(id, (found = new GatewaySession(store, id, session)))
  return found
}

/** A call's failure as the page's code knows it. */
async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof GatewayError) throw new ApiFailure(error.status, error.code, error.message)
    throw new ApiFailure(500, 'internal', `Something went wrong: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export const build = { version: numbers.version, build: Number(numbers.build ?? 0), commit: '' }

export const api = {
  app: () => call(async (): Promise<AppInfo> => ({ build, demo: false, gateways: (await store.read()).gateways.map(summaryOf) })),
  startOverSavedSignIns: async () => ({ ok: true }) as const,
  addGateway: (request: AddGatewayRequest) => call(() => addGateway(store, request)),
  renameGateway: (id: string, name: string) => call(() => renameGateway(store, id, name)),
  removeGateway: (id: string) =>
    call(async () => {
      await removeGateway(store, id)
      sessions.delete(id)
    }),
  providers: (id: string) => call(() => session(id).providers()),
  signIn: (id: string, request: PasswordSignInRequest) =>
    call(async () => {
      await session(id).signInWithPassword(request.provider || 'basic', request.username, request.password)
      return summaryOf(await session(id).saved())
    }),
  startBrowserSignIn: (id: string, provider: string) => call(async () => ({ url: await session(id).startBrowserSignIn(provider) })),
  finishBrowserSignIn: (id: string, url: string) =>
    call(async () => {
      await session(id).finishBrowserSignIn(url)
      return summaryOf(await session(id).saved())
    }),
  signOut: (id: string) => call(() => session(id).signOut()),
  shared: (id: string) => call(async () => (await session(id).saved()).shared ?? {}),
  saveShared: (id: string, settings: SharedSettings) => call(() => saveShared(store, id, settings)),
  account: (id: string) => call(() => accountOf(session(id))),
  addCloudMachine: (homeId: string, request: AddCloudMachineRequest) => call(async () => summaryOf(await addCloudMachine(store, session(homeId), request))),
  /** Scoring a long reply's sentences. The key is in the Keychain with the sign-ins, and this phone asks the service. */
  scoringKeys: () => call(() => savedKeys(store)),
  saveScoringKey: (service: ScoringService, key: string) => call(() => saveKey(store, service, key)),
  removeScoringKey: (service: ScoringService) => call(() => removeKey(store, service)),
  syncScoringKeys: (gatewayId: string, joining: boolean) => call(() => syncKeys(store, session(gatewayId), joining)),
  score: (service: ScoringService, request: ScoringRequest) => call(() => score(store, service, request)),
  /** A post on X. No server of ours is in the middle: this phone asks X. */
  xPost: async (id: string): Promise<unknown> => {
    const answer = await fetch(xPostAddress(id, deviceLanguage().split('-')[0]!.toLowerCase()), { headers: { accept: 'application/json' } })
    if (!answer.ok) throw new ApiFailure(answer.status, 'no_post', 'X didn’t show that post.')
    return answer.json()
  }
}

/** The gateway's own HTTP API. A gateway that can't be reached answers as our server would: 502, with the words. */
export async function gatewayFetch(gatewayId: string, path: string, init?: RequestInit): Promise<Response> {
  try {
    return await session(gatewayId).fetch(path, init)
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error
    return new Response(JSON.stringify({ error: error.code, message: error.message }), { status: error.status, headers: { 'content-type': 'application/json' } })
  }
}

/** Where a picture a message names is, and what lets the phone load it by itself. The phone's picture view can't take the built-in Tailscale, so one from there is a file already. */
export async function pictureSource(gatewayId: string, path: string, profile: string | null, sessionId: string | null) {
  const source = await fileSource(gatewayId, path, profile, sessionId)
  if (!goesThrough(source.uri)) return source
  const folder = new Directory(Paths.cache, 'pictures')
  if (!folder.exists) folder.create()
  const place = new File(folder, `${encodeURIComponent(`${gatewayId} ${profile} ${path}`).slice(-180)}`)
  if (!place.exists) await tailnetDownload(source.uri, source.headers, place.uri)
  return { uri: place.uri, headers: {} }
}

async function fileSource(gatewayId: string, path: string, profile: string | null, sessionId: string | null) {
  const gateway = session(gatewayId)
  const authorization = `Bearer ${await gateway.accessToken()}`
  return { uri: (await gateway.saved()).address + downloadPath(path, profile, sessionId), headers: { authorization } }
}

/** A gateway's file, on this phone at `place`. */
export async function download(gatewayId: string, path: string, profile: string | null, sessionId: string | null, place: File): Promise<File> {
  const { uri, headers } = await fileSource(gatewayId, path, profile, sessionId)
  if (!goesThrough(uri)) return File.downloadFileAsync(uri, place, { headers, idempotent: true })
  await tailnetDownload(uri, headers, place.uri)
  return place
}

/** The page's sockets go through our server; the phone's are `GatewaySocket`. */
export function socketURL(path: string): string {
  return `ws://gateway${path}`
}
