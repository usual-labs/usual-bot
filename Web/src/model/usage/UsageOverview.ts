/**
 * Port of HermesKit/Usage/UsageOverview.swift.
 *
 * Token use across the gateway's Bots for Settings › Usage: one `GET /api/analytics/usage` per Bot's
 * profile, since Hermes keeps usage in each profile's own store. A room member's turns are stored in
 * that member's profile, so they count toward the Bot that wrote them.
 */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { type Contact, profileOf } from '@/model/contact'
import { Observable } from '@/model/observable'
import { gatewayDetail } from '@/model/profile/http'
import { combineReports, reportIsEmpty, reportTotal, type UsageReport } from '@/model/usage/usageReport'

/** The periods the official app offers, in days. */
export type UsagePeriod = 7 | 30 | 90
export const usagePeriods: UsagePeriod[] = [7, 30, 90]

export type UsagePhase = 'loading' | 'ready' | 'unsupported' | 'failed'

export interface BotUsage {
  contact: Contact
  report: UsageReport
}

interface Snapshot {
  phase: UsagePhase
  failure: string | null
  bots: BotUsage[]
  problems: string[]
  loadedAt: number | null
}

const emptySnapshot = (): Snapshot => ({ phase: 'loading', failure: null, bots: [], problems: [], loadedAt: null })

export type UsageFetch = (profile: string, days: number) => Promise<UsageReport>

export class UsageOverview extends Observable {
  period: UsagePeriod = 7
  private snapshots = new Map<UsagePeriod, Snapshot>()
  /** Periods being loaded; switching period mid-load starts the other one too. */
  private refreshing = new Set<UsagePeriod>()

  constructor(
    private readonly agents: () => Contact[],
    private readonly fetch: UsageFetch,
    private readonly now: () => number = Date.now
  ) {
    super()
  }

  private get shown(): Snapshot {
    return this.snapshots.get(this.period) ?? emptySnapshot()
  }

  get phase(): UsagePhase {
    return this.shown.phase
  }

  /** Why the period didn't load, while `phase` is `failed`. */
  get failure(): string | null {
    return this.shown.failure
  }

  /** Bots that used anything, most first. */
  get bots(): BotUsage[] {
    return this.shown.bots
  }

  /** Bots whose usage didn't load, or a refresh that failed over older numbers. */
  get problems(): string[] {
    return this.shown.problems
  }

  get loadedAt(): number | null {
    return this.shown.loadedAt
  }

  /** Every Bot's usage added up. */
  get combined(): UsageReport {
    return combineReports(this.bots.map((bot) => bot.report))
  }

  get today(): number {
    return this.now()
  }

  get isRefreshing(): boolean {
    return this.refreshing.has(this.period)
  }

  /**
   * Whether the period on screen should load without being asked: it never loaded, or its numbers
   * are over a minute old. Flipping between periods then doesn't ask the gateway, which reads every
   * session each time, on every tap.
   */
  get isStale(): boolean {
    const snapshot = this.snapshots.get(this.period)
    if (!snapshot || snapshot.phase !== 'ready' || snapshot.loadedAt === null) return true
    return this.now() - snapshot.loadedAt > 60_000
  }

  setPeriod(period: UsagePeriod) {
    if (period === this.period) return
    this.period = period
    this.changed()
  }

  /** Loads the period on screen for every Bot at once. Keeps the numbers already shown if the whole refresh fails. */
  async refresh() {
    const period = this.period
    if (this.refreshing.has(period)) return
    this.refreshing.add(period)
    this.changed()
    const agents = this.agents()
    const results = await Promise.allSettled(agents.map((contact) => this.fetch(profileOf(contact), period)))
    const loaded: BotUsage[] = []
    const failures: Array<{ contact: Contact; error: unknown }> = []
    results.forEach((result, index) => {
      const contact = agents[index]!
      if (result.status === 'fulfilled') loaded.push({ contact, report: result.value })
      else failures.push({ contact, error: result.reason })
    })
    const snapshot = { ...(this.snapshots.get(period) ?? emptySnapshot()) }
    const firstFailure = failures[0]
    if (agents.length > 0 && loaded.length === 0 && firstFailure) {
      if (snapshot.phase === 'ready') {
        snapshot.problems = [`Couldn’t refresh: ${describeError(firstFailure.error)}`]
      } else if (failures.every((failure) => isMissingRoute(failure.error))) {
        snapshot.phase = 'unsupported'
      } else {
        snapshot.phase = 'failed'
        snapshot.failure = describeError(firstFailure.error)
      }
    } else {
      snapshot.phase = 'ready'
      snapshot.failure = null
      snapshot.bots = loaded
        .filter((bot) => !reportIsEmpty(bot.report))
        .sort((a, b) => reportTotal(b.report) - reportTotal(a.report) || (a.contact.name < b.contact.name ? -1 : 1))
      snapshot.problems = failures.map(({ contact, error }) => `Couldn’t load ${contact.name}’s usage: ${describeError(error)}`)
      snapshot.loadedAt = this.now()
    }
    this.snapshots.set(period, snapshot)
    this.refreshing.delete(period)
    this.changed()
  }

  /** Signing out forgets every number. */
  clear() {
    this.snapshots.clear()
    this.period = 7
    this.changed()
  }
}

/** A 404 for the route itself, as an older Hermes answers. An unknown profile is also a 404, but it says so. */
export function isMissingRoute(error: unknown): boolean {
  if (!(error instanceof GatewayHTTPFailure)) return false
  if (error.status === 405) return true
  if (error.status !== 404) return false
  const message = gatewayDetail(error)
  return message === null || message === 'Not Found' || message.startsWith('No such API endpoint')
}
