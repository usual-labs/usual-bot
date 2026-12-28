/**
 * Port of HermesKit/Stores/AppModel+Rooms.swift's write side and RoomThread.swift's `create`:
 * making, renaming and deleting rooms, and saving a room's settings, on the gateway in use. The
 * demo has no gateway: a new room starts empty, and its members don't answer.
 */
import { errorWords, describeError } from '@/gateway/errors'
import { field, rows, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { contactFromRoom, parseRoomSummary, roomContactId, type RoomSummary } from '@/model/rooms/room'
import { nameRoomMembers } from '@/model/rooms/roomCalls'
import { memberProfiles, offers, updateMembers, updateSampleMembers } from '@/model/rooms/roomMembers'
import { type RoomRouting, roomRoutings, roomSettings, type RoomSettings, sameSettings, settingsParams } from '@/model/rooms/roomSettings'
import { used } from '@/model/watch/used'

function onlineLink(model: GatewayModel): Link {
  const link = model.onlineLink
  if (!link) throw new Error(errorWords.notConnected)
  return link
}

function listed(model: GatewayModel) {
  model.sections.reconcile(model.contacts)
  model.sidebarChanged()
}

/** Creates a room seating `profiles`, two to six Bots on this gateway, and returns it as the room list would show it. */
export async function createRoomOn(link: Link, name: string, profiles: string[]): Promise<RoomSummary> {
  // Seated as the official app seats them: you @mention each Bot by its profile name.
  const members = profiles.map((profile) => ({ member_id: profile, profile, handle: profile, target: { kind: 'local', profile } }))
  const result = await link.request('groups.create', { room_id: uuid().toLowerCase(), name: name.trim(), members })
  const summary = parseRoomSummary(field(result, 'room'))
  if (!summary) throw new Error(errorWords.invalidResponse)
  return summary
}

/**
 * Creates a room with `agents`, two to six of this gateway's Bots, and lists it at once. `lead` picks
 * who answers a message without an @mention, when `routing` is `lead`. Returns the room's contact
 * ID, to open it.
 */
export async function createRoom(model: GatewayModel, name: string, agents: Contact[], routing: RoomRouting = 'everyone', lead: Contact | null = null): Promise<string> {
  used('new_room')
  const profiles = agents.map(profileOf)
  // A new room seats each Bot under its profile name, so that's the lead's member ID.
  const settings = roomSettings({ routing, leadId: lead ? profileOf(lead) : null })
  if (model.isDemo) return addDemoRoom(model, name, profiles, settings)
  const link = onlineLink(model)
  const summary = await createRoomOn(link, name, profiles)
  const contact = contactFromRoom(summary)
  const room = model.rooms.get(contact.id) ?? model.makeRoomThread(summary)
  model.rooms.set(contact.id, room)
  model.contacts = [...model.contacts.filter((item) => item.id !== contact.id), contact]
  listed(model)
  if (settings.routing !== 'everyone') {
    // The room exists by now, so a refusal is said in it rather than failing the sheet.
    try {
      await link.request('groups.context', settingsParams(settings, summary.id, true))
    } catch (error) {
      room.addNotice(`The room was made, but who answers wasn’t saved, so everyone does. ${describeError(error)}`)
    }
  }
  void room.sync()
  return contact.id
}

/**
 * The ways of choosing who answers that a new room can start with; empty where the gateway's Hermes
 * has none. A room already read says exactly. Without one, `groups.capabilities` lists the calls:
 * `groups.context` sets the routing, and `auto` came with `groups.continue`.
 */
export async function newRoomRouting(model: GatewayModel): Promise<RoomRouting[]> {
  if (model.isDemo) return [...roomRoutings]
  const known = [...model.rooms.values()].find((room) => room.settings !== null)
  // The room's own choice is listed even where the gateway no longer takes it.
  if (known) return roomRoutings.filter((mode) => known.routingModes.includes(mode))
  const link = model.onlineLink
  if (!link) return []
  try {
    const methods = rows(field(await link.request('groups.capabilities', {}), 'methods'))
    if (!methods.includes('groups.context')) return []
    return methods.includes('groups.continue') ? [...roomRoutings] : ['everyone', 'lead']
  } catch {
    return []
  }
}

/** Why a room can't be changed right now, such as being offline; `null` when it can. */
export function roomEditingUnavailable(model: GatewayModel): string | null {
  if (model.isDemo || model.onlineLink) return null
  return model.linkState.kind === 'connecting' ? 'Connecting to the gateway. Try again in a moment.' : 'Offline. Change rooms when the gateway is back.'
}

/** Saves a room's purpose, notes and who answers, for everyone in it. */
export async function saveRoomSettings(model: GatewayModel, contact: Contact, settings: RoomSettings) {
  const room = model.rooms.get(contact.id)
  if (!room || sameSettings(settings, room.settings)) return
  if (model.isDemo) return room.adopt(settings)
  await room.save(settings, onlineLink(model))
  void room.sync()
}

/** Renames a room for everyone in it. */
export async function renameRoom(model: GatewayModel, contact: Contact, name: string) {
  const trimmed = name.trim()
  const room = model.rooms.get(contact.id)
  if (!room || trimmed === '' || trimmed === contact.name) return
  if (!model.isDemo) await room.rename(trimmed, onlineLink(model))
  model.roomEdits += 1
  room.adoptName(trimmed)
  model.contacts = model.contacts.map((item) => (item.id === contact.id ? { ...item, name: trimmed } : item))
  listed(model)
  void room.sync()
}

/** Changes which of this gateway's Bots are in a room. The room keeps its messages. */
export async function updateRoomMembers(model: GatewayModel, contact: Contact, agents: Contact[]) {
  const room = model.rooms.get(contact.id)
  if (!room) return
  const profiles = agents.map(profileOf)
  if (JSON.stringify(profiles) === JSON.stringify(memberProfiles(room))) return
  // The Bots Change Members listed; a member not among them stays in the room.
  const offered = new Set(
    [...model.contacts, ...model.hiddenBots]
      .filter((item) => item.kind === 'agent')
      .map(profileOf)
      .filter((profile) => offers(room, profile))
  )
  if (model.isDemo) updateSampleMembers(room, profiles, offered)
  else await updateMembers(room, profiles, offered, onlineLink(model))
  model.roomEdits += 1
  model.contacts = model.contacts.map((item) => (item.id === contact.id ? { ...item, memberIds: memberProfiles(room) } : item))
  listed(model)
  nameRoomMembers(model)
}

/** Stops a room and deletes it and its messages for good. Its Bots and their chats stay. */
export async function deleteRoom(model: GatewayModel, contact: Contact) {
  const room = model.rooms.get(contact.id)
  if (!room) return
  if (!model.isDemo) await room.disband(onlineLink(model))
  model.roomEdits += 1
  model.rooms.delete(contact.id)
  room.dispose()
  model.drafts.forget(contact.id)
  model.contacts = model.contacts.filter((item) => item.id !== contact.id)
  model.sections.move(contact, null)
  model.sections.setPinned(false, contact)
  if (model.visibleContactId === contact.id) model.setVisibleContact(null)
  listed(model)
}

/** The demo has no gateway: a new room starts empty, and its members don't answer. */
function addDemoRoom(model: GatewayModel, name: string, profiles: string[], settings: RoomSettings): string {
  const summary: RoomSummary = {
    id: `demo-${uuid().slice(0, 8).toLowerCase()}`,
    name: name.trim(),
    members: profiles.map((profile) => ({ id: profile, profile, handle: profile })),
    updatedAt: Date.now(),
    latestSeq: 0
  }
  const room = model.makeRoomThread(summary)
  room.showDemoRoom([], settings)
  model.rooms.set(roomContactId(summary.id), room)
  model.contacts = [...model.contacts, contactFromRoom(summary)]
  listed(model)
  return room.contactId
}
