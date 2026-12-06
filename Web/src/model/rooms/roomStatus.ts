/**
 * Port of HermesKit/Rooms/RoomThread.swift's `readStatus` and RoomThread+Settings.swift's
 * `readSettings`: what `groups.state` says of a room, read into plain values for `RoomThread`.
 */
import { bool, field, int, rows, str } from '@/gateway/json'
import { shortCommand } from '@/model/chat/prompts'
import { parseRoomMember, type RoomMember } from '@/model/rooms/room'
import { parseRetryAction, parseRoomApproval, type RoomApproval, type RoomRetryAction } from '@/model/rooms/roomApproval'
import { parseRoomSettings, type RoomRouting, roomRoutings, type RoomSettings } from '@/model/rooms/roomSettings'

/** The room service's status; `null` from `parseRoomStatus` when the gateway left it out, as it does while that service isn't running. */
export interface RoomStatus {
  running: boolean
  /** Members whose turn is running: queued turns wait behind another. */
  working: Set<string>
  /** Members with a turn running or queued. */
  live: Set<string>
  isBusy: boolean
  approvals: RoomApproval[]
  retries: RoomRetryAction[]
}

const memberOf = (row: unknown) => str(field(row, 'member_id'))
const ids = (values: unknown[]) => new Set(values.map(memberOf).filter((id): id is string => id !== undefined))

export function parseRoomStatus(result: unknown): RoomStatus | null {
  const status = field(result, 'driver_status')
  if (status === undefined || status === null) return null
  const activity = field(status, 'member_activity')
  const working = Array.isArray(activity) ? ids(activity.filter((row) => str(field(row, 'status')) !== 'queued')) : new Set<string>()
  const actions = rows(field(status, 'pending_actions'))
  return {
    running: bool(field(status, 'running')) ?? true,
    working,
    live: ids(rows(activity)),
    isBusy: working.size > 0 || bool(field(status, 'working')) === true,
    approvals: actions.map(parseRoomApproval).filter((approval): approval is RoomApproval => approval !== null),
    retries: actions.map(parseRetryAction).filter((action): action is RoomRetryAction => action !== null)
  }
}

/** The members `groups.state` seats, or none when it doesn't list them. */
export function statusMembers(result: unknown): RoomMember[] {
  return rows(field(field(result, 'room'), 'members'))
    .map(parseRoomMember)
    .filter((member): member is RoomMember => member !== null)
}

export interface SettingsRead {
  settings: RoomSettings | null
  routingModes: RoomRouting[]
  maxContinues: number | null
}

/**
 * `groups.state`'s `context`, and the routing the room service takes. A gateway before Hermes 0.23
 * sends no context; one with a purpose and notes but no routing sends no `routing`.
 */
export function readRoomSettings(result: unknown): SettingsRead {
  const context = field(result, 'context')
  if (context === undefined || context === null) return { settings: null, routingModes: [], maxContinues: null }
  const settings = parseRoomSettings(context)
  const status = field(result, 'driver_status')
  const maxContinues = int(field(status, 'max_continues')) ?? null
  if (field(context, 'routing') === undefined) return { settings, routingModes: [], maxContinues }
  // A room service that doesn't list them is one from before `auto`.
  const listed = field(status, 'routing_modes')
  const modes: RoomRouting[] = Array.isArray(listed) ? roomRoutings.filter((mode) => listed.includes(mode)) : ['everyone', 'lead']
  // The room's own stays offered, as the official app keeps it.
  return { settings, routingModes: modes.includes(settings.routing) ? modes : [...modes, settings.routing], maxContinues }
}

/** What a room waits on you for, in the words its alert says. */
export function waitingRequests(
  approvals: RoomApproval[],
  retries: string[],
  unretryable: Set<string>,
  retryMember: (taskId: string) => string | null,
  name: (memberId: string) => string
): { id: string; text: string }[] {
  return [
    ...approvals.map((approval) => ({ id: approval.id, text: `${name(approval.memberId)} wants to run “${shortCommand(approval.prompt)}”` })),
    ...retries.map((taskId) => {
      const member = retryMember(taskId)
      let text = 'A reply stopped partway. Open the room to try again.'
      if (unretryable.has(taskId)) text = 'A reply may not have finished. Open the room to dismiss it.'
      else if (member !== null) text = `${name(member)}’s reply stopped partway. Open the room to try again.`
      return { id: taskId, text }
    })
  ]
}
