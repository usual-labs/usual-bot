/**
 * Port of HermesKit/Messaging/MessagingApps.swift, MessagingCatalog.swift's `install` and
 * Stores/AppModel+Messaging.swift: the messaging apps Hermes runs and the people asking to reach its
 * Bots there, from the dashboard's messaging and pairing routes. Neither route is told a profile, so
 * both answer for the gateway's own, the main Bot's. A gateway without the routes shows neither.
 *
 * Deny is local: Hermes has no per-request deny, only `clear-pending` for all, and drops a code
 * after an hour. Deny hides that request here, in this browser, per gateway, and forgets it once
 * Hermes stops listing it.
 */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { field, rows, str } from '@/gateway/json'
import {
  displayName,
  firstLine,
  hasSettled,
  type MessagingCatalogApp,
  type MessagingPlatform,
  type MessagingRestart,
  type PairedUser,
  pairedId,
  type PairingRequest,
  pairingId,
  parseCatalog,
  parsePairing,
  parsePlatform,
  type PlatformStatus,
  platformStatus,
  savedRestart
} from '@/model/messaging/messagingPlatform'
import { Observable } from '@/model/observable'

/** One call to the gateway's dashboard routes: method, path, JSON body and timeout in ms, answering the JSON reply. The demo and the tests answer without a gateway. */
export type MessagingCall = (method: string, path: string, body: unknown, timeoutMs: number) => Promise<unknown>

export type MessagingPhase = { kind: 'loading' } | { kind: 'ready' } | { kind: 'unsupported' } | { kind: 'failed'; message: string }

/** The last Test of a platform: Hermes's own words for what it found. A warning: connected, but nobody can reach it yet. */
export type PlatformCheck = { kind: 'running' } | { kind: 'passed'; text: string } | { kind: 'warning'; text: string } | { kind: 'failed'; text: string }

/** Hermes connects these itself; the rest go through the main Bot. */
export const builtInPlatforms = ['telegram', 'whatsapp'] as const
export type BuiltInPlatform = (typeof builtInPlatforms)[number]

export function isBuiltIn(id: string): id is BuiltInPlatform {
  return (builtInPlatforms as readonly string[]).includes(id)
}

/** Where Deny remembers the requests it hid: a small store, so the tests and the demo can keep their own. */
export interface DeniedStore {
  get(): string[]
  set(ids: string[]): void
}

/** A route this Hermes doesn't have: 404 or 405. */
export function isMissingRoute(error: unknown): boolean {
  return error instanceof GatewayHTTPFailure && (error.status === 404 || error.status === 405)
}

/** Hermes's own sentence, when it gave one. */
export function reason(error: unknown): string {
  if (error instanceof GatewayHTTPFailure) {
    const detail = field(error.body, 'detail') ?? field(error.body, 'message') ?? field(error.body, 'error')
    if (typeof detail === 'string' && detail) return detail
  }
  return describeError(error)
}

export class MessagingApps extends Observable {
  phase: MessagingPhase = { kind: 'loading' }
  /** Every platform Hermes knows, in its order. */
  platforms: MessagingPlatform[] = []
  pairingPhase: MessagingPhase = { kind: 'loading' }
  /** People waiting for your OK, without the ones you denied here. */
  requests: PairingRequest[] = []
  /** People you let in. */
  paired: PairedUser[] = []
  checks = new Map<string, PlatformCheck>()
  /** Requests and people being answered, by ID. */
  busy = new Set<string>()
  /** The last action that didn't go through. */
  problem: string | null = null
  /** Apps Hermes is starting without a restart after a save here. They show Connecting… until Hermes lists them up, or failed with its reason (`status`). */
  startingLive = new Set<string>()
  /** Apps Hermes can add from its plugin catalog (Hermes 1.0). Empty on an older Hermes. */
  catalog: MessagingCatalogApp[] = []
  /** The catalog app being added. */
  installing: string | null = null

  private pending: PairingRequest[] = []
  private refreshing = false
  private refreshAgain = false
  private refreshingPairing = false

  constructor(
    readonly call: MessagingCall,
    private readonly denied: DeniedStore
  ) {
    super()
  }

  /** Platforms set up on this gateway, on or off. */
  get setUp(): MessagingPlatform[] {
    return this.platforms.filter((platform) => platform.enabled || platform.configured)
  }

  /** Platforms not set up yet. */
  get notSetUp(): MessagingPlatform[] {
    return this.platforms.filter((platform) => !platform.enabled && !platform.configured)
  }

  platform(id: string): MessagingPlatform | null {
    return this.platforms.find((platform) => platform.id === id) ?? null
  }

  /** What the page shows for a platform: Connecting… while Hermes starts it live, else Hermes's. */
  status(platform: MessagingPlatform): PlatformStatus {
    if (this.startingLive.has(platform.id) && !hasSettled(platform)) return { kind: 'starting', detail: 'Connecting…' }
    return platformStatus(platform)
  }

  /** The app's name for a platform ID, Hermes's own when it's listed. */
  name(platformId: string): string {
    return this.platform(platformId)?.name ?? platformId.charAt(0).toUpperCase() + platformId.slice(1)
  }

  /** "2 waiting", the connected apps, or None: what the Gateway page's row says. */
  get summary(): string {
    if (this.requests.length > 0) return `${this.requests.length} waiting`
    const connected = this.setUp.filter((platform) => this.status(platform).kind === 'connected').map((platform) => platform.name)
    if (connected.length > 0) return new Intl.ListFormat('en', { type: 'conjunction' }).format(connected)
    return this.phase.kind === 'ready' ? 'None' : ''
  }

  /** Tells the views: for the setups and dialogs beside this file. */
  update() {
    this.changed()
  }

  /**
   * Reloads the platforms. Keeps the old list if the reload fails. Asked while a reload runs, it
   * reloads once more after: `platforms.changed` may come mid-read, as an app connects.
   */
  async refresh() {
    if (this.refreshing) {
      this.refreshAgain = true
      return
    }
    this.refreshing = true
    try {
      do {
        this.refreshAgain = false
        await this.load()
      } while (this.refreshAgain)
    } finally {
      this.refreshing = false
    }
  }

  private async load() {
    try {
      const reply = await this.call('GET', '/api/messaging/platforms', undefined, 30_000)
      const listed = field(reply, 'platforms')
      if (!Array.isArray(listed)) throw new GatewayHTTPFailure(200, 'Hermes answered something Usual Bot can’t read.', reply)
      this.platforms = rows(listed)
        .map(parsePlatform)
        .filter((platform): platform is MessagingPlatform => platform !== null)
      this.catalog = parseCatalog(field(reply, 'available'))
      for (const id of [...this.startingLive]) {
        const platform = this.platform(id)
        if (!platform || hasSettled(platform)) this.startingLive.delete(id)
      }
      this.phase = { kind: 'ready' }
    } catch (error) {
      if (isMissingRoute(error)) this.phase = { kind: 'unsupported' }
      else if (this.phase.kind !== 'ready') this.phase = { kind: 'failed', message: describeError(error) }
    }
    this.changed()
  }

  /** Reloads who waits and who's allowed. Keeps the old lists if the reload fails. */
  async refreshPairing() {
    if (this.refreshingPairing) return
    this.refreshingPairing = true
    try {
      const loaded = parsePairing(await this.call('GET', '/api/pairing', undefined, 30_000))
      if (!loaded) throw new Error('Hermes answered something Usual Bot can’t read.')
      this.show(loaded.pending, loaded.approved)
    } catch (error) {
      if (isMissingRoute(error)) this.pairingPhase = { kind: 'unsupported' }
      else if (this.pairingPhase.kind !== 'ready') this.pairingPhase = { kind: 'failed', message: describeError(error) }
    } finally {
      this.refreshingPairing = false
      this.changed()
    }
  }

  /** Runs Hermes's own test of a platform. */
  async test(platform: MessagingPlatform) {
    this.checks.set(platform.id, { kind: 'running' })
    this.changed()
    try {
      const reply = await this.call('POST', `/api/messaging/platforms/${encodeURIComponent(platform.id)}/test`, undefined, 60_000)
      const message = str(field(reply, 'message')) ?? ''
      if (field(reply, 'ok') !== true) this.checks.set(platform.id, { kind: 'failed', text: message || 'It isn’t connected.' })
      else if (field(reply, 'auth_posture') === 'deny_all') this.checks.set(platform.id, { kind: 'warning', text: message })
      else this.checks.set(platform.id, { kind: 'passed', text: message || 'It’s connected.' })
    } catch (error) {
      this.checks.set(platform.id, { kind: 'failed', text: `Couldn’t test it: ${describeError(error)}` })
    }
    this.changed()
  }

  /** Lets the person in: they can message the Bots on that app from now on. */
  async approve(request: PairingRequest) {
    const id = pairingId(request)
    if (this.busy.has(id)) return
    this.busy.add(id)
    this.problem = null
    this.changed()
    try {
      await this.call('POST', '/api/pairing/approve', { platform: request.platform, request_id: request.requestId }, 30_000)
      this.show(
        this.pending.filter((item) => pairingId(item) !== id),
        [...this.paired, { platform: request.platform, userId: request.userId, userName: request.userName }]
      )
    } catch (error) {
      this.problem = `Couldn’t approve ${displayName(request)}: ${describeError(error)}`
    } finally {
      this.busy.delete(id)
      this.changed()
    }
    await this.refreshPairing()
  }

  /** Hermes has no way to turn one request down: it forgets each after an hour. Denying hides it here meanwhile, in this browser. */
  deny(request: PairingRequest) {
    const id = pairingId(request)
    this.denied.set([...new Set([...this.denied.get(), id])])
    this.requests = this.requests.filter((item) => pairingId(item) !== id)
    this.changed()
  }

  /** Takes someone's access away. They'd have to ask again. */
  async revoke(user: PairedUser) {
    const id = pairedId(user)
    if (this.busy.has(id)) return
    this.busy.add(id)
    this.problem = null
    this.changed()
    try {
      await this.call('POST', '/api/pairing/revoke', { platform: user.platform, user_id: user.userId }, 30_000)
      this.show(
        this.pending,
        this.paired.filter((item) => pairedId(item) !== id)
      )
      this.busy.delete(id)
      await this.refreshPairing()
    } catch (error) {
      this.problem = `Couldn’t remove ${displayName(user)}: ${describeError(error)}`
    } finally {
      this.busy.delete(id)
      this.changed()
    }
  }

  /**
   * A Telegram bot you made yourself with @BotFather: its token, and the Telegram user IDs that may
   * message it. Hermes starts it without a restart when it can, and the page then shows Connecting…
   * until `platforms.changed` says how it went. Null if it didn't save; `problem` then says why,
   * with the token taken out. The token is sent and never kept.
   */
  async connectTelegram(raw: string, userIds: string[]): Promise<MessagingRestart | null> {
    const token = raw.trim()
    if (!token || userIds.length === 0) return null
    this.problem = null
    this.changed()
    try {
      const reply = await this.call(
        'PUT',
        '/api/messaging/platforms/telegram',
        { enabled: true, env: { TELEGRAM_BOT_TOKEN: token, TELEGRAM_ALLOWED_USERS: userIds.join(',') } },
        60_000
      )
      const outcome = savedRestart(reply)
      if (outcome.kind === 'connecting') this.startingLive.add('telegram')
      await this.refresh()
      return outcome
    } catch (error) {
      this.problem = `Couldn’t save the token: ${scrub(describeError(error), token)}`
      this.changed()
      return null
    }
  }

  /**
   * Adds a catalog app and turns it on, with Hermes's own catalog install (a pinned version,
   * checked first). It then lists as a messaging app to set up. `problem` says what went wrong, or
   * what Hermes warned about.
   */
  async install(app: MessagingCatalogApp) {
    if (this.installing !== null) return
    this.installing = app.name
    this.problem = null
    this.changed()
    try {
      // It fetches the plugin and what it needs, which can take minutes.
      const reply = await this.call('POST', `/api/messaging/catalog/${encodeURIComponent(app.name)}/install`, {}, 600_000)
      if (field(reply, 'ok') === false) {
        this.problem = `Couldn’t add ${app.title}: ${firstLine(str(field(reply, 'error'))) ?? 'Hermes said no.'}`
      } else {
        const warning = firstLine(str(rows(field(reply, 'warnings'))[0]))
        if (warning) this.problem = warning
      }
    } catch (error) {
      this.problem = `Couldn’t add ${app.title}: ${reason(error)}`
    } finally {
      this.installing = null
      this.changed()
    }
    await this.refresh()
  }

  /** `pairing.changed`: someone asked, or was let in, elsewhere too. `platforms.changed`: an app connected or dropped; reread only once Settings has shown the list. */
  eventArrived(type: string) {
    if (type === 'pairing.changed') void this.refreshPairing()
    else if (type === 'platforms.changed' && this.phase.kind === 'ready') void this.refresh()
  }

  /** @internal */
  show(pending: PairingRequest[], paired: PairedUser[]) {
    this.pending = pending
    this.paired = paired
    // A request Hermes no longer lists needn't be remembered as denied.
    const listed = new Set(pending.map(pairingId))
    const remembered = this.denied.get()
    const denied = remembered.filter((id) => listed.has(id))
    if (denied.length !== remembered.length) this.denied.set(denied)
    this.requests = pending.filter((request) => !denied.includes(pairingId(request)))
    this.pairingPhase = { kind: 'ready' }
  }
}

/** `text` without the token, wherever an error echoed it. */
function scrub(text: string, secret: string): string {
  return secret ? text.split(secret).join('••••') : text
}
