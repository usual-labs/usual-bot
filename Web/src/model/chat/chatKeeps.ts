/**
 * Port of the pins in HermesKit/Stores/Drafts.swift (`subscript(pins:)`): what this browser keeps
 * beside a chat's draft that Hermes has no place for, the pins of each chat and room
 * (`PinnedMessage`). In localStorage, one entry per gateway, deleted with the gateway's other keeps
 * when it signs out. The demo keeps them only while the page is open, as its drafts.
 *
 * Kept apart from `Drafts`, which the message box writes as you type: a pin is written at once.
 */
import { local } from '@/lib/storage'
import { type PinnedMessage, samePin } from '@/model/chat/pinnedMessage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { Observable } from '@/model/observable'

export function pinsKey(gatewayId: string) {
  return `pins.${gatewayId}`
}

GatewayStore.onWipe((gatewayId) => local.set(pinsKey(gatewayId), null))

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

  /** `gatewayId` `null` keeps them only while the page is open, as the demo does. */
  constructor(private readonly gatewayId: string | null) {
    super()
    this.pinsByChat = readMap(gatewayId === null ? null : pinsKey(gatewayId))
    // Left by versions that had New Chat.
    if (gatewayId !== null) local.set(`earlierChats.${gatewayId}`, null)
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

  /** A Bot renamed on the gateway keeps its pins. */
  move(old: string, next: string) {
    const pins = this.pins(old)
    if (pins.length && !this.pins(next).length) this.setPins(next, pins)
    this.setPins(old, [])
  }

  /** A Bot or room that's gone. */
  forget(id: string) {
    this.setPins(id, [])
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
