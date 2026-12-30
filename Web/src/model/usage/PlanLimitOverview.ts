/**
 * Each Bot's subscription limits, for Settings › Usage and for rooms: the limits of the provider its
 * default model runs on, from one `model.options` per profile. A chat reads its own catalog instead
 * (`chatPlanLimitWarning`), since a chat can run on another model than the Bot's.
 */
import { type Contact, profileOf } from '@/model/contact'
import { Observable } from '@/model/observable'
import type { RPCSource } from '@/model/profile/http'
import { Disconnected } from '@/model/profile/http'
import { type ModelProvider, parseModelOptions, planLimitWarning, type PlanLimitWarning } from '@/model/usage/planLimit'

/** What a Bot runs on by default, and that provider's limits. */
export interface BotPlan {
  provider: ModelProvider
  model?: string
}

/** One login's limits, and the Bots that use it. Hermes doesn't say which login a profile uses, so Bots on the same provider whose limits reset together are taken to share one. */
export interface PlanAccount {
  id: string
  provider: ModelProvider
  bots: Contact[]
}

/** A warning in a room: the fullest limit any member is near, and the members it stops. */
export interface RoomPlanWarning {
  warning: PlanLimitWarning
  members: Contact[]
}

export type PlanFetch = (profile: string) => Promise<BotPlan | null>

export class PlanLimitOverview extends Observable {
  plans = new Map<string, BotPlan>()
  private loadedAt = new Map<string, number>()
  private loading = new Set<string>()

  constructor(
    private readonly agents: () => Contact[],
    private readonly fetch: PlanFetch,
    private readonly now: () => number = Date.now,
    /** How long to wait before asking again for a Bot the gateway had no numbers for yet. */
    private readonly retryAfterMs = 10_000
  ) {
    super()
  }

  /** Reads plans with `model.options` on the gateway's socket. */
  static onGateway(agents: () => Contact[], rpc: RPCSource): PlanLimitOverview {
    return new PlanLimitOverview(agents, async (profile) => {
      const link = rpc()
      if (!link) throw new Disconnected()
      return planFrom(await link.request('model.options', { profile }, 20_000))
    })
  }

  /** Logins with limits, the fullest first. */
  get accounts(): PlanAccount[] {
    const groups: Array<{ provider: ModelProvider; bots: Contact[] }> = []
    for (const bot of this.agents()) {
      const plan = this.plans.get(profileOf(bot))
      if (!plan || plan.provider.limits.length === 0) continue
      const group = groups.find((item) => sameLogin(item.provider, plan.provider))
      if (group) {
        group.provider = newer(group.provider, plan.provider)
        group.bots.push(bot)
      } else {
        groups.push({ provider: plan.provider, bots: [bot] })
      }
    }
    const fullest = (provider: ModelProvider) => Math.max(0, ...provider.limits.map((limit) => limit.usedPercent))
    return groups
      .map((group) => ({ id: [group.provider.slug, ...group.bots.map((bot) => bot.id)].join('|'), ...group }))
      .sort((a, b) => fullest(b.provider) - fullest(a.provider))
  }

  /** The fullest limit near or past its end among `members`, with every member it stops. */
  warning(members: Contact[]): RoomPlanWarning | null {
    const warned = members.flatMap((member) => {
      const plan = this.plans.get(profileOf(member))
      const warning = plan ? planLimitWarning(plan.provider, plan.model) : null
      return warning ? [{ member, warning }] : []
    })
    const worst = warned.reduce<PlanLimitWarning | null>((max, item) => (max === null || item.warning.limit.usedPercent > max.limit.usedPercent ? item.warning : max), null)
    if (!worst) return null
    return { warning: worst, members: warned.filter((item) => item.warning.dismissKey === worst.dismissKey).map((item) => item.member) }
  }

  /** Every limit near or past its end, the fullest first, with the Bots it stops. One login can have several: a limit can be one model family's. */
  get warnings(): RoomPlanWarning[] {
    const all = this.accounts.flatMap(({ provider, bots }) => {
      const found = new Map<string, RoomPlanWarning>()
      for (const bot of bots) {
        const warning = planLimitWarning(provider, this.plans.get(profileOf(bot))?.model)
        if (!warning) continue
        const same = found.get(warning.dismissKey)
        if (same) same.members.push(bot)
        else found.set(warning.dismissKey, { warning, members: [bot] })
      }
      return [...found.values()]
    })
    return all.sort((a, b) => b.warning.limit.usedPercent - a.warning.limit.usedPercent)
  }

  /**
   * Loads the limits of `bots` (every Bot when absent) whose numbers are over five minutes old. A Bot
   * the gateway had no numbers for is asked once more shortly after: Hermes fetches them in the
   * background the first time it's asked.
   */
  async refresh(bots?: Contact[]) {
    const profiles = (bots ?? this.agents()).map(profileOf)
    const due = profiles.filter((profile) => {
      const loaded = this.loadedAt.get(profile)
      return !this.loading.has(profile) && (loaded === undefined || this.now() - loaded >= 5 * 60_000)
    })
    const firstTime = due.filter((profile) => !this.loadedAt.has(profile))
    await this.load(due)
    const empty = firstTime.filter((profile) => (this.plans.get(profile)?.provider.limits.length ?? 0) === 0)
    if (empty.length === 0) return
    await new Promise((resolve) => setTimeout(resolve, this.retryAfterMs))
    await this.load(empty)
  }

  private async load(profiles: string[]) {
    if (profiles.length === 0) return
    for (const profile of profiles) this.loading.add(profile)
    const results = await Promise.allSettled(profiles.map((profile) => this.fetch(profile)))
    results.forEach((result, index) => {
      const profile = profiles[index]!
      this.loading.delete(profile)
      // A Bot that doesn't answer keeps what it had; one with no provider has nothing to show.
      if (result.status !== 'fulfilled' || !result.value) return
      this.plans.set(profile, result.value)
      this.loadedAt.set(profile, this.now())
    })
    this.changed()
  }

  /** The demo: these plans, as if loaded. */
  showDemo(plans: Map<string, BotPlan>) {
    this.plans = plans
    for (const profile of plans.keys()) this.loadedAt.set(profile, Number.MAX_SAFE_INTEGER / 2)
    this.changed()
  }
}

/** The Bot's current provider row from a `model.options` answer. */
export function planFrom(result: unknown): BotPlan | null {
  const options = parseModelOptions(result)
  const provider = options.providers.find((item) => item.slug === options.provider)
  return provider ? { provider, model: options.model } : null
}

/**
 * Whether two Bots' readings come from one login. Each profile's numbers are read at their own
 * moment, so the percentages and reset times of one login drift apart a little; another login's
 * limits reset at another time.
 */
export function sameLogin(a: ModelProvider, b: ModelProvider): boolean {
  if (a.slug !== b.slug || a.limits.map((limit) => limit.label).join('\n') !== b.limits.map((limit) => limit.label).join('\n')) return false
  return a.limits.every((limit, index) => {
    const other = b.limits[index]!
    // A limit with no reset time yet (no session running) says nothing either way.
    if (limit.resetsAt === undefined || other.resetsAt === undefined) return true
    return Math.abs(limit.resetsAt - other.resetsAt) <= 10 * 60_000
  })
}

/** One login's limits from two readings: the higher of each, since use only grows until a limit resets. */
export function newer(a: ModelProvider, b: ModelProvider): ModelProvider {
  return { ...a, limits: a.limits.map((limit, index) => (limit.usedPercent >= (b.limits[index]?.usedPercent ?? 0) ? limit : b.limits[index]!)) }
}
