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
  save(service: ScoringService, key: string): Promise<boolean> {
    return this.try(service, () => (this.isDemo ? pretend({ ...this.saved!, [service]: true }) : api.saveScoringKey(service, key)))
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
    await this.run(() => (this.isDemo ? Promise.resolve({ ...this.saved!, [service]: false }) : api.removeScoringKey(service)))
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
