/**
 * Port of HermesKit/Push/PushSettings+Alerts.swift: each Bot Chat's and room's notification level
 * and mute (`ChatAlerts`), for one gateway.
 *
 * The usual-bot plugin keeps them on the gateway from 0.17.0 (`PUT /alerts/<chat>`, `alerts` in
 * `GET /settings`), and skips the pushes they turn off for every device. With an older plugin, or
 * none, this browser keeps them for itself: its own alerts leave out what they silence, and the
 * plugin hears the chats silenced outright as this browser's mute list, which every plugin with Web
 * Push honours. A level of "Only When It Needs Me" can't be said that way, so with an older plugin
 * its pushes still come.
 *
 * They replace the web's per-browser mute list (`muted.<gateway>`): what that held becomes "muted
 * until you turn it back on" the first time a gateway's rules load.
 */
import type { GatewayHTTP } from '@/gateway/http'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import {
  type AlertLevel,
  allAlerts,
  allows,
  alertsBody,
  type ChatAlerts,
  isAll,
  isMuted,
  isQuiet,
  type MuteLength,
  muteEnd,
  parseAlertEntries,
  parseAlerts,
  sameAlerts,
  settled
} from '@/model/notifications/chatAlerts'
import { mutedKey } from '@/model/notifications/choices'
import { Observable } from '@/model/observable'
import type { PluginStatus } from '@/model/plugin'
import { thisDevice } from '@/lib/desktop'

export const alertRulesKey = (gatewayId: string) => `chatAlerts.${gatewayId}`

interface Stored {
  onGateway?: boolean
  chats?: Record<string, unknown>
}

/** Where a gateway's rules are kept in this browser; tests pass a map. */
export interface AlertRuleStore {
  load(gatewayId: string): Stored | null
  save(gatewayId: string, stored: Stored | null): void
  /** The old per-browser mute list, which the rules replace: read once, then gone. */
  takeLegacyMutes(gatewayId: string): string[]
}

export const browserAlertRuleStore: AlertRuleStore = {
  load: (gatewayId) => local.getJSON<Stored | null>(alertRulesKey(gatewayId), null),
  save: (gatewayId, stored) => local.setJSON(alertRulesKey(gatewayId), stored ?? undefined),
  takeLegacyMutes(gatewayId) {
    const list = local.getJSON<unknown>(mutedKey(gatewayId), null)
    if (list === null) return []
    local.set(mutedKey(gatewayId), null)
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : []
  }
}

/** Browsers run a timeout longer than about 24 days at once; a far end is looked at again daily. */
const longestWaitMs = 24 * 3600_000

export class ChatAlertRules extends Observable {
  chats = new Map<string, ChatAlerts>()
  /** The gateway keeps them for every device (plugin 0.17.0 and later). Until it says, what this browser saw last. */
  onGateway = false
  /** The gateway answered since the page opened, so where the rules are kept is known. Until then they can't change. */
  isSettled = false
  /** Reads the clock; tests set it. */
  now: () => number = Date.now

  private gatewayId: string | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  /** Old mutes not yet on a gateway that keeps rules. */
  private legacy: string[] = []

  constructor(
    private readonly http: () => GatewayHTTP | null = () => null,
    private readonly path: () => string = () => '/api/plugins/usual-bot',
    private readonly store: AlertRuleStore = browserAlertRuleStore
  ) {
    super()
  }

  alerts(chat: string): ChatAlerts {
    const rules = this.chats.get(chat)
    return rules ? settled(rules, this.now()) : allAlerts
  }

  /** Whether a notification from this chat gets through now. `needsYou` is a prompt waiting on you or a run that failed. */
  allows(chat: string, needsYou: boolean): boolean {
    const rules = this.chats.get(chat)
    return rules ? allows(rules, needsYou, this.now()) : true
  }

  /** Something stops some of this chat's notifications: the sidebar's mark. */
  isQuiet(chat: string): boolean {
    const rules = this.chats.get(chat)
    return rules ? isQuiet(rules, this.now()) : false
  }

  /** Chats silenced outright now, for an older plugin's mute list. Empty when the gateway keeps the rules: it skips those pushes itself. */
  silenced(): string[] {
    if (this.onGateway) return []
    const now = this.now()
    return [...this.chats]
      .filter(([, rules]) => isMuted(rules, now) || rules.level === 'none')
      .map(([chat]) => chat)
      .sort()
  }

  /** Why the level and mute apply to this browser alone, or `null` when every device shares them. */
  hereOnly(plugin: Pick<PluginStatus, 'phase'>): string | null {
    if (this.onGateway) return null
    const here = thisDevice ? `This applies to ${thisDevice} only.` : 'This applies to this browser only.'
    if (plugin.phase === 'notInstalled') return `${here} Install the Usual Bot plugin on your gateway to keep it the same on every device.`
    return `${here} Update the Usual Bot plugin on your gateway to keep it the same on every device.`
  }

  // MARK: - Changing

  setLevel(chat: string, level: AlertLevel): Promise<void> {
    return this.setAlerts(chat, { ...this.alerts(chat), level })
  }

  /** Mutes a chat for `length`, or unmutes it with `null`, keeping its level. */
  mute(chat: string, length: MuteLength | null): Promise<void> {
    const until = length ? muteEnd(length, this.now()) : undefined
    const { level } = this.alerts(chat)
    return this.setAlerts(chat, length ? { level, muted: true, ...(until !== undefined ? { until } : {}) } : { level, muted: false })
  }

  /** Saves a chat's rules where they're kept: on the gateway, for every device, or else here. Not before the gateway has said which. */
  async setAlerts(chat: string, rules: ChatAlerts): Promise<void> {
    if (!this.isSettled) throw new Error('Connect to your gateway to change this.')
    const next = settled(rules, this.now())
    if (this.onGateway && this.gatewayId) {
      const http = this.http()
      if (!http) throw new Error('Connect to your gateway to change this.')
      const saved = parseAlerts(await http(`${this.path()}/alerts/${encodeURIComponent(chat)}`, { method: 'PUT', body: alertsBody(next) }))
      this.put(chat, saved)
    } else {
      this.put(chat, next)
    }
  }

  private put(chat: string, rules: ChatAlerts) {
    const chats = new Map(this.chats)
    if (isAll(rules, this.now())) chats.delete(chat)
    else chats.set(chat, rules)
    this.show(chats, this.onGateway)
  }

  /** A Bot renamed on the gateway keeps its rules. On the gateway the plugin moves them itself. */
  renameAgent(from: string, to: string) {
    const rules = this.chats.get(from)
    if (!rules || this.onGateway) return
    const chats = new Map(this.chats)
    chats.delete(from)
    chats.set(to, rules)
    this.show(chats, false)
  }

  /** A chat that's gone. */
  forget(chat: string) {
    if (!this.chats.has(chat) || this.onGateway) return
    const chats = new Map(this.chats)
    chats.delete(chat)
    this.show(chats, false)
  }

  // MARK: - Where they're kept

  /** This gateway's rules as this browser last saw them, before the gateway answers. */
  load(gatewayId: string) {
    this.gatewayId = gatewayId
    const stored = this.store.load(gatewayId)
    const chats = new Map<string, ChatAlerts>()
    for (const [chat, rules] of Object.entries(stored?.chats ?? {})) chats.set(chat, parseAlerts(rules))
    this.legacy = this.store.takeLegacyMutes(gatewayId)
    for (const chat of this.legacy) if (!chats.has(chat)) chats.set(chat, { level: 'all', muted: true })
    this.show(chats, stored?.onGateway === true)
  }

  /**
   * What the gateway answered: its rules, or `null` from a plugin that doesn't keep them (or no
   * plugin), which leaves this browser with its own.
   */
  heard(entries: Map<string, ChatAlerts> | null) {
    this.isSettled = true
    if (entries) {
      const now = this.now()
      const chats = new Map([...entries].filter(([, rules]) => !isAll(rules, now)))
      const moving = this.legacy.filter((chat) => !chats.has(chat))
      this.legacy = []
      this.show(chats, true)
      // Muted here before the gateway kept rules: muted for every device now.
      for (const chat of moving) void this.setAlerts(chat, { level: 'all', muted: true }).catch(() => undefined)
    } else if (this.onGateway) {
      // The plugin went back to an older one: start from this browser's own again.
      this.show(new Map(), false)
    } else {
      this.show(this.chats, false)
    }
  }

  /** The demo's rules, which aren't saved. */
  showDemo(chats: Record<string, ChatAlerts>) {
    this.gatewayId = null
    this.isSettled = true
    this.show(new Map(Object.entries(chats)), true)
  }

  stop() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private show(chats: Map<string, ChatAlerts>, onGateway: boolean) {
    const same = onGateway === this.onGateway && chats.size === this.chats.size && [...chats].every(([chat, rules]) => {
      const known = this.chats.get(chat)
      return known !== undefined && sameAlerts(known, rules)
    })
    this.chats = chats
    this.onGateway = onGateway
    this.scheduleExpiry()
    if (this.gatewayId) {
      this.store.save(this.gatewayId, chats.size || onGateway ? { onGateway, chats: Object.fromEntries(chats) } : null)
    }
    if (!same) this.changed()
  }

  /** Wakes when the next mute ends, so the sidebar's mark, the menus and an older plugin's mute list go with it. */
  private scheduleExpiry() {
    this.stop()
    const now = this.now()
    const ends = [...this.chats.values()].filter((rules) => isMuted(rules, now) && rules.until !== undefined).map((rules) => rules.until!)
    if (!ends.length) return
    const wait = Math.min(Math.max(Math.min(...ends) - now, 0) + 500, longestWaitMs)
    this.timer = setTimeout(() => {
      this.timer = null
      this.scheduleExpiry()
      this.changed()
    }, wait)
  }
}

/** The plugin's `alerts`, or `null` from one that doesn't keep them; `undefined` before it's been read. */
export function pluginAlerts(plugin: Pick<PluginStatus, 'phase' | 'settings'>): Map<string, ChatAlerts> | null | undefined {
  if (plugin.phase === 'notInstalled') return null
  if (plugin.phase !== 'ready' || !plugin.settings) return undefined
  return parseAlertEntries(plugin.settings.alerts)
}

const rules = new WeakMap<GatewayModel, ChatAlertRules>()

/**
 * The notification rules of a gateway model, loaded the first time they're asked for. Each read of
 * the plugin (every time the link comes up) says again where they're kept and what they are.
 */
export function alertsOf(model: GatewayModel): ChatAlertRules {
  const found = rules.get(model)
  if (found) return found
  const made = new ChatAlertRules(
    () => (model.onlineLink ? model.http : null),
    () => model.plugin.path
  )
  rules.set(model, made)
  if (model.isDemo) {
    // As if the gateway had this build's plugin, which keeps them.
    made.showDemo({})
  } else {
    made.load(model.id)
    const read = () => {
      const entries = pluginAlerts(model.plugin)
      if (entries !== undefined) made.heard(entries)
    }
    read()
    model.plugin.subscribe(read)
  }
  made.subscribe(() => model.sidebarChanged())
  model.events.on('agentMoved', ({ from, to }) => made.renameAgent(from, to))
  model.events.on('agentForgotten', (id) => made.forget(id))
  return made
}

// Signing out forgets them, as the Mac's `forgetAlerts` does; the gateway keeps its own.
GatewayStore.onWipe((gatewayId) => {
  browserAlertRuleStore.save(gatewayId, null)
  local.set(mutedKey(gatewayId), null)
})
