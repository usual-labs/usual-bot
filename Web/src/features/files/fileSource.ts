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
  /**
   * The file's bytes, when this browser has them (a room's file). Never an object URL to fetch:
   * the page's `connect-src` refuses `blob:`, which read as "Not connected".
   */
  data?: Blob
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
  if (file.data) return file.data.type === type ? file.data : new Blob([file.data], { type })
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
  if (!file.path) throw new FileProblem('This file isn’t on the gateway.')
  let response: Response
  try {
    response = await gatewayFetch(options.gatewayId, downloadPath(file.path, options.profile, options.sessionId), { signal: options.signal })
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
  if (response.status === 404) return 'The file isn’t on the gateway anymore, or this Bot can’t see it.'
  if (response.status === 401 || response.status === 403) return 'The gateway didn’t let Usual Bot read this file. Sign in again, then try again.'
  return detail ? `The gateway couldn’t send the file: ${detail}` : `The gateway couldn’t send the file (it answered ${response.status}).`
}
