/** The person's own keys for scoring long replies (`ReplyShades`). Kept with the sign-ins, sealed on the Mac; the page only knows which there are. */
import { type ScoringKeys as Saved, type ScoringService, testRequest } from '@shared/scoring'
import { api } from '@/api'
import { ApiFailure } from '@/gateway/apiFailure'
import { describeError } from '@/gateway/errors'
import { replyShades } from '@/model/chat/shades/ReplyShades'
import { Observable } from '@/model/observable'

/** As long as a service takes, so the demo shows it being tried. */
const pretend = (saved: Saved) => new Promise<Saved>((resolve) => setTimeout(() => resolve(saved), 500))

export class ScoringKeys extends Observable {
  /** `null` until the server has said. */
  saved: Saved | null = null
  /** A key is being tried, with a question to the model. */
  isTrying = false
  /** The service whose key just answered it. */
  works: ScoringService | null = null
  problem: string | null = null
  /** The demo keeps no key: any will do, until the page closes. */
  isDemo = false
  private readonly onKeptHeard = new Set<() => void>()

  useDemo(isDemo: boolean) {
    if (this.isDemo === isDemo) return
    this.isDemo = isDemo
    this.saved = null
    this.forget()
  }

  load() {
    void this.run(() => (this.isDemo ? Promise.resolve(this.saved ?? { vercel: true, openrouter: true }) : api.scoringKeys()))
  }

  /** Keeps `key` once it has scored something. Resolves to whether it has. */
  async save(service: ScoringService, key: string): Promise<boolean> {
    const works = await this.try(service, () => (this.isDemo ? pretend({ ...this.saved!, [service]: true }) : api.saveScoringKey(service, key)))
    if (works) this.kept()
    return works
  }

  /** Whether the key that's kept still works. */
  test(service: ScoringService): Promise<boolean> {
    return this.try(service, async () => {
      if (this.isDemo) return pretend(this.saved!)
      await api.score(service, testRequest)
      return this.saved!
    })
  }

  private async try(service: ScoringService, work: () => Promise<Saved>): Promise<boolean> {
    this.isTrying = true
    this.works = null
    this.problem = null
    this.changed()
    const works = await this.run(work)
    this.isTrying = false
    this.works = works ? service : null
    this.changed()
    // What waited for a key that works goes now.
    if (works) replyShades.retry()
    return works
  }

  async remove(service: ScoringService) {
    this.works = null
    if (await this.run(() => (this.isDemo ? Promise.resolve({ ...this.saved!, [service]: false }) : api.removeScoringKey(service)))) this.kept()
  }

  private kept() {
    for (const heard of [...this.onKeptHeard]) heard()
  }

  /** One was saved or removed here. Returns the way to stop. */
  onKept(heard: () => void): () => void {
    this.onKeptHeard.add(heard)
    return () => this.onKeptHeard.delete(heard)
  }

  /** What there is now, after another device's change came in. */
  adopt(saved: Saved) {
    const isNew = Object.entries(saved).some(([service, has]) => has && !this.saved?.[service as ScoringService])
    this.saved = saved
    this.changed()
    if (isNew) replyShades.retry()
  }

  /** Another service's row starts without what was said of the last one's. */
  forget() {
    this.problem = null
    this.works = null
    this.changed()
  }

  private async run(work: () => Promise<Saved>): Promise<boolean> {
    try {
      this.saved = await work()
      this.problem = null
      return true
    } catch (error) {
      const passes = error instanceof ApiFailure && (error.code === 'busy' || error.code === 'down')
      this.problem = passes ? `${error.message} Try again in a minute.` : describeError(error)
      return false
    } finally {
      this.changed()
    }
  }
}

export const scoringKeys = new ScoringKeys()
