/**
 * Port of HermesKit/Stores/AppModel+Gateways.swift and SavedGateways.swift, with the sign-in side
 * of AppModel.swift (`signOut`, `signInEnded`).
 *
 * The gateways this deployment is signed in to, at most two, and the one in use. As on the Mac, one
 * is in use at a time and the one you leave disconnects fully; this browser keeps its offline copy,
 * drafts and folding for coming back (decisions.md › Gateways). The sign-ins live on our server, so
 * every browser of the deployment sees the same gateways; which one is in use is this browser's.
 */
import { type AppInfo, type GatewaySummary, MAX_GATEWAYS } from '@shared/api'
import { api } from '@/api'
import { describeError } from '@/gateway/errors'
import { local } from '@/lib/storage'
import type { AgentAlert } from '@/model/chat/cachedThread'
import type { Contact } from '@/model/contact'
import { Emitter } from '@/model/emitter'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { type OfflineCache, offlineCache } from '@/model/offline/OfflineCache'
import { Observable } from '@/model/observable'
import { thisDevice } from '@/lib/desktop'

/** The calls to our server the app model makes; tests pass a fake. */
export interface AppApi {
  app(): Promise<AppInfo>
  renameGateway(id: string, name: string): Promise<GatewaySummary>
  signOut(id: string): Promise<void>
  removeGateway(id: string): Promise<void>
}

export interface AppModelOptions {
  api?: AppApi
  cache?: OfflineCache
  /** Makes the model of the gateway in use. The demo and tests pass their own. */
  makeGateway?: (summary: GatewaySummary, app: AppModel) => GatewayModel
  /** The demo's made-up gateways, instead of the server's. */
  gateways?: GatewaySummary[]
}

/** Why the connect screen shows while a gateway is signed in: adding one, or one whose sign-in ended. */
export interface ConnectState {
  /** The gateway asking to be signed in to again, or `null` for Add Gateway. */
  gatewayId: string | null
  /** What happened, in words; `null` when you chose to add a gateway. */
  problem: string | null
}

export interface AppModelEvents {
  /** A Bot or room said something you aren't looking at, on the gateway in use. */
  alert: { gatewayId: string; contact: Contact; alert: AgentAlert }
  alertWithdrawn: { gatewayId: string; id: string }
  /** You've seen a chat, or left a gateway (`contactId: null`): what was said about it can go. */
  alertsCleared: { gatewayId: string; contactId: string | null }
  /** The gateway in use changed; `null` when there's none. */
  activeChanged: GatewayModel | null
  /** A sign-in in this browser added a gateway, now in use: what the Welcome's choice leads to follows (`firstRun.ts`). */
  gatewayAdded: GatewaySummary
}

const activeKey = 'activeGateway'
/** The gateways this browser has kept anything for, so it can wipe one signed out elsewhere. */
const knownKey = 'knownGateways'

export class AppModel extends Observable {
  info: AppInfo
  readonly isDemo: boolean
  /** Every gateway the server knows, signed in or not. */
  gateways: GatewaySummary[]
  /** The gateway in use, or `null` while none is (the connect screen). */
  active: GatewayModel | null = null
  /** Where Cancel on the connect screen goes back to: the gateway in use before Add Gateway, or the other one after a sign-in ended. */
  returnGatewayId: string | null = null
  /** Set while the connect screen shows over a signed-in deployment. */
  connect: ConnectState | null = null
  /** Gateways not in use that have notifications waiting (`showNews`). */
  gatewaysWithNews = new Set<string>()
  /** Why the last reload, rename or sign-out failed, in words. Clear it once shown. */
  problem: string | null = null
  /** Whether the gateway in use here is the one this browser opens on next: not in a chat's own window. */
  keepsChoice = true
  readonly events = new Emitter<AppModelEvents>()

  private readonly api: AppApi
  private readonly cache: OfflineCache
  private readonly makeGateway: (summary: GatewaySummary, app: AppModel) => GatewayModel
  /** The demo's made-up gateways, which come back once both are signed out of: the demo never ends. */
  private readonly demoGateways: GatewaySummary[] | null
  private unwire: (() => void) | null = null

  constructor(info: AppInfo, options: AppModelOptions = {}) {
    super()
    this.info = info
    this.isDemo = info.demo
    this.api = options.api ?? api
    this.cache = options.cache ?? offlineCache
    this.gateways = options.gateways ?? info.gateways
    this.demoGateways = info.demo ? this.gateways : null
    this.makeGateway = options.makeGateway ?? ((summary) => new GatewayModel({ summary, cache: this.cache }))
  }

  /** Reads what the server knows, for a real deployment. The demo is made by `createDemoApp`. */
  static async load(options: AppModelOptions = {}): Promise<AppModel> {
    return new AppModel(await (options.api ?? api).app(), options)
  }

  /** Forgets what this browser kept for gateways signed out elsewhere, then opens the one in use last time. */
  start() {
    void this.forgetSignedOut()
    const signedIn = this.signedIn
    const stored = this.isDemo ? null : local.get(activeKey)
    const next = signedIn.find((gateway) => gateway.id === stored) ?? signedIn[0]
    if (next) this.activate(next)
    this.changed()
  }

  /** Leaves the gateway in use, for when the page goes. */
  stop() {
    this.leave()
  }

  // MARK: - Reading

  get signedIn(): GatewaySummary[] {
    return this.gateways.filter((gateway) => gateway.signedIn)
  }

  get activeGateway(): GatewaySummary | null {
    return this.active ? (this.gateways.find((gateway) => gateway.id === this.active!.id) ?? this.active.summary) : null
  }

  /** The connect screen shows: nothing signed in, Add Gateway, or a sign-in that ended. Never in the demo. */
  get showsConnect(): boolean {
    return !this.isDemo && (this.connect !== null || this.active === null)
  }

  get canAddGateway(): boolean {
    return !this.isDemo && this.connect === null && this.signedIn.length < MAX_GATEWAYS
  }

  /** The gateway's model while it's the one in use. */
  gateway(id: string): GatewayModel | null {
    return this.active?.id === id ? this.active : null
  }

  // MARK: - Switching

  /** Disconnects from the gateway in use and goes to `id`, from its offline copy while it connects. */
  switchTo(id: string) {
    const next = this.signedIn.find((gateway) => gateway.id === id)
    if (!next) return
    if (this.connect === null && this.active?.id === id) return
    this.activate(next)
  }

  /** Leaves the gateway in use for the connect screen, which then offers Cancel to go back. */
  addGateway() {
    if (!this.canAddGateway || !this.active) return
    this.returnGatewayId = this.active.id
    this.leave()
    this.connect = { gatewayId: null, problem: null }
    this.changed()
  }

  /** Back to the gateway you were using before Add Gateway, or the other one after a sign-in ended. */
  cancelAddingGateway() {
    if (this.returnGatewayId) this.switchTo(this.returnGatewayId)
  }

  /**
   * Reads the server's gateways again, after the connect screen signed in or added one. A gateway
   * signed in just now is put in use; one signed out elsewhere is forgotten here.
   */
  async reload() {
    let info: AppInfo
    try {
      info = await this.api.app()
    } catch (error) {
      this.problem = describeError(error)
      this.changed()
      return
    }
    const before = new Set(this.signedIn.map((gateway) => gateway.id))
    this.info = info
    if (!this.isDemo) this.gateways = info.gateways
    void this.forgetSignedOut()
    const active = this.active
    const summary = active ? this.gateways.find((gateway) => gateway.id === active.id) : undefined
    if (active && summary) active.summary = summary
    const added = this.signedIn.find((gateway) => !before.has(gateway.id))
    if (added) {
      this.activate(added)
      this.events.emit('gatewayAdded', added)
    } else if (active && !summary?.signedIn) {
      await this.signInEnded(active.id, thisDevice ? 'You were signed out of this gateway. Sign in again.' : 'You were signed out of this gateway, perhaps in another browser. Sign in again.')
      return
    } else if (!this.active && this.connect === null && this.signedIn[0]) {
      this.activate(this.signedIn[0])
    }
    this.changed()
  }

  /** The name this deployment shows for a gateway; empty goes back to its address. */
  async rename(id: string, name: string) {
    const trimmed = name.trim()
    const gateway = this.gateways.find((item) => item.id === id)
    if (!gateway || gateway.name === trimmed) return
    try {
      const renamed = this.isDemo ? { ...gateway, name: trimmed || new URL(gateway.address).host } : await this.api.renameGateway(id, trimmed)
      this.gateways = this.gateways.map((item) => (item.id === id ? renamed : item))
      if (this.active?.id === id) this.active.summary = renamed
    } catch (error) {
      this.problem = describeError(error)
    }
    this.changed()
  }

  /**
   * Signs out of a gateway (the one in use by default) for every browser of this deployment, and
   * deletes what this browser kept for it; then goes on to the other one, if there is one. As on
   * the Mac, signing out takes the gateway off the list.
   */
  async signOut(id = this.active?.id) {
    if (!id) return
    this.events.emit('alertsCleared', { gatewayId: id, contactId: null })
    if (this.active?.id === id) {
      const model = this.active
      this.leave()
      await model.forget()
    } else {
      await GatewayStore.wipe(id, this.cache)
    }
    this.gateways = this.gateways.filter((gateway) => gateway.id !== id)
    if (!this.isDemo) {
      try {
        await this.api.signOut(id)
        await this.api.removeGateway(id)
      } catch (error) {
        this.problem = describeError(error)
      }
    }
    if (this.returnGatewayId === id) this.returnGatewayId = null
    this.connect = null
    if (this.demoGateways && !this.signedIn.length) this.gateways = this.demoGateways
    const next = this.signedIn[0]
    if (next) this.activate(next)
    else if (!this.isDemo && this.keepsChoice) local.set(activeKey, null)
    this.changed()
  }

  /** Marks gateways not in use as having notifications waiting; the demo shows its own. */
  showNews(ids: Iterable<string>) {
    const news = new Set([...ids].filter((id) => id !== this.active?.id))
    if (news.size === this.gatewaysWithNews.size && [...news].every((id) => this.gatewaysWithNews.has(id))) return
    this.gatewaysWithNews = news
    this.changed()
  }

  clearProblem() {
    if (this.problem === null) return
    this.problem = null
    this.changed()
  }

  // MARK: - Internals

  private activate(summary: GatewaySummary) {
    this.connect = null
    this.returnGatewayId = null
    if (this.active?.id === summary.id) return this.changed()
    this.leave()
    if (!this.isDemo && this.keepsChoice) local.set(activeKey, summary.id)
    const model = this.makeGateway(summary, this)
    this.active = model
    if (this.gatewaysWithNews.delete(summary.id)) this.gatewaysWithNews = new Set(this.gatewaysWithNews)
    this.unwire = this.wire(model)
    void model.start()
    this.events.emit('activeChanged', model)
    this.changed()
  }

  private wire(model: GatewayModel): () => void {
    const gatewayId = model.id
    const offs = [
      model.events.on('alert', ({ contact, alert }) => this.events.emit('alert', { gatewayId, contact, alert })),
      model.events.on('alertWithdrawn', (id) => this.events.emit('alertWithdrawn', { gatewayId, id })),
      model.events.on('alertsCleared', (contactId) => this.events.emit('alertsCleared', { gatewayId, contactId })),
      model.events.on('signInEnded', (problem) => void this.signInEnded(gatewayId, problem))
    ]
    return () => offs.forEach((off) => off())
  }

  /** Lets go of the gateway in use; its model saves what this browser keeps. */
  private leave() {
    const model = this.active
    if (!model) return
    this.active = null
    this.unwire?.()
    this.unwire = null
    model.stop()
    this.events.emit('activeChanged', null)
  }

  /**
   * The gateway wants you to sign in again: what this browser kept for it goes, and the connect
   * screen asks, with Cancel going to the other gateway if there is one. Our server keeps the
   * gateway, signed out, so signing in again is one step.
   */
  private async signInEnded(id: string, problem: string) {
    const other = this.signedIn.find((gateway) => gateway.id !== id)
    this.events.emit('alertsCleared', { gatewayId: id, contactId: null })
    if (this.active?.id === id) {
      const model = this.active
      this.leave()
      await model.forget()
    } else {
      await GatewayStore.wipe(id, this.cache)
    }
    this.gateways = this.gateways.map((gateway) => (gateway.id === id ? { ...gateway, signedIn: false } : gateway))
    this.returnGatewayId = other?.id ?? null
    this.connect = { gatewayId: id, problem }
    this.changed()
  }

  /** Deletes what this browser kept for gateways no longer signed in, here or in another browser. */
  private async forgetSignedOut() {
    if (this.isDemo) return
    const signedIn = this.signedIn.map((gateway) => gateway.id)
    const known = local.getJSON<unknown>(knownKey, [])
    for (const id of Array.isArray(known) ? known : []) {
      if (typeof id === 'string' && !signedIn.includes(id)) await GatewayStore.wipe(id, this.cache)
    }
    local.setJSON(knownKey, signedIn)
    await this.cache.keepOnly(signedIn)
  }
}
