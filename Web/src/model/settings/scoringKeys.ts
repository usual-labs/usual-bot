/** The person's own keys for scoring long replies (`ReplyShades`). Kept with the sign-ins, sealed on the Mac; the page only knows which there are. */
import type { ScoringKeys as Saved, ScoringService } from '@shared/scoring'
import { api } from '@/api'
import { describeError } from '@/gateway/errors'
import { replyShades } from '@/model/chat/shades/ReplyShades'
import { Observable } from '@/model/observable'

export class ScoringKeys extends Observable {
  /** `null` until the server has said. */
  saved: Saved | null = null
  isSaving = false
  problem: string | null = null
  /** The demo keeps no key: any will do, until the page closes. */
  isDemo = false

  load() {
    void this.run(() => (this.isDemo ? Promise.resolve(this.saved ?? { vercel: true, openrouter: true }) : api.scoringKeys()))
  }

  /** Resolves to whether the service took it. */
  async save(service: ScoringService, key: string): Promise<boolean> {
    this.isSaving = true
    this.changed()
    const taken = await this.run(() => (this.isDemo ? Promise.resolve({ ...this.saved!, [service]: true }) : api.saveScoringKey(service, key)))
    this.isSaving = false
    this.changed()
    if (taken) replyShades.retry()
    return taken
  }

  async remove(service: ScoringService) {
    await this.run(() => (this.isDemo ? Promise.resolve({ ...this.saved!, [service]: false }) : api.removeScoringKey(service)))
  }

  /** Another service's row starts without the last one's problem. */
  forget() {
    if (this.problem === null) return
    this.problem = null
    this.changed()
  }

  private async run(work: () => Promise<Saved>): Promise<boolean> {
    try {
      this.saved = await work()
      this.problem = null
      return true
    } catch (error) {
      this.problem = describeError(error)
      return false
    } finally {
      this.changed()
    }
  }
}

export const scoringKeys = new ScoringKeys()
