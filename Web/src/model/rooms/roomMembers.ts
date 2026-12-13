/**
 * Port of HermesKit/Rooms/RoomThread+Members.swift: changing who's in a room after it was made
 * (`groups.members.update`, Hermes after 0.23.6). The room keeps its ID, messages and files; a Bot
 * that joins sees the recent conversation on its first turn.
 */
import { InvalidResponse } from '@/gateway/channel'
import { at, field, int, isObject, type JSONObject, rows, str, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { parseRoomEvent, parseRoomMember, type RoomMember } from '@/model/rooms/room'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** What a demo room takes: everything, as the newest Hermes does. */
export const sampleMethods: ReadonlySet<string> = new Set([
  'groups.send',
  'groups.stop',
  'groups.context',
  'groups.continue',
  'groups.members.update',
  'groups.attachment.upload',
  'groups.attachment.download'
])

/** Whether the gateway changes a room's members. */
export function editsMembers(room: RoomThread): boolean {
  return room.methods.has('groups.members.update')
}

/** Why the members can't be changed now, in the room's words; `null` when they can. Hermes takes the change only while the room has nothing running or waiting. */
export function membersLocked(room: RoomThread): string | null {
  if (room.approvals.length > 0) return 'Answer what the room is waiting on first, then change its members.'
  if (room.retries.length > 0) return 'Try again or dismiss the reply that stopped partway first.'
  if (room.isBusy || room.pending.length > 0) return 'Members can be changed once the Bots finish. Wait, or stop them.'
  return null
}

/** The profiles of the members on this gateway, in room order. */
export function memberProfiles(room: RoomThread): string[] {
  return room.state.members.flatMap((member) => (member.profile === undefined ? [] : [member.profile]))
}

/** Whether Change Members offers the Bot with `profile`: one the gateway would seat, or one already in the room, which can be taken out. */
export function offers(room: RoomThread, profile: string): boolean {
  return (room.seatable?.has(profile) ?? true) || memberProfiles(room).includes(profile)
}

/**
 * Seats `profiles` as the room's Bots on this gateway, out of the `offered` ones. A member on
 * another gateway, or one whose Bot wasn't offered, stays, as do the members kept, exactly as the
 * gateway listed them. A Bot that was in the room before comes back under its old member ID and
 * handle, which its old messages are filed under.
 */
export async function updateMembers(room: RoomThread, profiles: string[], offered: ReadonlySet<string>, link: Link) {
  const revision = room.revision
  if (revision === null) throw new InvalidResponse()
  const result = await link.request('groups.members.update', {
    room_id: room.roomId,
    event_id: `members-${uuid().toLowerCase()}`,
    expected_revision: revision,
    members: roster(room, profiles, offered)
  })
  const raw = at(result, 'room', 'members')
  if (Array.isArray(raw)) {
    room.rosterRows = raw
    const members = raw.map(parseRoomMember).filter((member): member is RoomMember => member !== null)
    if (members.length > 0) room.state.replaceMembers(members)
  }
  room.revision = int(at(result, 'room', 'revision')) ?? revision
  await room.sync()
}

/** The rows `groups.members.update` takes for `profiles`. Only an `offered` Bot can leave; `null` offers every Bot of this gateway. */
export function roster(room: RoomThread, profiles: string[], offered: ReadonlySet<string> | null = null): JSONObject[] {
  const kept = room.rosterRows.length === 0 ? room.state.members.map(memberRow) : room.rosterRows.map(input)
  const result = kept.filter((row) => {
    // Members on other gateways aren't offered here, so they stay.
    const profile = str(row.profile)
    if (str(at(row, 'target', 'kind')) === 'peer' || profile === undefined || !(offered?.has(profile) ?? true)) return true
    return profiles.includes(profile)
  })
  const seated = new Set(result.flatMap((row) => (typeof row.profile === 'string' ? [row.profile] : [])))
  for (const profile of profiles) {
    if (seated.has(profile)) continue
    const former = room.state.formerMember(profile)
    result.push(former ? memberRow(former) : seat(profile))
  }
  return result
}

const inputFields = new Set(['member_id', 'profile', 'handle', 'display_name', 'target'])

/** A row as `groups.state` sent it, with only the fields the gateway takes back. */
function input(row: unknown): JSONObject {
  if (!isObject(row)) return {}
  return Object.fromEntries(Object.entries(row).filter(([key]) => inputFields.has(key)))
}

/** The same for the demo, with no gateway: the change shows as Hermes logs it. */
export function updateSampleMembers(room: RoomThread, profiles: string[], offered: ReadonlySet<string>) {
  const previous = room.state.members.map(memberRow)
  const members = roster(room, profiles, offered)
  const event = parseRoomEvent({
    seq: room.cursor + 1,
    event_id: `demo-${uuid().toLowerCase()}`,
    kind: 'room.members_changed',
    actor: { kind: 'system', id: 'room-control' },
    payload: { previous_members: previous, members },
    created_at: Date.now() / 1000
  })
  if (event) room.state.apply([event])
  room.rosterRows = members
  room.update()
}

/** How a room seats a Bot of this gateway, as the official app does: under its profile. */
function seat(profile: string): JSONObject {
  return { member_id: profile, profile, handle: profile, target: { kind: 'local', profile } }
}

/** A member as `groups.members.update` takes it, for a member on this gateway. */
function memberRow(member: RoomMember): JSONObject {
  const row: JSONObject = { member_id: member.id, handle: member.handle }
  if (member.profile !== undefined) {
    row.profile = member.profile
    row.target = { kind: 'local', profile: member.profile }
  }
  if (member.displayName !== undefined) row.display_name = member.displayName
  return row
}

/** `groups.state`'s member rows as the gateway sent them, for `roster` to send back. */
export function rosterRowsIn(result: unknown): unknown[] | null {
  const raw = field(field(result, 'room'), 'members')
  return Array.isArray(raw) ? rows(raw) : null
}
