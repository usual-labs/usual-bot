/**
 * Port of HermesKit/Stores/AppModel+Rooms.swift's `RoomCalls`, `readRoomCalls`, `roomsChanged`
 * and `nameRoomMembers`: which room calls the gateway takes, reading rooms again when it says they
 * moved, and naming their members as the sidebar does.
 */
import { field } from '@/gateway/json'
import type { RPC } from '@/gateway/rpc'
import { profileOf } from '@/model/contact'
import { attachToGateways } from '@/model/gateway/attachments'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { roomContactId } from '@/model/rooms/room'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** What `groups.capabilities` said. */
export interface RoomCalls {
  /** The room calls the gateway takes. */
  methods: ReadonlySet<string>
  /** The Bots it would seat; `null` where it didn't say. */
  seatable: ReadonlySet<string> | null
}

const strings = (value: unknown): Set<string> | null => (Array.isArray(value) ? new Set(value.filter((item): item is string => typeof item === 'string')) : null)

export function parseRoomCalls(result: unknown): RoomCalls {
  return { methods: strings(field(result, 'methods')) ?? new Set(), seatable: strings(field(result, 'seatable_profiles')) }
}

/** By link: a new link, after a reconnect or a switch of gateway, asks again. */
const known = new WeakMap<RPC, RoomCalls>()

/**
 * The room calls the gateway takes, read once per link. A gateway without the call gets none of the
 * calls that need it: files and changing members stay hidden. One that fails to answer is asked
 * again at the next read, and its rooms keep what they had.
 */
export async function readRoomCalls(rpc: RPC): Promise<RoomCalls | null> {
  const cached = known.get(rpc)
  if (cached) return cached
  let calls: RoomCalls
  try {
    calls = parseRoomCalls(await rpc.request('groups.capabilities', {}))
  } catch (error) {
    // `runtime_draining` while Hermes restarts, a timeout: not an answer.
    if ((error as { code?: unknown } | null)?.code !== -32601) return null
    calls = { methods: new Set(), seatable: null }
  }
  known.set(rpc, calls)
  return calls
}

const sameSet = (lhs: ReadonlySet<string> | null, rhs: ReadonlySet<string> | null) => lhs === rhs || (lhs !== null && rhs !== null && lhs.size === rhs.size && [...lhs].every((item) => rhs.has(item)))

export function applyRoomCalls(calls: RoomCalls, room: RoomThread) {
  if (sameSet(room.methods, calls.methods) && sameSet(room.seatable, calls.seatable)) return
  room.methods = calls.methods
  room.seatable = calls.seatable
  room.update()
}

/**
 * `groups.changed`: rooms moved on the gateway. The rooms it names read again now; one it names
 * that isn't listed yet, or a change it doesn't place (no `room_ids`), brings the room list's read
 * forward too.
 */
export function roomsChanged(model: GatewayModel, payload: unknown) {
  const named = field(payload, 'room_ids')
  if (!Array.isArray(named)) {
    for (const [id, room] of model.rooms) if (model.isShown(id) || room.activity !== 'idle') void room.sync()
    model.readRosterSoon()
    return
  }
  let unknown = false
  for (const roomId of named) {
    if (typeof roomId !== 'string') continue
    const room = model.rooms.get(roomContactId(roomId))
    if (room) void room.sync()
    else unknown = true
  }
  if (unknown) model.readRosterSoon()
}

/**
 * Gives every room the sidebar's names for its Bots, hidden ones included, so a member reads the
 * same in the room's notices, preview and alerts as on its messages. Run as the Bots or the rooms
 * change.
 */
export function nameRoomMembers(model: GatewayModel) {
  if (model.rooms.size === 0) return
  const names = new Map<string, string>()
  for (const contact of [...model.contacts, ...model.hiddenBots]) {
    const profile = profileOf(contact)
    if (contact.kind === 'agent' && !names.has(profile)) names.set(profile, contact.name)
  }
  for (const room of model.rooms.values()) room.useNames(names)
}

attachToGateways((model) => {
  const offEvent = model.events.on('event', (event) => {
    if ((event.type as string) === 'groups.changed') roomsChanged(model, event.payload)
  })
  const offRoster = model.events.on('rosterRead', () => nameRoomMembers(model))
  return () => {
    offEvent()
    offRoster()
  }
})
