/**
 * What's asked about a Bot's artifacts, of the gateway's `usual-bot` plugin (`dashboard/artifacts_api.py`) or of
 * the demo's made-up ones (`src/demo/artifacts.ts`).
 */
import type { ArtifactStatement } from '@shared/artifactFrame'
import { bool, field, nonBlank, num, rows, str } from '@/gateway/json'
import type { GatewayHTTP } from '@/gateway/http'
import { type Artifact, parseArtifact } from '@/model/artifacts/artifact'
import { relayPath, type SocketFactory, type SocketLike } from '@/model/screen/socket'

/** What a Bot can open in the side pane, as its tool names them. */
export type OpenedKind = 'artifact' | 'file' | 'browser' | 'computer'

/** A tab the Bot opened while no app was there to show it. */
export interface WaitingTab {
  kind: OpenedKind
  /** The artifact's ID or the file's path; empty for the others. */
  target: string
  /** ms. */
  at: number
}

export interface ArtifactList {
  artifacts: Artifact[]
  /** The newest that are gone, by ID, with what each was called. */
  deleted: Map<string, string>
  tabs: WaitingTab[]
  /** Its Hermes can start a turn for a Bot, so it can hear about your changes. */
  canWake: boolean
}

export interface ArtifactAnswers {
  /** One for each statement: `{columns, rows, changes, last_id, more?}`. */
  answers: unknown[]
  /** What the data was at before, for a change, and what it's at now. */
  was: string
  now: string
}

/** What each artifact is at: what's known about it, its page included, and its data. */
export interface ArtifactRevisions {
  known: ReadonlyMap<string, string>
  data: ReadonlyMap<string, string>
  /** How many tabs wait for an app. */
  tabs: number
}

export type ArtifactChoice = { pinned: boolean } | { wake: boolean } | { site: { host: string; allowed: boolean } }

/** What became of a tab the Bot opened: in view, there with a dot, or its card on an iPhone. */
export type OpenedOutcome = 'open' | 'quiet' | 'phone'

export interface ArtifactSource {
  list(): Promise<ArtifactList>
  one(id: string): Promise<{ artifact: Artifact; page: string }>
  ask(id: string, statements: ArtifactStatement[], write: boolean): Promise<ArtifactAnswers>
  choose(id: string, choice: ArtifactChoice): Promise<Artifact>
  remove(id: string): Promise<void>
  /** Tells the Bot, which waits a moment for it. */
  opened(kind: OpenedKind, target: string, outcome: OpenedOutcome): Promise<void>
  /** Hears what each is at, now and at each change, whoever made it. Answers the way to stop. */
  follow(heard: (revisions: ArtifactRevisions) => void): () => void
}

const kinds: readonly OpenedKind[] = ['artifact', 'file', 'browser', 'computer']
const path = '/api/plugins/usual-bot/artifacts'
/** Between tries at a feed that closed: a gateway starting again takes a few seconds. */
const feedRetries = [1_000, 2_000, 5_000, 15_000]

export class GatewayArtifacts implements ArtifactSource {
  constructor(
    private readonly gatewayId: string,
    private readonly profile: string,
    private readonly http: GatewayHTTP,
    private readonly openSocket: SocketFactory
  ) {}

  private at(rest = ''): string {
    return `${path}${rest}?bot=${encodeURIComponent(this.profile)}`
  }

  async list(): Promise<ArtifactList> {
    const answer = await this.http(this.at())
    return {
      artifacts: rows(field(answer, 'artifacts')).flatMap((each) => parseArtifact(each) ?? []),
      deleted: new Map(rows(field(answer, 'deleted')).flatMap((each) => {
        const id = str(field(each, 'id'))
        const name = nonBlank(str(field(each, 'name')))
        return id && name ? [[id, name] as const] : []
      })),
      tabs: rows(field(answer, 'tabs')).flatMap((each) => {
        const kind = kinds.find((one) => one === field(each, 'kind'))
        return kind ? [{ kind, target: str(field(each, 'target')) ?? '', at: (num(field(each, 'at')) ?? 0) * 1000 }] : []
      }),
      canWake: bool(field(answer, 'can_wake')) === true
    }
  }

  async one(id: string): Promise<{ artifact: Artifact; page: string }> {
    const answer = await this.http(this.at(`/${id}`))
    return { artifact: known(field(answer, 'artifact')), page: str(field(answer, 'page')) ?? '' }
  }

  async ask(id: string, statements: ArtifactStatement[], write: boolean): Promise<ArtifactAnswers> {
    const answer = await this.http(this.at(`/${id}/data`), { method: 'POST', body: { statements, write } })
    const now = str(field(answer, 'data_revision')) ?? ''
    return { answers: rows(field(answer, 'answers')), was: str(field(answer, 'was')) ?? now, now }
  }

  async choose(id: string, choice: ArtifactChoice): Promise<Artifact> {
    return known(field(await this.http(this.at(`/${id}`), { method: 'PATCH', body: choice }), 'artifact'))
  }

  async remove(id: string): Promise<void> {
    await this.http(this.at(`/${id}`), { method: 'DELETE' })
  }

  async opened(kind: OpenedKind, target: string, outcome: OpenedOutcome): Promise<void> {
    await this.http(this.at('/opened'), { method: 'POST', body: { kind, target, outcome } })
  }

  follow(heard: (revisions: ArtifactRevisions) => void): () => void {
    let socket: SocketLike | null = null
    let again: ReturnType<typeof setTimeout> | undefined
    let tries = 0
    let isOver = false
    const connect = () => {
      const mine = this.openSocket(relayPath(this.gatewayId, { path: `${path}/feed`, auth: 'ticket', query: { bot: this.profile } }))
      socket = mine
      mine.onmessage = ({ data }) => {
        const said = typeof data === 'string' ? parseRevisions(data) : null
        if (isOver || !said) return
        tries = 0
        heard(said)
      }
      mine.onclose = () => {
        if (isOver || socket !== mine) return
        again = setTimeout(connect, feedRetries[Math.min(tries++, feedRetries.length - 1)])
      }
    }
    connect()
    return () => {
      isOver = true
      clearTimeout(again)
      socket?.close()
    }
  }
}

function known(value: unknown): Artifact {
  const artifact = parseArtifact(value)
  if (!artifact) throw new Error('The gateway sent an artifact Usual Bot can’t read.')
  return artifact
}

function parseRevisions(text: string): ArtifactRevisions | null {
  let said: unknown
  try {
    said = JSON.parse(text)
  } catch {
    return null
  }
  const each = field(said, 'artifacts')
  if (typeof each !== 'object' || each === null) return null
  const pairs = Object.entries(each).filter((pair): pair is [string, [string, string]] => Array.isArray(pair[1]) && pair[1].length === 2)
  return {
    known: new Map(pairs.map(([id, [about]]) => [id, String(about)])),
    data: new Map(pairs.map(([id, [, data]]) => [id, String(data)])),
    tabs: num(field(said, 'tabs')) ?? 0
  }
}
