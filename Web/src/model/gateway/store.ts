/**
 * Port of HermesKit/Stores/AppModel.swift's `saveCache`, AppModel+Gateways.swift's `loadCache`, and
 * SidebarSections.swift's storage.
 *
 * What a gateway's model keeps outside itself: the offline copy in IndexedDB (this browser's), the
 * sidebar's sections and pins on our server (every browser's, `SharedSidebar`), and the folded
 * sections and last chat in localStorage (this browser's). Decisions in docs/agents/web.md.
 */
import type { SharedSettings } from '@shared/api'
import { local } from '@/lib/storage'
import type { CachedRoom, CachedThread } from '@/model/chat/cachedThread'
import { draftsKey } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { OfflineCache, OfflineSnapshot } from '@/model/offline/OfflineCache'
import { roomIdOf } from '@/model/rooms/room'
import { thisDevice } from '@/lib/desktop'

/** Where the deployment's settings are kept: our server (`api.shared`), or a fake in tests. */
export interface SharedStore {
  load(gatewayId: string): Promise<SharedSettings>
  save(gatewayId: string, settings: SharedSettings): Promise<void>
}

/** The offline copy is written this long after a roster read, so a burst of them writes once. */
const saveDelayMs = 2_000
/** Sidebar changes go to our server this long after the last one: a drag makes several. */
const sharedSaveDelayMs = 400

export class GatewayStore {
  /** The last snapshot written, as JSON, so an unchanged one isn't written again. */
  private lastSaved: string | null = null
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private sharedTimer: ReturnType<typeof setTimeout> | null = null
  /**
   * Our server's settings were read on this visit. Until then nothing is sent: the sections worked
   * out from the roster alone would replace the list, dropping empty sections and the pin order.
   */
  private sharedLoaded = false
  private sharedDirty = false
  private sharedSaving = 0

  constructor(
    private readonly model: GatewayModel,
    readonly cache: OfflineCache,
    private readonly shared: SharedStore
  ) {}

  static foldedKey(gatewayId: string) {
    return `folded.${gatewayId}`
  }

  static lastChatKey(gatewayId: string) {
    return `lastChat.${gatewayId}`
  }

  /**
   * What other parts of the page keep for a gateway and delete with the rest: notifications take
   * this browser off the gateway's push list and forget its device ID and mutes. Each runs before
   * our server signs out, while the gateway may still answer.
   */
  private static wipeHooks: Array<(gatewayId: string) => Promise<void> | void> = []

  static onWipe(hook: (gatewayId: string) => Promise<void> | void) {
    if (!GatewayStore.wipeHooks.includes(hook)) GatewayStore.wipeHooks.push(hook)
  }

  /** Deletes what this browser keeps for a gateway: signed out here or elsewhere, or its sign-in ended. */
  static async wipe(gatewayId: string, cache: OfflineCache) {
    for (const key of [draftsKey(gatewayId), GatewayStore.foldedKey(gatewayId), GatewayStore.lastChatKey(gatewayId)]) local.set(key, null)
    await Promise.all(GatewayStore.wipeHooks.map((hook) => Promise.resolve().then(() => hook(gatewayId)).catch(() => undefined)))
    await cache.delete(gatewayId)
  }

  /** Hooks the sections up to this browser's folding and our server's settings. */
  start() {
    const sections = this.model.sections
    const id = this.model.id
    // Left by versions that had New Chat and pausing Bots.
    for (const key of [`earlierChats.${id}`, `botPauses.${id}`]) local.set(key, null)
    const folded = local.getJSON<unknown>(GatewayStore.foldedKey(id), [])
    sections.folded = new Set(Array.isArray(folded) ? folded.filter((item): item is string => typeof item === 'string') : [])
    sections.onFoldedChange = (ids) => local.setJSON(GatewayStore.foldedKey(id), ids.length ? ids : undefined)
    sections.onSharedChange = () => this.saveSharedSoon()
  }

  /** Sends a sidebar change still waiting, and stops writing. */
  stop() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (this.sharedTimer) {
      clearTimeout(this.sharedTimer)
      this.sendShared()
    }
    this.model.sections.onSharedChange = null
    this.model.sections.onFoldedChange = null
  }

  // MARK: - The offline copy

  /** Shows the last connection's roster and chats, unless a roster read came first. */
  async restore() {
    const model = this.model
    const snapshot = await this.cache.load(model.id)
    if (!snapshot || !model.isStarted || model.rosterReads > 0) return
    model.contacts = snapshot.contacts
    model.hiddenBots = Array.isArray(snapshot.hiddenBots) ? snapshot.hiddenBots : []
    for (const [id, cached] of Object.entries(snapshot.threads ?? {})) {
      if (!model.threads.has(id)) model.threads.set(id, model.makeChat(id, cached))
    }
    for (const contact of snapshot.contacts) {
      const roomId = roomIdOf(contact.id)
      if (contact.kind !== 'room' || roomId === null || model.rooms.has(contact.id)) continue
      // The room list brings its members' own IDs; until then they're known by profile.
      const members = contact.memberIds.map((profile) => ({ id: profile, profile, handle: profile }))
      const summary = { id: roomId, name: contact.name, members, updatedAt: contact.lastActive, latestSeq: 0 }
      model.rooms.set(contact.id, model.makeRoomThread(summary, snapshot.rooms?.[contact.id]))
    }
    model.pictures.restore(snapshot.pictures ?? {})
    this.lastSaved = JSON.stringify(snapshot)
    model.sections.reconcile(model.contacts)
    model.sidebarChanged()
  }

  /** What the offline copy keeps now. Only chats that loaded: one still loading would save as empty. */
  snapshot(): OfflineSnapshot {
    const model = this.model
    const threads: Record<string, CachedThread> = {}
    for (const [id, thread] of model.threads) if (thread.phase === 'ready') threads[id] = thread.cacheEntry()
    const rooms: Record<string, CachedRoom> = {}
    for (const [id, room] of model.rooms) rooms[id] = room.cacheEntry()
    return { version: 1, contacts: model.contacts, hiddenBots: model.hiddenBots, threads, rooms, pictures: model.pictures.all }
  }

  saveSoon() {
    if (this.model.isDemo || this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.saveNow()
    }, saveDelayMs)
  }

  /** Writes the offline copy when it changed. */
  saveNow() {
    if (this.model.isDemo) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    const snapshot = this.snapshot()
    if (!snapshot.contacts.length && this.lastSaved === null) return
    const json = JSON.stringify(snapshot)
    if (json === this.lastSaved) return
    this.lastSaved = json
    void this.cache.save(this.model.id, snapshot)
  }

  /** Forgets that anything was written, so a model about to be wiped doesn't write again. */
  discard() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    this.lastSaved = null
  }

  // MARK: - The deployment's settings

  /**
   * Reads the sidebar's sections and pins from our server: on connecting, so another browser's
   * changes show. A change made here that's still on its way wins; the next read brings the rest.
   */
  async loadShared() {
    if (this.model.isDemo) return
    let shared: SharedSettings
    try {
      shared = await this.shared.load(this.model.id)
    } catch (error) {
      console.info('[usual-bot] Couldn’t read the sidebar’s settings; keeping these', error)
      return
    }
    if (this.sharedDirty || this.sharedSaving > 0 || !this.model.isStarted) return
    this.sharedLoaded = true
    this.model.sections.adoptShared(shared)
    this.model.sections.reconcile(this.model.contacts)
  }

  private saveSharedSoon() {
    if (!this.sharedLoaded) return
    this.sharedDirty = true
    if (this.sharedTimer) clearTimeout(this.sharedTimer)
    this.sharedTimer = setTimeout(() => this.sendShared(), sharedSaveDelayMs)
  }

  private sendShared() {
    this.sharedTimer = null
    if (!this.sharedDirty) return
    this.sharedDirty = false
    this.sharedSaving++
    const sections = this.model.sections
    this.shared
      .save(this.model.id, { ...sections.shared })
      .catch((error: unknown) => {
        console.warn('[usual-bot] Couldn’t save the sidebar’s settings', error)
        sections.problem = thisDevice ? 'Couldn’t save the sidebar’s sections. They’re saved with your next change.' : 'Couldn’t save the sidebar’s sections on the Usual Bot server. They’re saved with your next change.'
        this.model.notify()
      })
      .finally(() => {
        this.sharedSaving--
      })
  }

  /** Waits for the sidebar changes sent so far, for tests. */
  async sharedSettled() {
    if (this.sharedTimer) {
      clearTimeout(this.sharedTimer)
      this.sendShared()
    }
    while (this.sharedSaving > 0) await new Promise((resolve) => setTimeout(resolve, 1))
  }
}
