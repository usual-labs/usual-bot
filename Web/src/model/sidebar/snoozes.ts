/**
 * Port of HermesKit/Stores/ChatSnoozes.swift and AppModel+Snoozes.swift.
 *
 * Chats put away until later. A snoozed chat leaves the sidebar's sections for a Snoozed list at
 * the end, and comes back, at the top, when its time is up or when it needs you. Snoozes stay in
 * this browser, as the Mac keeps them on the device: Hermes has nowhere to keep one, and the
 * official app wouldn't read it. Signing out of the gateway forgets them (`GatewayStore.wipe`).
 */
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

export type SnoozeLength = 'hour' | 'tomorrow' | 'nextWeek'
export const snoozeLengths: SnoozeLength[] = ['hour', 'tomorrow', 'nextWeek']

/** The hour the next day and the next week start at. */
export const snoozeMorning = 9
/** How long a chat stays at the top after it comes back, unless something newer comes first. */
export const returnLastsMs = 7 * 24 * 3600_000
/** Browsers run a timeout longer than about 24 days at once; a far wake is checked again daily. */
const longestWaitMs = 24 * 3600_000

export const snoozesKey = (gatewayId: string) => `chatSnoozes.${gatewayId}`

const dayMs = 24 * 3600_000

function startOfDay(time: number): Date {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  return date
}

/** `days` after `date`'s day, at `hour`, in local time (a day isn't always 24 hours). */
function dayAt(date: Date, days: number, hour: number): number {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  next.setHours(hour, 0, 0, 0)
  return next.getTime()
}

/**
 * When a snooze of `length` started at `now` ends: in an hour, tomorrow at 9 AM, or next Monday at
 * 9 AM (tomorrow, from a Sunday).
 */
export function snoozeEnd(length: SnoozeLength, now: number): number {
  if (length === 'hour') return now + 3600_000
  const today = startOfDay(now)
  if (length === 'tomorrow') return dayAt(today, 1, snoozeMorning)
  for (let days = 1; days <= 7; days++) {
    const date = new Date(today)
    date.setDate(date.getDate() + days)
    if (date.getDay() === 1) return dayAt(today, days, snoozeMorning)
  }
  return now + 7 * dayMs
}

interface Stored {
  until?: Record<string, number>
  returned?: Record<string, number>
}

/** Where a gateway's snoozes are kept; tests pass a map. */
export interface SnoozeStore {
  load(gatewayId: string): Stored | null
  save(gatewayId: string, stored: Stored | null): void
}

export const browserSnoozeStore: SnoozeStore = {
  load: (gatewayId) => local.getJSON<Stored | null>(snoozesKey(gatewayId), null),
  save: (gatewayId, stored) => local.setJSON(snoozesKey(gatewayId), stored ?? undefined)
}

function numbers(value: unknown): Map<string, number> {
  const map = new Map<string, number>()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return map
  for (const [id, time] of Object.entries(value)) if (typeof time === 'number' && Number.isFinite(time)) map.set(id, time)
  return map
}

export class ChatSnoozes extends Observable {
  /** When each snoozed chat comes back. */
  until = new Map<string, number>()
  /** When each chat came back, which keeps it at the top until something newer comes. */
  returned = new Map<string, number>()
  /** Reads the clock; tests set it. */
  now: () => number = Date.now

  private gatewayId: string | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly store: SnoozeStore = browserSnoozeStore) {
    super()
  }

  snoozedUntil(id: string): number | undefined {
    return this.until.get(id)
  }

  // MARK: - Changing

  snooze(id: string, length: SnoozeLength) {
    this.snoozeUntil(id, snoozeEnd(length, this.now()))
  }

  snoozeUntil(id: string, date: number) {
    if (date <= this.now()) return this.wake(id)
    this.until.set(id, date)
    this.returned.delete(id)
    this.update()
  }

  /** Brings a snoozed chat back now, at the top: by hand, or because it needs you. */
  wake(id: string) {
    if (!this.until.delete(id)) return
    this.returned.set(id, this.now())
    this.update()
  }

  /** Brings back the chats whose time is up. */
  expire() {
    const now = this.now()
    const due = [...this.until].filter(([, date]) => date <= now).map(([id]) => id)
    const stale = [...this.returned].filter(([, date]) => now - date > returnLastsMs).map(([id]) => id)
    if (!due.length && !stale.length) return this.schedule()
    for (const id of due) {
      this.until.delete(id)
      this.returned.set(id, now)
    }
    for (const id of stale) this.returned.delete(id)
    this.update()
  }

  /** A Bot renamed on the gateway keeps its snooze. */
  renameAgent(from: string, to: string) {
    if (!this.until.has(from) && !this.returned.has(from)) return
    const until = this.until.get(from)
    const returned = this.returned.get(from)
    this.until.delete(from)
    this.returned.delete(from)
    if (until !== undefined) this.until.set(to, until)
    if (returned !== undefined) this.returned.set(to, returned)
    this.update()
  }

  /** Drops the snooze of a chat that's gone. */
  forget(id: string) {
    if (!this.until.has(id) && !this.returned.has(id)) return
    this.until.delete(id)
    this.returned.delete(id)
    this.update()
  }

  // MARK: - This browser

  /** Loads what this browser keeps for `gatewayId`, bringing back what came due meanwhile. */
  load(gatewayId: string) {
    this.gatewayId = gatewayId
    const stored = this.store.load(gatewayId)
    this.until = numbers(stored?.until)
    this.returned = numbers(stored?.returned)
    this.expire()
  }

  /** The demo's snoozes, which aren't saved. */
  showDemo(until: Record<string, number>, returned: Record<string, number> = {}) {
    this.gatewayId = null
    this.until = new Map(Object.entries(until))
    this.returned = new Map(Object.entries(returned))
    this.update()
  }

  /** Stops waking chats: the gateway isn't in use any more. */
  stop() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private update() {
    if (this.gatewayId) {
      const empty = this.until.size === 0 && this.returned.size === 0
      this.store.save(this.gatewayId, empty ? null : { until: Object.fromEntries(this.until), returned: Object.fromEntries(this.returned) })
    }
    this.schedule()
    this.changed()
  }

  /** Wakes the next chat due at its time. A tab asleep meanwhile brings it back once it runs again. */
  private schedule() {
    this.stop()
    const next = Math.min(...this.until.values())
    if (!Number.isFinite(next)) return
    const wait = Math.min(Math.max(next - this.now(), 0) + 500, longestWaitMs)
    this.timer = setTimeout(() => {
      this.timer = null
      this.expire()
    }, wait)
  }
}

const snoozes = new WeakMap<GatewayModel, ChatSnoozes>()

/**
 * The snoozes of a gateway model, loaded the first time they're asked for. They follow the Bots
 * renamed and gone, and wake a snoozed chat as soon as it needs you, whether or not an alert said
 * so (`watchSnoozes`): none comes for a chat on screen.
 */
export function snoozesOf(model: GatewayModel): ChatSnoozes {
  const found = snoozes.get(model)
  if (found) return found
  const made = new ChatSnoozes()
  snoozes.set(model, made)
  if (!model.isDemo) made.load(model.id)
  made.subscribe(() => model.sidebarChanged())
  model.events.on('agentMoved', ({ from, to }) => made.renameAgent(from, to))
  model.events.on('agentForgotten', (id) => made.forget(id))
  let looking = false
  model.subscribe(() => {
    if (looking || made.until.size === 0) return
    looking = true
    // After the change that told us: waking changes the sidebar again.
    queueMicrotask(() => {
      looking = false
      for (const id of snoozedNeedingYou(model, made)) made.wake(id)
    })
  })
  return made
}

/** Snoozed chats that need you now. */
export function snoozedNeedingYou(model: Pick<GatewayModel, 'threads' | 'rooms'>, snoozed: ChatSnoozes): string[] {
  return [...snoozed.until.keys()].filter((id) => (model.threads.get(id)?.activity ?? model.rooms.get(id)?.activity) === 'needsYou')
}

// Signing out forgets them, as the Mac's `clear()` does.
GatewayStore.onWipe((gatewayId) => browserSnoozeStore.save(gatewayId, null))
