/**
 * An artifact as this device last had it, for when you're offline: its page, and what the page last read. A
 * page asks the same questions each time it opens, so the answers go by what was asked. It can't be changed
 * then, so nothing here ever goes back to the gateway.
 */
import type { ArtifactStatement } from '@shared/artifactFrame'
import type { Artifact } from '@/model/artifacts/artifact'
import { KeptCopies } from '@/model/offline/KeptCopies'

export interface ArtifactCopy {
  version: 1
  artifact: Artifact
  page: string
  /** What the page read, by its statements (`askedKey`), the last asked at the end. */
  answers: Array<[asked: string, answers: unknown[]]>
  /** When the newest of them came (ms). */
  at: number
}

/** A page asks a handful of things; one that asks by the day or by what you typed would fill the disk. */
const mostAnswers = 60
const mostWords = 2_000_000

const database = 'usualbot-artifacts'
const gatewayIn = (key: string) => key.slice(0, key.indexOf('/'))

export class ArtifactCopies extends KeptCopies<ArtifactCopy> {
  constructor(name = database) {
    super(name)
  }

  protected isWhole(value: unknown): value is ArtifactCopy {
    const copy = value as ArtifactCopy | undefined
    return copy?.version === 1 && typeof copy.page === 'string' && Array.isArray(copy.answers)
  }

  protected override gatewayOf(key: string): string {
    return gatewayIn(key)
  }

  /** With its picture. */
  override async delete(key: string): Promise<void> {
    await Promise.all([super.delete(key), super.delete(pictureKey(key))])
  }
}

/** How its page last looked, small: a PNG for each appearance it was seen in, for its tile in Space. */
export interface ArtifactPicture {
  light?: Uint8Array
  dark?: Uint8Array
}

const pictureKey = (key: string) => `${key}#picture`

/** In the copies' own database, so whatever clears a gateway's or an artifact's copies clears its pictures. */
export class ArtifactPictures extends KeptCopies<ArtifactPicture> {
  constructor(name = database) {
    super(name)
  }

  protected isWhole(value: unknown): value is ArtifactPicture {
    const { light, dark } = (value ?? {}) as ArtifactPicture
    return light instanceof Uint8Array || dark instanceof Uint8Array
  }

  protected override gatewayOf(key: string): string {
    return gatewayIn(key)
  }

  override load(key: string): Promise<ArtifactPicture | null> {
    return super.load(pictureKey(key))
  }

  override save(key: string, picture: ArtifactPicture): Promise<void> {
    return super.save(pictureKey(key), picture)
  }
}

/** What a page needs of them. */
export type CopyStore = Pick<ArtifactCopies, 'load' | 'save' | 'delete'>

export const copyKey = (gatewayId: string, profile: string, id: string) => `${gatewayId}/${profile}/${id}`

/** What the page read since it opened, for its next copy. */
export class LastAnswers {
  private readonly byAsked = new Map<string, unknown[]>()

  constructor(answers: ArtifactCopy['answers'] = []) {
    for (const [asked, answer] of answers) this.byAsked.set(asked, answer)
  }

  to(statements: ArtifactStatement[]): unknown[] | null {
    return this.byAsked.get(askedKey(statements)) ?? null
  }

  keep(statements: ArtifactStatement[], answers: unknown[]) {
    const asked = askedKey(statements)
    // Asked last, so it's the last to go.
    this.byAsked.delete(asked)
    this.byAsked.set(asked, answers)
  }

  /** The newest that fit. */
  get all(): ArtifactCopy['answers'] {
    const kept: ArtifactCopy['answers'] = []
    let words = 0
    for (const [asked, answers] of [...this.byAsked].reverse()) {
      words += asked.length + JSON.stringify(answers).length
      if (words > mostWords || kept.length === mostAnswers) break
      kept.unshift([asked, answers])
    }
    return kept
  }
}

const askedKey = (statements: ArtifactStatement[]) => JSON.stringify(statements)

/** The device's one set of them. */
export const artifactCopies = new ArtifactCopies()
