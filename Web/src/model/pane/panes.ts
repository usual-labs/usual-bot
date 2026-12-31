/**
 * Each chat's side pane: its tabs, the one in view and whether it's open, kept on this device until you
 * sign out of the gateway. Another device has its own: what you have open beside a chat is about the
 * screen you're at.
 */
import { local } from '@/lib/storage'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'
import { artifactTab, chosenTab, emptyPane, newTerminal, type Pane, paneFrom, type PaneTab, steppedTab, tabKey, withoutSeen, withoutTab, withQuietTab, withTab, withTabAt } from '@/model/pane/tabs'

export const panesKey = (gatewayId: string) => `panes.${gatewayId}`

/** Where a gateway's panes are kept; tests pass a map. */
export interface PaneStore {
  load(gatewayId: string): unknown
  save(gatewayId: string, panes: Record<string, Pane> | null): void
}

export const devicePaneStore: PaneStore = {
  load: (gatewayId) => local.getJSON<unknown>(panesKey(gatewayId), null),
  save: (gatewayId, panes) => local.setJSON(panesKey(gatewayId), panes ?? undefined)
}

const askedKey = (contactId: string, key: string) => `${contactId}\n${key}`

export class Panes extends Observable {
  private panes = new Map<string, Pane>()
  private gatewayId: string | null = null
  private readonly closers = new Set<(contactId: string, tab: PaneTab) => void>()
  /** You're working in the pane, not the chat (`useInUse`): what's in view there stays. */
  isInUse = false
  /** The tab you last asked for, until it shows: it takes the keyboard, as one that's back with its chat doesn't. */
  private asked: string | null = null

  constructor(private readonly store: PaneStore = devicePaneStore) {
    super()
  }

  load(gatewayId: string) {
    this.gatewayId = gatewayId
    const kept = this.store.load(gatewayId)
    this.panes = new Map()
    if (typeof kept !== 'object' || kept === null) return
    for (const [id, value] of Object.entries(kept)) {
      const pane = paneFrom(value)
      if (pane) this.panes.set(id, pane)
    }
  }

  of(contactId: string): Pane {
    return this.panes.get(contactId) ?? emptyPane
  }

  /** The pane is open with a tab of this kind in view. */
  shows(contactId: string, kind: PaneTab['kind']): boolean {
    const pane = this.of(contactId)
    return pane.isOpen && chosenTab(pane).kind === kind
  }

  // MARK: - Changing

  /** Opens the pane at `tab`: the one that's there, or a new one at the end. */
  open(contactId: string, tab: PaneTab) {
    let pane = withTab(this.of(contactId), tab)
    // The profile is one tab, at the page asked for.
    if (tab.kind === 'profile') pane = { ...pane, tabs: pane.tabs.map((item) => (item.kind === 'profile' ? tab : item)) }
    this.asked = askedKey(contactId, tabKey(tab))
    this.set(contactId, { ...pane, isOpen: true })
  }

  /** The same for a tab its Bot opened: the keyboard stays where it is. */
  show(contactId: string, tab: PaneTab) {
    this.open(contactId, tab)
    this.asked = null
  }

  /** A tab its Bot opened that isn't to come into view: it waits behind, with a dot. */
  addQuietly(contactId: string, tab: PaneTab) {
    this.set(contactId, withQuietTab(this.of(contactId), tab))
  }

  /** Whether you just asked for this tab. Once. */
  takeAsked(contactId: string, key: string): boolean {
    if (this.asked !== askedKey(contactId, key)) return false
    this.asked = null
    return true
  }

  /** Shows the pane as you left it, or at what its Bot opened since; or puts it away with its tabs kept. */
  setOpen(contactId: string, isOpen: boolean) {
    const pane = this.of(contactId)
    const waits = isOpen && !pane.isOpen ? pane.unseen?.at(-1) : undefined
    this.set(contactId, { ...pane, isOpen, ...(waits !== undefined && { chosen: waits }) })
  }

  /** Terminal's key: the last shell you had open here, or a first one; and away again when one is in view. */
  toggleTerminal(contactId: string) {
    if (this.shows(contactId, 'terminal')) return this.setOpen(contactId, false)
    const last = this.of(contactId).tabs.findLast((tab) => tab.kind === 'terminal')
    this.open(contactId, last ?? newTerminal())
  }

  close(contactId: string, key: string) {
    const tab = this.take(contactId, key)
    if (tab) for (const closed of this.closers) closed(contactId, tab)
  }

  /** What a tab showed is gone, so it goes from whichever pane has it. */
  closeEverywhere(key: string) {
    for (const contactId of [...this.panes.keys()]) this.take(contactId, key)
  }

  /** Closes the others with this one in view: not Space, nor those that `stay`. */
  closeOthers(contactId: string, key: string, stays: (tab: PaneTab) => boolean = () => false) {
    for (const tab of this.of(contactId).tabs) if (tabKey(tab) !== key && !stays(tab)) this.close(contactId, tabKey(tab))
  }

  /** Takes a tab out to show it in a window of its own. What runs in it goes on. */
  take(contactId: string, key: string): PaneTab | null {
    const pane = this.of(contactId)
    const tab = pane.tabs.find((item) => tabKey(item) === key)
    if (!tab) return null
    this.set(contactId, withoutTab(pane, key))
    return tab
  }

  move(contactId: string, key: string, place: number) {
    this.set(contactId, withTabAt(this.of(contactId), key, place))
  }

  step(contactId: string, by: number) {
    this.open(contactId, steppedTab(this.of(contactId), by))
  }

  /** A tab was closed for good, not moved to a window: its shell can end. Returns the way to stop. */
  onClose(handler: (contactId: string, tab: PaneTab) => void): () => void {
    this.closers.add(handler)
    return () => void this.closers.delete(handler)
  }

  private set(contactId: string, pane: Pane) {
    if (pane === this.panes.get(contactId)) return
    this.panes.set(contactId, withoutSeen(pane))
    this.update()
  }

  // MARK: - The gateway

  /** A Bot renamed on the gateway keeps its pane. */
  renameAgent(from: string, to: string) {
    const pane = this.panes.get(from)
    if (!pane) return
    this.panes.delete(from)
    this.panes.set(to, pane)
    this.update()
  }

  /** Drops the pane of a chat that's gone. */
  forget(contactId: string) {
    if (this.panes.delete(contactId)) this.update()
  }

  private update() {
    if (this.gatewayId) this.store.save(this.gatewayId, this.panes.size ? Object.fromEntries(this.panes) : null)
    this.changed()
  }
}

const made = new WeakMap<GatewayModel, Panes>()

/** The panes of a gateway's chats, loaded the first time they're asked for. The demo's aren't kept. */
export function panesOf(model: GatewayModel): Panes {
  const found = made.get(model)
  if (found) return found
  const panes = new Panes()
  made.set(model, panes)
  if (!model.isDemo) panes.load(model.id)
  model.events.on('agentMoved', ({ from, to }) => panes.renameAgent(from, to))
  model.events.on('agentForgotten', (id) => panes.forget(id))
  model.events.on('sideChatGone', (id) => panes.closeEverywhere(tabKey({ kind: 'sideChat', id })))
  panes.onClose((_, tab) => tab.kind === 'sideChat' && model.sideChats.putAway(tab.id))
  return panes
}

/** A deleted artifact's tab goes from its Bot's pane and from the rooms' that have it. */
export function closeArtifact(model: GatewayModel, profile: string, id: string) {
  const panes = panesOf(model)
  panes.closeEverywhere(tabKey(artifactTab(id, profile)))
  // Its Bot's own pane doesn't say whose it is, and another Bot's may have one of its own by the same ID.
  for (const bot of [...model.contacts, ...model.hiddenBots]) if (bot.kind === 'agent' && profileOf(bot) === profile) panes.take(bot.id, tabKey(artifactTab(id)))
}

GatewayStore.onWipe((gatewayId) => devicePaneStore.save(gatewayId, null))
