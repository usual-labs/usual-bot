/**
 * One Bot's artifacts as this app knows them: the list, which every card, tab and Space reads, and what each
 * one's data is at. The list is read when something shows an artifact, when the link comes back, and when the Bot
 * or one of its routines may have changed one; while a tab or Space is open the gateway says so itself.
 */
import type { ArtifactStatement } from '@shared/artifactFrame'
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { field, rows, sameJSON, str } from '@/gateway/json'
import { type Artifact, inOrder, type PageFailure } from '@/model/artifacts/artifact'
import { type CopyStore, copyKey } from '@/model/artifacts/copies'
import type { ArtifactAnswers, ArtifactChoice, ArtifactRevisions, ArtifactSource, WaitingTab } from '@/model/artifacts/source'
import { Observable } from '@/model/observable'

/** `unsupported`: no plugin on the gateway, or one from before artifacts. */
export type ArtifactsPhase = 'loading' | 'ready' | 'unsupported' | 'failed'

export const goneFailure = (error: unknown) => error instanceof GatewayHTTPFailure && error.status === 404

export interface BrokenPage {
  revision: number
  failure: PageFailure
}

export interface BotArtifactsOptions {
  gatewayId: string
  profile: string
  /** `null` while the gateway can't be reached. */
  source: () => ArtifactSource | null
  /** `null` keeps nothing. */
  copies: CopyStore | null
  /** Tabs the Bot opened while no app was there. */
  tabsWaiting?: (tabs: WaitingTab[]) => void
}

export class BotArtifacts extends Observable {
  phase: ArtifactsPhase = 'loading'
  failure: string | null = null
  /** Pinned ones first, then the newest change. */
  list: readonly Artifact[] = []
  /** Ones that are gone, by ID, with what each was called. */
  deleted: ReadonlyMap<string, string> = new Map()
  canWake = false
  /** When the gateway was last asked for the list (ms), here or before the app was last closed. One it didn't name, it didn't have then. */
  readAt: number | null = null
  isOnline: boolean
  readonly profile: string
  /** What stopped each from working, and at which revision of its page, until it's written again or tried again. */
  private broken = new Map<string, BrokenPage>()
  /** The revision you asked the Bot to fix. */
  private fixing = new Map<string, number>()
  /** The ones a running turn is writing. */
  private making: ReadonlySet<string> = new Set()
  private data = new Map<string, string>()
  private known: string | null = null
  private reading: Promise<void> | null = null
  private isAskedAgain = false
  /** Read since the link last came up. */
  private isFresh = false
  private watchers = 0
  private followers = 0
  private stopFeed: (() => void) | null = null

  constructor(private readonly options: BotArtifactsOptions) {
    super()
    this.profile = options.profile
    this.isOnline = options.source() !== null
  }

  get(id: string): Artifact | null {
    return this.list.find((artifact) => artifact.id === id) ?? null
  }

  /** What the gateway last said the data is at. */
  dataAt(id: string): string | null {
    return this.data.get(id) ?? this.get(id)?.dataRevision ?? null
  }

  isBeingMade(id: string): boolean {
    return this.making.has(id)
  }

  /** Why its page stopped working and shows nothing; `null` while it works. */
  brokenBy(id: string): PageFailure | null {
    const broken = this.broken.get(id)
    return broken !== undefined && broken.revision === this.get(id)?.pageRevision ? broken.failure : null
  }

  /** You asked the Bot to fix it, and the page is still the one that needs it. */
  isAskedToFix(id: string): boolean {
    const at = this.fixing.get(id)
    return at !== undefined && at === this.get(id)?.pageRevision
  }

  // MARK: - Reading

  /** While something shows what's known of an artifact, such as its card. Answers the way to stop. */
  watch(): () => void {
    this.watchers += 1
    if (!this.isFresh && !this.reading) void this.refresh()
    return once(() => (this.watchers -= 1))
  }

  /** While a tab or Space shows them: the gateway says each change. Answers the way to stop. */
  follow(): () => void {
    const unwatch = this.watch()
    this.followers += 1
    this.feed()
    return once(() => {
      unwatch()
      this.followers -= 1
      this.feed()
    })
  }

  /** Reads the list. Asked for again while it's being read, it's read once more. */
  refresh(): Promise<void> {
    if (this.reading) {
      this.isAskedAgain = true
      return this.reading
    }
    this.reading = (async () => {
      do {
        this.isAskedAgain = false
        await this.read()
      } while (this.isAskedAgain)
    })().finally(() => (this.reading = null))
    return this.reading
  }

  /** A card names one, and it's from `since` (ms): a list from before that may not have it yet. */
  want(id: string, since: number | null) {
    if (this.get(id) || this.deleted.has(id) || this.making.has(id)) return
    if (this.readAt === null || since === null || this.readAt < since) void this.refresh()
  }

  /** The Bot or a routine may have changed one. Asked of the gateway only when something here would show it. */
  mayHaveChanged() {
    if (this.watchers > 0 || this.list.length > 0) void this.refresh()
    else this.isFresh = false
  }

  /** The link came up or went. */
  linkMoved(isOnline: boolean, isNew = false) {
    if (isNew) this.isFresh = false
    if (isOnline === this.isOnline && !isNew) return
    this.isOnline = isOnline
    this.feed(isNew)
    if (isOnline && this.watchers > 0) void this.refresh()
    this.changed()
  }

  private async read() {
    const source = this.options.source()
    if (!source) return
    const askedAt = Date.now()
    try {
      const { artifacts, deleted, tabs, canWake } = await source.list()
      const list = inOrder(artifacts)
      const isSame = this.phase === 'ready' && this.readAt !== null && canWake === this.canWake && sameJSON(list, this.list) && sameJSON([...deleted], [...this.deleted])
      this.isFresh = true
      this.readAt = askedAt
      if (!isSame) Object.assign(this, { list, deleted, canWake, phase: 'ready', failure: null })
      // The feed says it sooner, so what it said may be newer than this.
      if (!this.stopFeed) this.data = new Map(list.map(({ id, dataRevision }) => [id, dataRevision]))
      if (tabs.length > 0) this.options.tabsWaiting?.(tabs)
      if (!isSame) this.changed()
    } catch (error) {
      this.failed(error)
    }
  }

  private failed(error: unknown) {
    const isUnsupported = error instanceof GatewayHTTPFailure && (error.status === 404 || error.status === 405)
    // What's up already stays: the next read may work.
    if (!isUnsupported && this.phase === 'ready') return
    this.isFresh = isUnsupported
    this.phase = isUnsupported ? 'unsupported' : 'failed'
    this.failure = isUnsupported ? null : describeError(error)
    this.changed()
  }

  private feed(startsAgain = false) {
    const wanted = this.followers > 0 && this.isOnline ? this.options.source() : null
    if (this.stopFeed && (!wanted || startsAgain)) {
      this.stopFeed()
      this.stopFeed = null
      this.known = null
    }
    if (wanted && !this.stopFeed) this.stopFeed = wanted.follow((revisions) => this.heard(revisions))
  }

  private heard({ known, data, tabs }: ArtifactRevisions) {
    const now = JSON.stringify([[...known], tabs])
    if (now !== this.known) void this.refresh()
    this.known = now
    const moved = [...data].some(([id, revision]) => this.data.get(id) !== revision)
    this.data = new Map(data)
    if (moved) this.changed()
  }

  // MARK: - One of them

  page(id: string): Promise<{ artifact: Artifact; page: string }> {
    return this.needed().one(id)
  }

  async ask(id: string, statements: ArtifactStatement[], write: boolean): Promise<ArtifactAnswers> {
    const answer = await this.needed().ask(id, statements, write)
    // Sooner than the feed, and for the same artifact in another chat's pane.
    if (this.data.get(id) !== answer.now) {
      this.data.set(id, answer.now)
      this.changed()
    }
    return answer
  }

  /** Shown at once. When the gateway refuses, it's put back and this fails with why. */
  async choose(id: string, choice: ArtifactChoice) {
    const before = this.get(id)
    if (!before) return
    const source = this.needed()
    this.put(chosen(before, choice))
    try {
      this.put(await source.choose(id, choice))
    } catch (error) {
      this.put(before)
      if (goneFailure(error)) void this.refresh()
      throw error
    }
  }

  /** For good, with its data. */
  async remove(id: string) {
    const gone = this.get(id)
    try {
      await this.needed().remove(id)
    } catch (error) {
      // Deleted elsewhere meanwhile.
      if (!goneFailure(error)) throw error
    }
    this.list = this.list.filter((artifact) => artifact !== this.get(id))
    if (gone) this.deleted = new Map([...this.deleted, [id, gone.name]])
    void this.options.copies?.delete(this.copyKey(id))
    this.changed()
    void this.refresh()
  }

  /** A turn began to write these, or none any more. */
  setMaking(ids: ReadonlySet<string>) {
    if (sameJSON([...ids], [...this.making])) return
    this.making = ids
    this.changed()
  }

  setBroken(id: string, broken: BrokenPage | null) {
    if (this.broken.get(id)?.revision === broken?.revision) return
    if (broken === null) this.broken.delete(id)
    else this.broken.set(id, broken)
    this.changed()
  }

  askedToFix(id: string) {
    const at = this.get(id)?.pageRevision
    if (at === undefined || this.fixing.get(id) === at) return
    this.fixing.set(id, at)
    this.changed()
  }

  get copies(): CopyStore | null {
    return this.options.copies
  }

  copyKey(id: string): string {
    return copyKey(this.options.gatewayId, this.profile, id)
  }

  private put(artifact: Artifact) {
    this.list = inOrder(this.list.map((each) => (each.id === artifact.id ? artifact : each)))
    this.changed()
  }

  private needed(): ArtifactSource {
    const source = this.options.source()
    if (!source) throw new Error('You’re offline. Try again when the gateway is back.')
    return source
  }

  // MARK: - The offline copy

  /** The list, for the offline copy; `null` with nothing worth keeping. */
  get kept(): unknown {
    return this.list.length + this.deleted.size > 0 ? { list: this.list, deleted: [...this.deleted], readAt: this.readAt } : null
  }

  restore(kept: unknown) {
    if (this.readAt !== null) return
    this.list = rows(field(kept, 'list')) as Artifact[]
    this.deleted = new Map(rows(field(kept, 'deleted')) as Array<[string, string]>)
    this.readAt = (field(kept, 'readAt') as number | null | undefined) ?? null
    this.changed()
  }
}

function chosen(artifact: Artifact, choice: ArtifactChoice): Artifact {
  if ('pinned' in choice) return { ...artifact, isPinned: choice.pinned }
  if ('wake' in choice) return { ...artifact, wakesBot: choice.wake }
  const { host, allowed } = choice.site
  return { ...artifact, sites: artifact.sites.map((site) => (site.host === host ? { ...site, state: allowed ? 'allowed' : 'refused' } : site)) }
}

function once(act: () => void): () => void {
  let isOver = false
  return () => {
    if (isOver) return
    isOver = true
    act()
  }
}

/** Why a page's question wasn't answered, in the gateway's own words where it has some: SQLite's name the mistake. */
export function refusal(error: unknown): string {
  const detail = error instanceof GatewayHTTPFailure ? str(field(error.body, 'detail')) : undefined
  return detail ?? describeError(error)
}
