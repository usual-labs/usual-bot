/**
 * Port of HermesKit/Stores/AppModel.swift's "Profile panel" (`routines(for:)`, `skills(for:)`,
 * `apps(for:)`, `connectors(for:)`), its `usage`, `planLimits` and `runningRoutines`, and the parts of
 * `route`, `moveAgent` and `forgetAgent` that keep them: the lists a Bot's profile shows, made once per
 * Bot and kept while the gateway is in use.
 *
 * Each gateway model gets one (`profileFeatures(model)`), made when first asked for. A Bot renamed on
 * the gateway or gone drops its lists, which reload when next opened; `cron.changed` reloads the
 * routine lists that are loaded.
 */
import { type Contact, profileOf } from '@/model/contact'
import { attachToGateways } from '@/model/gateway/attachments'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { ConnectorList } from '@/model/apps/ConnectorList'
import { MCPServerList } from '@/model/apps/MCPServerList'
import { profilePath } from '@/model/profile/http'
import { parseGatewayStatus } from '@/model/gatewayStatus'
import { GatewayRoutines } from '@/model/routines/backend'
import { featuresOf, type RoutineFeatures } from '@/model/routines/features'
import { RoutineList } from '@/model/routines/RoutineList'
import { RunningRoutines } from '@/model/routines/RunningRoutines'
import { SkillList } from '@/model/skills/SkillList'
import { PlanLimitOverview } from '@/model/usage/PlanLimitOverview'
import { UsageOverview } from '@/model/usage/UsageOverview'
import { parseUsageReport } from '@/model/usage/usageReport'

/** How the demo makes each list instead of asking a gateway (`src/demo/profile.ts`). */
export interface DemoLists {
  routines(profile: string): RoutineList
  skills(profile: string): SkillList
  apps(profile: string): MCPServerList
  connectors(profile: string): ConnectorList
}

export class ProfileFeatures {
  private routineLists = new Map<string, RoutineList>()
  private skillLists = new Map<string, SkillList>()
  private appLists = new Map<string, MCPServerList>()
  private connectorLists = new Map<string, ConnectorList>()
  /** Token use across Bots, for Settings › Usage. */
  usage: UsageOverview
  /** Each Bot's subscription limits, for Settings › Usage and rooms. */
  planLimits: PlanLimitOverview
  /** Which Bots have a routine running right now; tells the sidebar through `setRunningRoutines`. */
  readonly running: RunningRoutines
  /** The demo's lists. */
  demo: DemoLists | null = null
  /** The gateway's Hermes version, read once for what its cron routes take (`routineFeatures()`). */
  private featureRead: Promise<RoutineFeatures | null> | null = null

  constructor(readonly model: GatewayModel) {
    const agents = () => model.contacts.filter((contact) => contact.kind === 'agent')
    const http = () => (model.onlineLink ? model.http : null)
    this.usage = new UsageOverview(agents, async (profile, days) => {
      const online = http()
      if (!online) throw new Error('Not connected to the gateway. Try again once it’s back.')
      // Hermes reads every session in the period, which takes a while on a big store.
      return parseUsageReport(await online(profilePath('/api/analytics/usage', profile).replace('?', `?days=${days}&`)))
    })
    this.planLimits = PlanLimitOverview.onGateway(agents, () => model.onlineLink)
    this.running = new RunningRoutines(
      async () => {
        const online = http()
        if (!online) throw new Error('offline')
        return online('/api/cron/jobs?profile=all')
      },
      (profiles) => model.setRunningRoutines(profiles)
    )
    model.events.on('agentMoved', ({ from }) => this.drop(from))
    model.events.on('agentForgotten', (id) => this.drop(id))
    model.events.on('event', (event) => {
      if ((event.type as string) !== 'cron.changed') return
      // Jobs changed somewhere on the gateway: reload the lists that are loaded.
      for (const list of this.routineLists.values()) if (list.phase === 'ready') void list.refresh()
      if (!model.isDemo) this.running.read()
    })
  }

  /** The routines of `contact`'s profile. Call `refresh()` to load them. */
  routines(contact: Contact): RoutineList {
    let list = this.routineLists.get(contact.id)
    if (!list) {
      const profile = profileOf(contact)
      list =
        this.demo?.routines(profile) ??
        new RoutineList(profile, new GatewayRoutines(profile, () => (this.model.onlineLink ? this.model.http : null), () => this.routineFeatures()))
      // A run started here shows its Bot working without waiting for the next read.
      if (!this.model.isDemo) list.onRunsChanged = () => this.running.read()
      this.routineLists.set(contact.id, list)
    }
    return list
  }

  /**
   * What the gateway's cron routes take, from the Hermes version `/api/status` names. Read once per
   * gateway; `null` when it couldn't be read, so the list asks again next time.
   */
  routineFeatures(): Promise<RoutineFeatures | null> {
    const http = this.model.onlineLink ? this.model.http : null
    if (!this.featureRead && http) {
      const read = http<unknown>('/api/status').then(
        (body) => featuresOf(parseGatewayStatus(body).version),
        () => null
      )
      this.featureRead = read
      void read.then((features) => {
        if (!features && this.featureRead === read) this.featureRead = null
      })
    }
    return this.featureRead ?? Promise.resolve(null)
  }

  /** The skills of `contact`'s profile. Call `refresh()` to load them. */
  skills(contact: Contact): SkillList {
    let list = this.skillLists.get(contact.id)
    if (!list) {
      const profile = profileOf(contact)
      list = this.demo?.skills(profile) ?? new SkillList(profile, () => (this.model.onlineLink ? this.model.http : null))
      this.skillLists.set(contact.id, list)
    }
    return list
  }

  /** The MCP servers ("apps") of `contact`'s profile. Call `refresh()` to load them. */
  apps(contact: Contact): MCPServerList {
    let list = this.appLists.get(contact.id)
    if (!list) {
      const profile = profileOf(contact)
      list =
        this.demo?.apps(profile) ??
        new MCPServerList(profile, {
          http: () => (this.model.onlineLink ? this.model.http : null),
          rpc: () => this.model.onlineLink,
          sessionId: () => this.model.existingThread(this.model.currentId(contact.id))?.sessionId ?? null,
          isUnencrypted: () => isUnencrypted(this.model.summary.address)
        })
      this.appLists.set(contact.id, list)
    }
    return list
  }

  /** The apps `contact`'s profile connects through the Nous Portal. Call `refresh()` to load them. */
  connectors(contact: Contact): ConnectorList {
    let list = this.connectorLists.get(contact.id)
    if (!list) {
      const profile = profileOf(contact)
      list = this.demo?.connectors(profile) ?? new ConnectorList(profile, () => this.model.onlineLink)
      this.connectorLists.set(contact.id, list)
    }
    return list
  }

  /** A Bot renamed on the gateway or gone: its lists reload when next opened. */
  private drop(id: string) {
    this.routineLists.delete(id)
    this.skillLists.delete(id)
    this.appLists.delete(id)
    this.connectorLists.delete(id)
  }
}

const features = new WeakMap<GatewayModel, ProfileFeatures>()

/** The profile lists, usage and running routines of a gateway model. */
export function profileFeatures(model: GatewayModel): ProfileFeatures {
  let found = features.get(model)
  if (!found) {
    found = new ProfileFeatures(model)
    features.set(model, found)
  }
  return found
}

/**
 * A key or token would cross a network unencrypted on the way to the gateway: plain http from this
 * browser to our server (other than on this machine), or from our server to the gateway. Either
 * hop could be read; it's safe only inside a tunnel such as Tailscale.
 */
export function isUnencrypted(gatewayAddress: string): boolean {
  if (gatewayAddress.toLowerCase().startsWith('http:')) return true
  // The phone's app has a `window` and no address of its own: it dials the gateway itself.
  if (typeof window === 'undefined' || !window.location) return false
  const { protocol, hostname } = window.location
  return protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname) && !hostname.endsWith('.localhost')
}

// Routines running anywhere on the gateway show their Bots working: read with every roster read
// while the gateway is in use, and forgotten when it isn't.
attachToGateways((model) => {
  const { running } = profileFeatures(model)
  const stopReading = model.events.on('rosterRead', () => running.readIfDue())
  return () => {
    stopReading()
    running.clear()
  }
})
