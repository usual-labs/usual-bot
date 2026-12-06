/**
 * Port of HermesKit/Rooms/RoomSettings.swift: who answers a room message, the room's purpose and
 * notes, and a discussion paused at its cap.
 */
import { field, int, nonBlank, str, uuid } from '@/gateway/json'

/**
 * Who answers a room message that @mentions nobody (`groups.state` → `context.routing`). An
 * @mention, `@all` and a routine's post always go straight to the Bots they name.
 * `everyone`: every member answers, Hermes's default and all an older gateway does. `lead`: the lead
 * reads the message first and picks who answers; with no pick, the lead answers. `auto`: one short
 * model call on the gateway picks; if it fails, everyone answers.
 */
export type RoomRouting = 'everyone' | 'lead' | 'auto'

export const roomRoutings: readonly RoomRouting[] = ['everyone', 'lead', 'auto']

export function parseRouting(value: unknown): RoomRouting | undefined {
  return roomRoutings.find((routing) => routing === value)
}

/**
 * A room's settings. Hermes calls them the room's context and saves all four together
 * (`groups.context`), so changing one sends the others as they are.
 */
export interface RoomSettings {
  /** One line on what the room is for; every member's turn carries it. */
  purpose: string
  /** Facts every member should keep in mind. */
  notes: string
  routing: RoomRouting
  /** The lead's member ID. Hermes keeps one only while `routing` is `lead`. */
  leadId: string | null
}

/** As long as the gateway takes (`gateway/hosted_room_context.py`). */
export const longestPurpose = 500
export const mostNotesBytes = 4096

export function roomSettings(fields: Partial<RoomSettings> = {}): RoomSettings {
  const routing = fields.routing ?? 'everyone'
  return { purpose: fields.purpose ?? '', notes: fields.notes ?? '', routing, leadId: routing === 'lead' ? (fields.leadId ?? null) : null }
}

/** `groups.state`'s `context`, or a `room.context_set` event's payload. */
export function parseRoomSettings(context: unknown): RoomSettings {
  return roomSettings({
    purpose: str(field(context, 'purpose')) ?? '',
    notes: str(field(context, 'notes')) ?? '',
    routing: parseRouting(field(context, 'routing')) ?? 'everyone',
    leadId: nonBlank(str(field(context, 'lead_member_id'))) ?? null
  })
}

export function sameSettings(lhs: RoomSettings | null, rhs: RoomSettings | null): boolean {
  if (lhs === null || rhs === null) return lhs === rhs
  return lhs.purpose === rhs.purpose && lhs.notes === rhs.notes && lhs.routing === rhs.routing && lhs.leadId === rhs.leadId
}

/** Why the gateway would refuse these, before asking it. */
export function settingsProblem(settings: RoomSettings): string | null {
  if ([...settings.purpose].length > longestPurpose) return `The purpose can be up to ${longestPurpose} characters.`
  if (new TextEncoder().encode(settings.notes).length > mostNotesBytes) return 'The notes are too long. Hermes keeps up to 4 KB of them.'
  if (settings.routing === 'lead' && settings.leadId === null) return 'Pick the Bot that leads.'
  return null
}

/**
 * `groups.context`'s params. `routes` is off for a gateway whose rooms have a purpose and notes but
 * no routing: it refuses keys it doesn't know.
 */
export function settingsParams(settings: RoomSettings, roomId: string, routes: boolean): Record<string, unknown> {
  const params: Record<string, unknown> = { room_id: roomId, event_id: uuid().toLowerCase(), purpose: settings.purpose, notes: settings.notes }
  if (routes) {
    params.routing = settings.routing
    params.lead_member_id = settings.routing === 'lead' ? (settings.leadId ?? '') : ''
  }
  return params
}

/**
 * A discussion the gateway paused at its cap on rounds or messages (`room.activity` `bounded`),
 * which `groups.continue` gives one more budget.
 */
export interface PausedDiscussion {
  /** `discussionId:grant`. */
  id: string
  /** The log event ID of the message the Bots were discussing. */
  discussionId: string
  /** Which Continue the next one is, from 1. Hermes allows `max_continues` of them. */
  grant: number
  limit: 'rounds' | 'messages'
}

export function pausedDiscussion(discussionId: string, grant: number, limit: PausedDiscussion['limit']): PausedDiscussion {
  return { id: `${discussionId}:${grant}`, discussionId, grant, limit }
}

/** `driver_status.max_continues`, when the gateway says. */
export function maxContinuesOf(status: unknown): number | null {
  return int(field(status, 'max_continues')) ?? null
}
