/**
 * Port of HermesKit/Rooms/Room.swift: `RoomMember`, `RoomSummary` and the room's contact. Room
 * events (`RoomEvent`) are the room port's.
 */
import { type Contact, makeContact } from '@/model/contact'

/** A Bot seated in a room. */
export interface RoomMember {
  /** The room's own ID for this member; room events name members by it. */
  id: string
  /** The Hermes profile behind the member, when it lives on this gateway. */
  profile?: string
  /** What you @mention it as. */
  handle: string
  displayName?: string
}

/** One row of `groups.list`: a room hosted on this gateway. */
export interface RoomSummary {
  id: string
  name: string
  members: RoomMember[]
  /** ms since 1970. */
  updatedAt?: number
  /** Sequence number of the newest event; `0` for an empty log. */
  latestSeq: number
}

type JSONObject = Record<string, unknown>
const isObject = (value: unknown): value is JSONObject => typeof value === 'object' && value !== null && !Array.isArray(value)
const nonBlank = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value : undefined)

export function parseRoomMember(value: unknown): RoomMember | null {
  if (!isObject(value)) return null
  const profile = nonBlank(value.profile)
  const id = nonBlank(value.member_id) ?? profile
  if (!id) return null
  return { id, profile, handle: nonBlank(value.handle) ?? profile ?? id, displayName: nonBlank(value.display_name) }
}

/** A `groups.list` row; `null` for one without an ID, or one disbanded. */
export function parseRoomSummary(value: unknown): RoomSummary | null {
  if (!isObject(value) || typeof value.room_id !== 'string') return null
  if (value.disbanded_at !== undefined && value.disbanded_at !== null) return null
  const latest = typeof value.latest_seq === 'number' && Number.isFinite(value.latest_seq) ? Math.trunc(value.latest_seq) : 0
  return {
    id: value.room_id,
    name: nonBlank(value.name) ?? 'Room',
    members: Array.isArray(value.members) ? value.members.map(parseRoomMember).filter((member): member is RoomMember => member !== null) : [],
    updatedAt: typeof value.updated_at === 'number' ? value.updated_at * 1000 : undefined,
    latestSeq: latest
  }
}

/** Rooms share the sidebar with Bots, whose IDs are profile names. */
export function roomContactId(roomId: string): string {
  return `room:${roomId}`
}

/** The room behind a room contact's ID. */
export function roomIdOf(contactId: string): string | null {
  return contactId.startsWith('room:') ? contactId.slice(5) : null
}

/** A room as the sidebar lists it. */
export function contactFromRoom(summary: RoomSummary): Contact {
  return makeContact({
    id: roomContactId(summary.id),
    name: summary.name,
    kind: 'room',
    memberIds: summary.members.flatMap((member) => (member.profile ? [member.profile] : [])),
    lastActive: summary.updatedAt
  })
}
