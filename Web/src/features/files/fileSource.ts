/**
 * Port of the download half of HermesKit/Stores/MediaStore.swift (`localFile(at:profile:)`): a
 * file a chat names, whole, as the Bot sees it, through `GET /api/fs/download` (no size cap). A
 * relative path, such as a file you sent (`attachments/spec.md`), names the Bot Chat's session too:
 * the gateway resolves it in that session's workspace. The demo has no gateway: its files come
 * from `registerDemoFile`, some made in this browser when first asked for.
 */
import { gatewayFetch } from '@/api'
import { errorWords } from '@/gateway/errors'
import { mimeType } from '@/features/files/fileKind'

export interface ViewedFile {
  name: string
  path?: string
  url?: string
  mime?: string
  size?: number
}

type DemoMaker = () => Promise<Blob | null>
const demoFiles = new Map<string, DemoMaker>()
const madeDemoFiles = new Map<string, Promise<Blob | null>>()

/** A demo file at `path`, made when first asked for. */
export function registerDemoFile(path: string, make: DemoMaker) {
  demoFiles.set(path, make)
}

export class FileProblem extends Error {}

/** The download route's query, as MediaStore's `query(_:profile:)`. */
export function downloadPath(path: string, profile: string | null, sessionId: string | null): string {
  const query = new URLSearchParams({ path })
  if (profile) query.set('profile', profile)
  const relative = !path.startsWith('/') && !path.startsWith('~') && !path.toLowerCase().startsWith('file:')
  if (relative && sessionId) query.set('session_id', sessionId)
  return `/api/fs/download?${query}`
}

/** The file's bytes, typed by its name so the browser shows it rather than offers to save it. */
export async function loadFile(options: { gatewayId: string; file: ViewedFile; profile: string | null; sessionId: string | null; isDemo: boolean; signal?: AbortSignal }): Promise<Blob> {
  const { file } = options
  const type = mimeType(file.name, file.mime)
  if (file.path && options.isDemo) {
    const make = demoFiles.get(file.path)
    if (!make) throw new FileProblem('This file isn’t in the demo.')
    let made = madeDemoFiles.get(file.path)
    if (!made) {
      made = make()
      madeDemoFiles.set(file.path, made)
    }
    const blob = await made
    if (!blob) {
      madeDemoFiles.delete(file.path)
      throw new FileProblem('This browser couldn’t make the demo’s file.')
    }
    return blob.type === type ? blob : new Blob([blob], { type })
  }
  let response: Response
  try {
    response = file.path
      ? await gatewayFetch(options.gatewayId, downloadPath(file.path, options.profile, options.sessionId), { signal: options.signal })
      : await fetch(file.url ?? '', { signal: options.signal })
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error
    throw new FileProblem(errorWords.notConnected)
  }
  if (!response.ok) throw new FileProblem(await failureWords(response))
  const blob = await response.blob()
  return new Blob([blob], { type })
}

async function failureWords(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { detail?: unknown; message?: unknown } | null
  const detail = typeof body?.detail === 'string' ? body.detail : typeof body?.message === 'string' ? body.message : ''
  return refusalWords(response.status, detail)
}

/** What a file's refusal says, from the gateway's status and its own words. */
export function refusalWords(status: number, detail = ''): string {
  if (status === 404) return 'The file isn’t on the gateway anymore, or this Bot can’t see it.'
  if (status === 401 || status === 403) return 'The gateway didn’t let Usual Bot read this file. Sign in again, then try again.'
  return detail ? `The gateway couldn’t send the file: ${detail}` : `The gateway couldn’t send the file (it answered ${status}).`
}
