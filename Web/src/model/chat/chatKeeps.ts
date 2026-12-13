/**
 * Port of the pins and earlier chats in HermesKit/Stores/Drafts.swift (`subscript(pins:)`,
 * `subscript(earlier:)`): what this browser keeps beside a chat's draft that Hermes has no place for.
 * Pins of each chat and room (`PinnedMessage`), and the chats each Bot was started over from
 * (`EarlierChat`). In localStorage, one entry each per gateway, deleted with the gateway's other
 * keeps when it signs out. The demo keeps them only while the page is open, as its drafts.
 *
 * Kept apart from `Drafts`, which the message box writes as you type: a pin or an earlier chat is
 * written at once.
 */
import { local } from '@/lib/storage'
import type { EarlierChat } from '@/model/chat/earlierChat'
import { type PinnedMessage, samePin } from '@/model/chat/pinnedMessage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

export function pinsKey(gatewayId: string) {
  return `pins.${gatewayId}`
}

export function earlierChatsKey(gatewayId: string) {
  return `earlierChats.${gatewayId}`
}

GatewayStore.onWipe((gatewayId) => {
  local.set(pinsKey(gatewayId), null)
  local.set(earlierChatsKey(gatewayId), null)
})

function readMap<T>(key: string | null): Map<string, T[]> {
  if (key === null) return new Map()
  const stored = local.getJSON<Record<string, unknown> | null>(key, null)
  const map = new Map<string, T[]>()
  if (stored && typeof stored === 'object') for (const [id, list] of Object.entries(stored)) if (Array.isArray(list) && list.length) map.set(id, list as T[])
  return map
}

function writeMap<T>(key: string | null, map: Map<string, T[]>) {
  if (key === null) return
  const kept = Object.fromEntries([...map].filter(([, list]) => list.length > 0))
  local.setJSON(key, Object.keys(kept).length ? kept : undefined)
}

export class ChatKeeps extends Observable {
  private pinsByChat: Map<string, PinnedMessage[]>
  private earlierByBot: Map<string, EarlierChat[]>

  /** `gatewayId` `null` keeps them only while the page is open, as the demo does. */
  constructor(private readonly gatewayId: string | null) {
    super()
    this.pinsByChat = readMap(gatewayId === null ? null : pinsKey(gatewayId))
    this.earlierByBot = readMap(gatewayId === null ? null : earlierChatsKey(gatewayId))
  }

  /** The messages pinned in a chat or room, in the order you pinned them. */
  pins(id: string): PinnedMessage[] {
    return this.pinsByChat.get(id) ?? []
  }

  setPins(id: string, pins: PinnedMessage[]) {
    const now = this.pins(id)
    if (now.length === pins.length && now.every((pin, index) => samePin(pin, pins[index]))) return
    if (pins.length) this.pinsByChat.set(id, pins)
    else this.pinsByChat.delete(id)
    writeMap(this.gatewayId === null ? null : pinsKey(this.gatewayId), this.pinsByChat)
    this.changed()
  }

  /** The chats `id` was started over from, newest first. */
  earlier(id: string): EarlierChat[] {
    return this.earlierByBot.get(id) ?? []
  }

  setEarlier(id: string, chats: EarlierChat[]) {
    const now = this.earlier(id)
    if (JSON.stringify(now) === JSON.stringify(chats)) return
    if (chats.length) this.earlierByBot.set(id, chats)
    else this.earlierByBot.delete(id)
    writeMap(this.gatewayId === null ? null : earlierChatsKey(this.gatewayId), this.earlierByBot)
    this.changed()
  }

  /** A Bot renamed on the gateway keeps its pins and earlier chats. */
  move(old: string, next: string) {
    const pins = this.pins(old)
    if (pins.length && !this.pins(next).length) this.setPins(next, pins)
    this.setPins(old, [])
    const earlier = this.earlier(old)
    if (earlier.length) this.setEarlier(next, [...this.earlier(next), ...earlier])
    this.setEarlier(old, [])
  }

  /** A Bot or room that's gone. */
  forget(id: string) {
    this.setPins(id, [])
    this.setEarlier(id, [])
  }
}

const keeps = new WeakMap<GatewayModel, ChatKeeps>()

/** What this browser keeps beside the drafts of a gateway model's chats. */
export function chatKeeps(model: GatewayModel): ChatKeeps {
  let found = keeps.get(model)
  if (!found) {
    const made = new ChatKeeps(model.isDemo ? null : model.id)
    model.events.on('agentMoved', ({ from, to }) => made.move(from, to))
    model.events.on('agentForgotten', (id) => made.forget(id))
    keeps.set(model, made)
    found = made
  }
  return found
}
