/**
 * The settings you chose to have the same on all your devices, for the gateway in use, whose plugin keeps
 * them (`Integrations/usual-bot/synced.py`). This device's own copy is the one the app reads, so without the gateway
 * everything works as it did; this brings the two together as the link comes up, and as either changes.
 *
 * Each setting carries when it was last changed, and the newest wins. A device that begins to follow one takes the
 * gateway's. Which settings sync is chosen once: another device follows by itself, until it's told not to.
 * Chosen for each gateway, as someone else may use the other.
 */
import type { ScoringKeys as SavedKeys } from '@shared/scoring'
import { api } from '@/api'
import { type GatewayHTTP, gatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { uuid } from '@/gateway/json'
import { linkSource } from '@/lib/desktop'
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'
import { UsualPlugin } from '@/model/plugin'
import { scoringKeys } from '@/model/settings/scoringKeys'
import { type SyncedId, type SyncedSetting, syncedSettings, syncedWords } from '@/model/settings/syncedList'

/** A setting's parts, by where `local` keeps them. `null` is the usual. */
export type SyncedValue = Record<string, string | null>
export interface SyncedEntry {
  id: string
  value: SyncedValue
  at: number
  /** When it began to sync: another number, and it was off everywhere in between. */
  since: number
}
export interface SyncedAnswer {
  rev: number
  settings: SyncedEntry[]
}
export type Follow = Record<string, { value: SyncedValue; at: number }>

/** Where the settings are kept for every device: a gateway's plugin, or the demo's. An account could be another. */
export interface SyncedPlace {
  read(): Promise<SyncedAnswer>
  change(device: string, follow: Follow, leave: string[]): Promise<SyncedAnswer>
  /** Brings this device's keys for scoring and the place's together. `joining`: the place's count. */
  keys(joining: boolean): Promise<SavedKeys | null>
}

/** Where this device remembers what it follows; the demo and tests pass a map. */
export interface SyncedMemory {
  getJSON<T>(key: string, fallback: T): T
  setJSON(key: string, value: unknown): void
}

interface Kept {
  /** This device, to the plugin. Its own ID: the one for notifications changes as an iPhone signs up. */
  device: string
  /** The plugin there keeps settings. */
  supported?: boolean
  /** What this device follows. `joining` until the gateway heard. */
  on: Partial<Record<SyncedId, 'joining' | 'following'>>
  /** What it was told not to, with the `since` that was about; `null` while it isn't known. */
  off: Partial<Record<SyncedId, number | null>>
  /** Stopped following, and the gateway hasn't heard. */
  leave: SyncedId[]
}

const keptKey = (gatewayId: string) => `synced.${gatewayId}`
/** Each setting's last value here and when it got it, whichever gateway it's from: it's one setting. */
const changedKey = 'synced.changed'
type Changed = Partial<Record<SyncedId, { at: number; value: SyncedValue }>>

const sendDelayMs = 400
const retryMs = 30_000

export class Synced extends Observable {
  /** What this app can sync. */
  readonly settings: readonly SyncedSetting[] = syncedSettings.filter(({ only }) => !only || only === linkSource)
  private readonly byKey = new Map(this.settings.flatMap((setting) => setting.keys.map((key) => [key, setting])))
  private kept: Kept
  private since = new Map<string, number>()
  /** The gateway's revision the settings were last read at, and the keys. */
  private rev: number | null = null
  private keysRev: number | null = null
  /** The plugin heard what this device follows since the link came up. */
  private hasTold = false
  private isAdopting = false
  /** Left: what's still on its way writes nothing, as the gateway may be wiped. */
  private isStopped = false
  private isRunning = false
  private again = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private stops: Array<() => void> = []

  constructor(
    private readonly gatewayId: string,
    /** `null` while the gateway can't be reached. */
    private readonly place: () => SyncedPlace | null,
    private readonly memory: SyncedMemory = local,
    private readonly now: () => number = Date.now
  ) {
    super()
    const kept = memory.getJSON<Partial<Kept> | null>(keptKey(gatewayId), null)
    this.kept = { device: kept?.device ?? uuid().toLowerCase(), supported: kept?.supported, on: { ...kept?.on }, off: { ...kept?.off }, leave: kept?.leave ?? [] }
  }

  // MARK: - Reading

  get isSupported(): boolean {
    return this.kept.supported === true
  }

  isSynced(id: SyncedId): boolean {
    return this.isSupported && this.kept.on[id] !== undefined
  }

  get count(): number {
    return this.settings.filter(({ id }) => this.isSynced(id)).length
  }

  // MARK: - Choosing

  /** The same on all your devices, or this one's own. */
  choose(ids: readonly SyncedId[], everywhere: boolean) {
    const { on, off } = this.kept
    for (const id of ids) {
      if (everywhere === (on[id] !== undefined)) continue
      if (everywhere) {
        on[id] = 'joining'
        delete off[id]
        this.kept.leave = this.kept.leave.filter((left) => left !== id)
      } else {
        delete on[id]
        off[id] = this.since.get(id) ?? null
        this.kept.leave.push(id)
      }
      if (id === 'shades') this.keysRev = null
    }
    this.save()
    this.changed()
    void this.run()
  }

  // MARK: - Following

  start() {
    this.isStopped = false
    for (const { id } of this.settings) this.note(id)
    const soon = (key: string) => {
      const setting = this.isAdopting ? undefined : this.byKey.get(key)
      if (setting && this.note(setting.id) && this.kept.on[setting.id]) this.runIn(sendDelayMs)
    }
    this.stops = [local.onSet(soon), ...[...this.byKey.keys()].map((key) => local.onChange(key, () => soon(key)))]
    const keysChanged = () => {
      this.keysRev = null
      if (this.kept.on.shades) void this.run()
    }
    this.stops.push(scoringKeys.onKept(keysChanged))
  }

  stop() {
    this.isStopped = true
    for (const stop of this.stops.splice(0)) stop()
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** What the plugin said: its settings' revision, or `null` from one that keeps none. `connected`: as the link came up. */
  heard(rev: number | null, connected = false) {
    const supported = rev !== null
    if (supported !== this.isSupported) {
      this.kept.supported = supported
      this.save()
      this.changed()
    }
    if (connected) this.hasTold = false
    if (supported && (connected || rev !== this.rev)) void this.run()
  }

  private runIn(ms: number) {
    if (this.isStopped) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.run()
    }, ms)
  }

  /** One at a time: what changes meanwhile goes in the next. */
  async run() {
    if (this.isRunning) {
      this.again = true
      return
    }
    this.isRunning = true
    try {
      do {
        this.again = false
        const place = this.isSupported ? this.place() : null
        if (place) await this.bringTogether(place)
      } while (this.again)
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && error.status === 404) this.heard(null)
      else {
        console.info('[usual-bot] Couldn’t sync settings; trying again', error)
        this.runIn(retryMs)
      }
    } finally {
      this.isRunning = false
    }
  }

  private async bringTogether(place: SyncedPlace) {
    let answer = await place.read()
    if (this.isStopped) return
    const isJoiningKeys = this.kept.on.shades !== 'following'
    const { follow, leave } = this.compare(answer)
    if (Object.keys(follow).length || leave.length) answer = await place.change(this.kept.device, follow, leave)
    this.took(answer)
    this.hasTold = true
    const { on } = this.kept
    this.kept.leave = this.kept.leave.filter((id) => !leave.includes(id))
    for (const id of Object.keys(follow) as SyncedId[]) if (on[id]) on[id] = 'following'
    this.save()
    this.changed()
    if (!on.shades || this.keysRev === answer.rev) return
    try {
      const keys = await place.keys(isJoiningKeys)
      this.keysRev = answer.rev
      if (keys) scoringKeys.adopt(keys)
    } catch (error) {
      // The next time has to take the gateway's keys still.
      if (isJoiningKeys && on.shades) {
        on.shades = 'joining'
        this.save()
      }
      throw error
    }
  }

  /** Takes what's newer there, and says what's newer here. */
  private compare(answer: SyncedAnswer): { follow: Follow; leave: SyncedId[] } {
    this.took(answer)
    const { on, off, leave } = this.kept
    const follow: Follow = {}
    for (const setting of this.settings) {
      const { id } = setting
      this.note(id)
      const there = answer.settings.find((entry) => entry.id === id)
      if (!on[id] && there) {
        if (off[id] === null) off[id] = there.since
        if (off[id] === there.since) continue
        // Chosen on another device.
        delete off[id]
        on[id] = 'joining'
      }
      if (!on[id]) continue
      const mine = this.remembered[id]!
      if (there && (on[id] === 'joining' || there.at > mine.at)) this.adopt(setting, there)
      else if (!there && mine.at === 0) this.remember(id, { ...mine, at: this.now() })
      const { value, at } = this.remembered[id]!
      // Said as the link comes up too, though nothing changed: the plugin keeps what a device follows.
      if (!there || on[id] === 'joining' || at > there.at || !this.hasTold) follow[id] = { value, at }
    }
    return { follow, leave: [...leave] }
  }

  private adopt(setting: SyncedSetting, there: SyncedEntry) {
    const now = this.valuesOf(setting)
    const value = { ...now }
    for (const key of setting.keys) {
      const part = there.value[key]
      if (part === null || typeof part === 'string') value[key] = part
    }
    // First, so what's written below isn't taken for a change made here.
    this.remember(setting.id, { at: there.at, value })
    const changed = setting.keys.filter((key) => value[key] !== now[key])
    this.isAdopting = true
    try {
      if (changed.length && setting.forgets) local.adopt(setting.forgets, null)
      for (const key of changed) local.adopt(key, value[key]!)
    } finally {
      this.isAdopting = false
    }
  }

  private took(answer: SyncedAnswer) {
    this.rev = answer.rev
    this.since = new Map(answer.settings.map(({ id, since }) => [id, since]))
  }

  // MARK: - What's here

  private valuesOf({ keys }: SyncedSetting): SyncedValue {
    return Object.fromEntries(keys.map((key) => [key, local.get(key)]))
  }

  private get remembered(): Changed {
    return this.memory.getJSON<Changed>(changedKey, {})
  }

  private remember(id: SyncedId, entry: { at: number; value: SyncedValue }) {
    this.memory.setJSON(changedKey, { ...this.remembered, [id]: entry })
  }

  /** Sees whether a setting was changed here since it was last looked at, also while the app was closed. */
  private note(id: SyncedId): boolean {
    const setting = this.settings.find((one) => one.id === id)!
    const value = this.valuesOf(setting)
    const last = this.remembered[id]
    if (last && setting.keys.every((key) => (last.value[key] ?? null) === value[key])) return false
    // Later than the change it replaces, whatever this device's clock says.
    this.remember(id, { at: last ? Math.max(this.now(), last.at + 1) : 0, value })
    // Changed since you chose to sync it: then it's this one you want everywhere.
    if (last && this.kept.on[id] === 'joining') this.kept.on[id] = 'following'
    return last !== undefined
  }

  private save() {
    if (this.isStopped) return
    this.memory.setJSON(keptKey(this.gatewayId), this.kept)
  }
}

/** A gateway's plugin. */
const pluginPlace = (gatewayId: string, http: GatewayHTTP): SyncedPlace => ({
  read: () => http<SyncedAnswer>(`${UsualPlugin.path}/synced`),
  change: (device, follow, leave) => http<SyncedAnswer>(`${UsualPlugin.path}/synced`, { method: 'PUT', body: { device, follow, leave } }),
  // Not through here: the page never holds a key.
  keys: (joining) => api.syncScoringKeys(gatewayId, joining)
})

/** The demo's own (`demo/synced.ts`), which nothing keeps. */
export const madeUpSynced = new WeakMap<GatewayModel, Synced>()

let current: { model: GatewayModel; synced: Synced; stop: () => void } | null = null

/** The settings synced through the gateway in use. Asking for another's leaves the one before: only one is in use. */
export function syncedOf(model: GatewayModel): Synced {
  if (current?.model === model) return current.synced
  current?.stop()
  const madeUp = madeUpSynced.get(model)
  const synced = madeUp ?? new Synced(model.id, () => (model.onlineLink && model.http ? pluginPlace(model.id, model.http) : null))
  const offs: Array<() => void> = []
  if (!madeUp) {
    let seen: unknown = null
    const look = () => {
      const { phase, settings } = model.plugin
      if (phase === 'notInstalled') synced.heard(null)
      else if (phase === 'ready' && settings && settings !== seen) {
        seen = settings
        synced.heard(typeof settings.synced === 'number' ? settings.synced : null, true)
      }
    }
    offs.push(model.plugin.subscribe(look), model.events.on('settingsSynced', (rev) => synced.heard(rev)))
    look()
  }
  synced.start()
  current = {
    model,
    synced,
    stop: () => {
      for (const off of offs) off()
      synced.stop()
    }
  }
  return synced
}

function leaveCurrent() {
  current?.stop()
  current = null
}

/** Keeps the settings you sync the same, through whichever gateway is in use. Returns the way to stop. */
export function keepSynced(app: AppModel): () => void {
  const follow = (model: GatewayModel | null) => (model ? void syncedOf(model) : leaveCurrent())
  follow(app.active)
  const off = app.events.on('activeChanged', follow)
  return () => {
    off()
    leaveCurrent()
  }
}

/** Why nothing can be chosen now, or `null`. */
export function syncUnavailable(model: GatewayModel, synced: Synced): string | null {
  if (synced.isSupported) return null
  if (model.plugin.phase === 'notInstalled') return syncedWords.install
  return model.plugin.phase === 'ready' ? syncedWords.update : syncedWords.connect
}

/** Signing out: the gateway no longer counts this device among those that follow. */
GatewayStore.onWipe(async (gatewayId) => {
  const kept = local.getJSON<Partial<Kept> | null>(keptKey(gatewayId), null)
  if (current?.model.id === gatewayId) leaveCurrent()
  if (kept?.device && kept.supported) {
    const gone = gatewayHTTP(gatewayId)(`${UsualPlugin.path}/synced/devices/${encodeURIComponent(kept.device)}`, { method: 'DELETE' }).catch(() => undefined)
    await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, 4_000))])
  }
  local.set(keptKey(gatewayId), null)
})
