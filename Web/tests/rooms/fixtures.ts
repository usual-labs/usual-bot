/** A room as the gateway lists and logs it: RoomTests.swift's and RoomRoutingTests.swift's fixtures. */

/** A `groups.list` row shaped like `gateway/hosted_rooms.py::_room_from_row`. */
export const launchRoom = {
  room_id: 'r1',
  name: 'Launch room',
  members: [
    { member_id: 'm-writer', profile: 'writer', handle: 'writer', target: { kind: 'local', profile: 'writer' } },
    { member_id: 'm-scout', profile: 'scout', handle: 'scout', display_name: 'Scout' }
  ],
  authority_gateway_id: 'g1',
  authority_epoch: 1,
  revision: 3,
  created_at: 1_792_700_000.0,
  updated_at: 1_792_735_200.5,
  idempotent: false,
  latest_seq: 4
}

export const user = { kind: 'user', id: 'u1' }
export const gateway = { kind: 'gateway', id: 'g1' }
export const member = (id: string) => ({ kind: 'member', id })

/** A `groups.log` event shaped like `_event_from_row`. */
export function event(seq: number, kind: string, actor: unknown, payload: unknown, id?: string) {
  return { room_id: 'r1', seq, event_id: id ?? `e${seq}`, kind, actor, authority_epoch: 1, payload, created_at: 1_792_735_000 + seq, idempotent: false }
}

/** A `room.context_set` payload, as `gateway/hosted_room_context.py` writes it. */
export const context = (routing: string, { lead = '', purpose = '', notes = '' } = {}) => ({ purpose, notes, routing, lead_member_id: lead })

