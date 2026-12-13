/**
 * Port of HermesKit/Roster/BotBackup.swift and BotBackups.swift: a Bot saved to one file, and a file
 * restored as a new Bot. The routes, read from Hermes 1.0's and 0.23.6's source
 * (`hermes_cli/web_routers/profiles.py`, `files.py`), not run against a gateway:
 * - `POST /api/profiles/{name}/export/download` (1.0 only) streams the profile as a `.tar.gz`. Hermes
 *   leaves out `.env`, `auth.json` and other sign-ins and scrubs secrets from text files.
 * - `POST /api/profiles/import` (0.23.6 and 1.0) takes a path on the gateway's own disk, so the file
 *   goes up first through `/api/files/upload-stream`. It refuses a name a Bot already has.
 */
import { ApiFailure } from '@/api'
import { errorWords } from '@/gateway/errors'
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { Observable } from '@/model/observable'
import { escapePart } from '@/model/profile/http'
import { botName, botNameProblem } from '@/model/roster/botName'

/** Which of Back Up and Restore the gateway in use has. */
export interface BotBackupSupport {
  canBackUp: boolean
  canRestore: boolean
}

/** The most `/api/files/upload-stream` takes (`_MANAGED_FILE_MAX_BYTES`). */
export const largestBackup = 100 * 1024 * 1024

/** What Restore offers to open: Hermes's backups. */
export const backupFileTypes = '.gz,.tgz,application/gzip,application/x-gzip'

/**
 * "Scout backup 2026-12-09.tar.gz", today where you are. "backup" stays as it is, so
 * `suggestedBackupName` can read the Bot's name back out of it.
 */
export function backupFilename(name: string, date: Date): string {
  const safe = name.split(/[/\\:]/u).join('-').trim()
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return `${safe || 'Bot'} backup ${day}.tar.gz`
}

/**
 * The name a restored Bot starts with, read from its backup's file name: "Scout backup
 * 2026-12-09.tar.gz" → "Scout"; Hermes's own "scout-20261209-101500.tar.gz" and "scout.tar.gz" →
 * "scout". When a Bot has that name, "Scout 2", then "Scout 3".
 */
export function suggestedBackupName(filename: string, taken: Set<string>): string {
  let name = filename
  for (const suffix of ['.tar.gz', '.tgz', '.gz']) {
    if (name.toLowerCase().endsWith(suffix)) {
      name = name.slice(0, -suffix.length)
      break
    }
  }
  const backup = name.toLowerCase().lastIndexOf(' backup')
  if (backup >= 0) name = name.slice(0, backup)
  name = name.replace(/-\d{8}-\d{6}$/u, '').trim()
  if (botName(name).profile === '') name = 'Restored Bot'
  if (!taken.has(botName(name).profile)) return name
  for (let number = 2; number <= 99; number++) {
    if (!taken.has(botName(`${name} ${number}`).profile)) return `${name} ${number}`
  }
  return name
}

/** A gzip file starts with these; anything else is a page the gateway served in its place. */
export const isGzip = (bytes: Uint8Array) => bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b

/** The gateway as Back Up and Restore reach it: JSON calls, and raw ones for files. */
export interface BackupGateway {
  http: GatewayHTTP
  fetch: (path: string, init: RequestInit) => Promise<Response>
}

/**
 * Asks each route something it refuses with a 400 before doing anything: a reserved Bot name, an
 * empty path. A gateway without the route answers 404, or 405 from the Webapp's page fallback.
 * `null` when the gateway couldn't be asked.
 *
 * Only these POSTs can tell: Hermes has no route that reads whether it can back up or restore, and
 * a GET of either path gets the Webapp's page, from any version. So it's asked rarely (`BotBackups`).
 */
export async function backupSupport(gateway: BackupGateway): Promise<BotBackupSupport | null> {
  const answers = async (path: string, body: Record<string, string>) => {
    try {
      await gateway.http(path, { method: 'POST', body })
      return true
    } catch (error) {
      if (!(error instanceof GatewayHTTPFailure)) return null
      if (error.status === 400) return true
      if (error.status === 404 || error.status === 405) return false
      return null
    }
  }
  const [canBackUp, canRestore] = await Promise.all([answers('/api/profiles/sudo/export/download', {}), answers('/api/profiles/import', { archive: '' })])
  if (canBackUp === null || canRestore === null) return null
  return { canBackUp, canRestore }
}

/** A failed raw call as `GatewayHTTP` reports one, the gateway's own words kept. */
async function failure(response: Response): Promise<GatewayHTTPFailure> {
  const text = await response.text().catch(() => '')
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // Not JSON: keep the text.
  }
  const detail = (body as { detail?: unknown } | null)?.detail
  const message = typeof detail === 'string' && detail ? `${detail} (HTTP ${response.status})` : `The gateway answered HTTP ${response.status}.`
  return new GatewayHTTPFailure(response.status, message, body)
}

async function raw(gateway: BackupGateway, path: string, init: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await gateway.fetch(path, init)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiFailure(0, 'offline', errorWords.serverUnreachable)
  }
  if (!response.ok) throw await failure(response)
  return response
}

/** The Bot's backup. Hermes packs it before the first byte, so a large Bot is silent for a while. */
export async function downloadBackup(gateway: BackupGateway, profile: string, signal?: AbortSignal): Promise<Blob> {
  const response = await raw(gateway, `/api/profiles/${escapePart(profile)}/export/download`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    signal
  })
  const file = await response.blob()
  if (!isGzip(new Uint8Array(await file.slice(0, 2).arrayBuffer()))) throw new Error('The gateway sent something that isn’t a backup.')
  return file
}

/** Makes a Bot named `profile` from `archive`, and answers the name Hermes gave it. */
export async function importBackup(gateway: BackupGateway, archive: Blob, profile: string): Promise<string> {
  // The Files page's own folder: home, or the hosted root a container locks it to.
  const { path: folder } = await gateway.http<{ path: string }>('/api/files')
  const separator = folder.includes('\\') && !folder.includes('/') ? '\\' : '/'
  const target = `${folder}${folder.endsWith(separator) ? '' : separator}usual-bot-restore-${crypto.randomUUID()}.tar.gz`
  const form = new FormData()
  form.append('path', target)
  form.append('overwrite', 'false')
  form.append('file', archive, 'backup.tar.gz')
  const written = await raw(gateway, '/api/files/upload-stream', { method: 'POST', body: form })
  const path = ((await written.json().catch(() => null)) as { path?: unknown } | null)?.path
  const uploaded = typeof path === 'string' && path ? path : target
  try {
    const imported = await gateway.http<{ name?: unknown }>('/api/profiles/import', { method: 'POST', body: { archive: uploaded, name: profile } })
    return typeof imported?.name === 'string' && imported.name ? imported.name : profile
  } finally {
    // Hermes has made its own copy by now; one left behind is only clutter.
    await gateway.http('/api/files', { method: 'DELETE', body: { path: uploaded } }).catch(() => undefined)
  }
}

/** Why `typed` can't name a restored Bot, as New Bot says it; `null` when it can. */
export const restoreNameProblem = (typed: string, taken: Set<string>) => botNameProblem(botName(typed), taken)

/** How long the gateway has to answer before it counts as not asked, and the next open asks again. */
const answerWithinMs = 8000

/**
 * Whether the gateway in use can back up and restore Bots, asked of the gateway itself, never read
 * from its version. Asked once per gateway while the app runs, when something about to offer Back Up
 * or Restore opens (the + menu, a profile, New Bot), and again only if that ask failed.
 */
export class BotBackups extends Observable {
  private found: BotBackupSupport | null = null
  private asking: Promise<void> | null = null

  constructor(
    private readonly gateway: () => BackupGateway | null,
    readonly isDemo: boolean,
    private readonly answerWithin = answerWithinMs
  ) {
    super()
  }

  /** Neither, until the gateway has answered. */
  get support(): BotBackupSupport {
    if (this.isDemo) return { canBackUp: true, canRestore: true }
    return this.found ?? { canBackUp: false, canRestore: false }
  }

  check(): Promise<void> {
    const gateway = this.gateway()
    if (this.isDemo || !gateway || this.found) return Promise.resolve()
    this.asking ??= this.ask(gateway).finally(() => (this.asking = null))
    return this.asking
  }

  private async ask(gateway: BackupGateway) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), this.answerWithin)))
    const support = await Promise.race([backupSupport(gateway), late]).finally(() => clearTimeout(timer))
    // Not asked after all: the next open tries again.
    if (!support) return
    this.found = support
    this.changed()
  }
}
