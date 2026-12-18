/**
 * Port of HermesKit/Stores/BotPauses.swift.
 *
 * Paused Bots, kept in this browser for each gateway and copied to the gateway where it takes one
 * (`pauseCopy.ts`). Hermes has no pause of its own for one Bot (`/pause` holds the whole gateway,
 * your own messages too), so a pause is built from parts (`pausing.ts`) and this remembers what to
 * put back. Saved before anything changes on the gateway, so a reload mid-way finishes the job
 * rather than losing which routines were on.
 */
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import type { GatewayModelEvents } from '@/model/gateway/types'
import { Observable } from '@/model/observable'

export interface BotPause {
  /** Ms since 1970. */
  since: number
  /** The routines that were on when it was paused. Resume turns these back on and no others, so a routine you had turned off stays off. */
  heldRoutines: string[]
  /** Every held routine was turned off on the gateway. Until then, the next roster read finishes it. */
  isSettled?: boolean
  /** Resume started and hasn't finished: the next roster read finishes it. */
  isResuming?: boolean
  /** The gateway keeps a copy (`ui_meta['usual-bot']`). Once it does, the copy going away means another device resumed the Bot. */
  isOnGateway?: boolean
}

interface Stored {
  paused?: Record<string, BotPause>
  holdsHelpers?: boolean
}

export const pausesKey = (gatewayId: string) => `botPauses.${gatewayId}`

/** Where a gateway's pauses are kept; tests pass a map. */
export interface PauseStore {
  load(gatewayId: string): Stored | null
  save(gatewayId: string, stored: Stored | null): void
}

export const browserPauseStore: PauseStore = {
  load: (gatewayId) => local.getJSON<Stored | null>(pausesKey(gatewayId), null),
  save: (gatewayId, stored) => local.setJSON(pausesKey(gatewayId), stored ?? undefined)
}

function parsePause(value: unknown): BotPause | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const object = value as Record<string, unknown>
  if (typeof object.since !== 'number' || !Number.isFinite(object.since)) return null
  const held = Array.isArray(object.heldRoutines) ? object.heldRoutines.filter((id): id is string => typeof id === 'string') : []
  return {
    since: object.since,
    heldRoutines: held,
    isSettled: object.isSettled === true,
    isResuming: object.isResuming === true,
    isOnGateway: object.isOnGateway === true
  }
}

const samePause = (left: BotPause | undefined, right: BotPause | undefined) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null)

export class BotPauses extends Observable {
  paused = new Map<string, BotPause>()
  /** Pause Every Bot turned on Hermes's hold on new helpers (`delegation.pause`), which is the gateway's for every Bot at once: Resume All lifts it, and nothing else does. */
  holdsHelpers = false
  /** Bots with a pause or resume under way, which their buttons wait on. */
  busy = new Set<string>()
  /** What went wrong with the last pause or resume of each Bot, until the next try. */
  problems = new Map<string, string>()
  /** When each Bot's pause last changed here, so a roster read sent before that can't undo it. */
  changedAt = new Map<string, number>()
  /** When `settlePauses` last ran. */
  lastSettle: number | null = null

  private gatewayId: string | null = null

  constructor(private readonly store: PauseStore = browserPauseStore) {
    super()
  }

  pause(id: string): BotPause | undefined {
    return this.paused.get(id)
  }

  isPaused(id: string): boolean {
    return this.paused.has(id)
  }

  isBusy(id: string): boolean {
    return this.busy.has(id)
  }

  problem(id: string): string | undefined {
    return this.problems.get(id)
  }

  // MARK: - Changing

  set(id: string, pause: BotPause | null, now = Date.now()) {
    if (samePause(this.paused.get(id), pause ?? undefined)) return
    if (pause) this.paused.set(id, pause)
    else this.paused.delete(id)
    this.changedAt.set(id, now)
    this.persist()
    this.changed()
  }

  update(id: string, change: (pause: BotPause) => BotPause) {
    const pause = this.paused.get(id)
    if (pause) this.set(id, change({ ...pause, heldRoutines: [...pause.heldRoutines] }))
  }

  setHoldsHelpers(holds: boolean) {
    if (this.holdsHelpers === holds) return
    this.holdsHelpers = holds
    this.persist()
    this.changed()
  }

  setBusy(id: string, isBusy: boolean) {
    if (isBusy === this.busy.has(id)) return
    if (isBusy) this.busy.add(id)
    else this.busy.delete(id)
    this.changed()
  }

  setProblem(id: string, problem: string | null) {
    if ((this.problems.get(id) ?? null) === problem) return
    if (problem === null) this.problems.delete(id)
    else this.problems.set(id, problem)
    this.changed()
  }

  /** A Bot renamed on the gateway stays paused. */
  renameAgent(from: string, to: string) {
    const pause = this.paused.get(from)
    if (!pause) return
    this.paused.delete(from)
    this.paused.set(to, pause)
    this.persist()
    this.changed()
  }

  /** A Bot that's gone has nothing left to resume. */
  forget(id: string) {
    const hadProblem = this.problems.delete(id)
    if (!this.paused.delete(id)) {
      if (hadProblem) this.changed()
      return
    }
    this.persist()
    this.changed()
  }

  // MARK: - This browser

  /** Loads what this browser keeps for `gatewayId`. */
  load(gatewayId: string) {
    this.gatewayId = gatewayId
    const stored = this.store.load(gatewayId)
    this.paused = new Map()
    for (const [id, value] of Object.entries(stored?.paused ?? {})) {
      const pause = parsePause(value)
      if (pause) this.paused.set(id, pause)
    }
    this.holdsHelpers = stored?.holdsHelpers === true
    this.busy = new Set()
    this.problems = new Map()
    this.changedAt = new Map()
    this.changed()
  }

  /** The demo's pauses, which aren't saved. */
  showDemo(paused: Record<string, BotPause>) {
    this.gatewayId = null
    this.paused = new Map(Object.entries(paused))
    this.holdsHelpers = false
    this.busy = new Set()
    this.problems = new Map()
    this.changed()
  }

  private persist() {
    if (!this.gatewayId) return
    const empty = this.paused.size === 0 && !this.holdsHelpers
    this.store.save(this.gatewayId, empty ? null : { paused: Object.fromEntries(this.paused), holdsHelpers: this.holdsHelpers || undefined })
  }
}

/**
 * Signing out keeps the pauses the gateway has no copy of: their routines are still off there, and
 * signing back in must still know which to put back, as the Mac keeps them on the device. Those the
 * gateway holds a copy of are read again from it.
 */
export function keepUncopiedPauses(store: PauseStore, gatewayId: string) {
  const stored = store.load(gatewayId)
  if (!stored) return
  const kept = Object.entries(stored.paused ?? {}).filter(([, pause]) => parsePause(pause)?.isOnGateway !== true)
  // Pause Every Bot's hold on helpers lasts until the gateway restarts; one held from here is lifted from here.
  store.save(gatewayId, kept.length || stored.holdsHelpers ? { paused: Object.fromEntries(kept), holdsHelpers: stored.holdsHelpers } : null)
}

GatewayStore.onWipe((gatewayId) => keepUncopiedPauses(browserPauseStore, gatewayId))

const pauses = new WeakMap<GatewayModel, BotPauses>()

/** Takes in a roster read's pauses and finishes those left half-done: `pausing.ts`, which imports this file. */
let onRows: ((model: GatewayModel, pauses: BotPauses, rows: GatewayModelEvents['profileRows']) => void) | null = null
export function followRosterPauses(follow: typeof onRows) {
  onRows = follow
}

/** The pauses of a gateway model, loaded the first time they're asked for, and following Bots renamed and gone. */
export function pausesOf(model: GatewayModel): BotPauses {
  const found = pauses.get(model)
  if (found) return found
  const made = new BotPauses()
  pauses.set(model, made)
  if (!model.isDemo) made.load(model.id)
  made.subscribe(() => model.sidebarChanged())
  model.events.on('agentMoved', ({ from, to }) => made.renameAgent(from, to))
  model.events.on('agentForgotten', (id) => made.forget(id))
  model.events.on('profileRows', (read) => onRows?.(model, made, read))
  return made
}
