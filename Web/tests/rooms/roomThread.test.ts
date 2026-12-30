/**
 * A room read, sent to and answered through the real link and canonical channel. The model-level cases
 * (creating with a lead, the room list racing an edit) need the gateway model and aren't here.
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { newLineItem } from '@/model/chat/readState'
import { parseRoomSummary } from '@/model/rooms/room'
import { createRoomOn } from '@/model/rooms/roomEditing'
import { roomSettings } from '@/model/rooms/roomSettings'
import { RoomThread, userEventId } from '@/model/rooms/RoomThread'
import { ScriptedGateway, until } from '../chat/gateway'
import { context, event, gateway as gatewayActor, launchRoom, member, user } from './fixtures'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

interface Heard {
  alerts: AgentAlert[]
  withdrawn: string[]
}

async function open() {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect()
  const heard: Heard = { alerts: [], withdrawn: [] }
  const room = new RoomThread(
    {
      gatewayId: 'gw',
      isDemo: false,
      link: () => (gateway.link.isOnline ? gateway.link : null),
      sidebarChanged: () => undefined,
      alert: (alert) => heard.alerts.push(alert),
      alertWithdrawn: (id) => heard.withdrawn.push(id)
    },
    parseRoomSummary(launchRoom)!
  )
  return { room, gateway, heard }
}

/** Reads the room once, with `status` as `groups.state`'s answer and `events` as its log. */
async function sync(room: RoomThread, gateway: ScriptedGateway, status: unknown, events: unknown[] = []) {
  const first = gateway.sent.length
  const synced = room.sync()
  const log = await gateway.answer(first, 'groups.log', { events, has_more: false })
  const state = await gateway.answer(first + 1, 'groups.state', status)
  await synced
  return { log, state }
}

/** A room whose service is running and has nothing to do. */
const idle = { room: launchRoom, driver_status: { running: true } }

const status = {
  room: launchRoom,
  driver_status: {
    running: true,
    working: true,
    member_activity: [{ member_id: 'm-writer', status: 'running' }],
    pending_actions: [
      {
        kind: 'approval',
        task_id: 'k1',
        execution_generation: 2,
        session_id: 's9',
        request_id: 'req-1',
        member_id: 'm-writer',
        approval: { request_id: 'req-1', command: 'git push', description: 'Push', choices: ['once', 'session', 'always', 'deny'] }
      }
    ]
  }
}

const retrying = (taskId = 't1') => ({ driver_status: { running: true, working: false, pending_actions: [{ kind: 'retry', task_id: taskId }] } })
const notices = (room: RoomThread) => room.state.items.flatMap((item) => (item.content.kind === 'notice' ? [item.content.text] : []))
const lastNotice = (room: RoomThread) => notices(room).at(-1) ?? ''

describe('a room on the gateway', () => {
  it('reads the log, then the status', async () => {
    const { room, gateway } = await open()
    const { log, state } = await sync(room, gateway, status, [event(1, 'message.user', user, { text: 'Hi', thread_id: 't' })])
    expect(log).toEqual({ room_id: 'r1', since_seq: 0, limit: 200 })
    expect(state).toEqual({ room_id: 'r1' })
    expect(room.phase).toBe('ready')
    expect(room.state.items.map((item) => item.content)).toEqual([{ kind: 'user', text: 'Hi' }])
    expect([...room.working]).toEqual(['m-writer'])
    const approval = room.approvals[0]
    expect(approval.memberId).toBe('m-writer')
    // Rooms take only these.
    expect(approval.prompt.choices).toEqual(['once', 'deny'])
    expect(room.activity).toBe('needsYou')
  })

  it('says only that someone is answering, on gateways before member activity', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, { room: launchRoom, driver_status: { running: true, working: true } })
    expect(room.working.size).toBe(0)
    expect(room.isBusy).toBe(true)
    expect(room.activity).toBe('working')
  })

  it('doesn’t count queued turns as replying', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, {
      room: launchRoom,
      driver_status: { running: true, working: true, member_activity: [{ member_id: 'm-writer', status: 'running' }, { member_id: 'm-scout', status: 'queued' }] }
    })
    expect([...room.working]).toEqual(['m-writer'])
  })

  it('shows a sent message until the log has it', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, idle)
    room.send('  @writer go  ')
    expect(room.pending.map((item) => item.text)).toEqual(['@writer go'])
    const sent = await gateway.answer(2, 'groups.send', { accepted: true })
    const clientId = sent.event_id as string
    expect(sent.payload).toEqual({ text: '@writer go', thread_id: clientId })
    await gateway.answer(3, 'groups.log', {
      events: [event(1, 'message.user', user, { text: '@writer go', thread_id: clientId }, userEventId(clientId))],
      has_more: false
    })
    await gateway.answer(4, 'groups.state', idle)
    await until(() => room.pending.length === 0, 'the message to land')
    expect(room.state.items.map((item) => item.content)).toEqual([{ kind: 'user', text: '@writer go' }])
  })

  it('puts a message that didn’t send back in the box', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, idle)
    room.send('@writer go')
    await gateway.answer(2, 'groups.send', undefined, { code: 4123, message: 'worker unavailable' })
    await until(() => room.pending.length === 0, 'the message to come back')
    expect(room.unsent).toBe('@writer go')
    expect(lastNotice(room)).toContain('worker unavailable')
  })

  it('can’t send while the room service is down', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, { room: launchRoom })
    expect(room.driverRunning).toBe(false)
    expect(room.canSend).toBe(false)
  })

  it('answers an approval for the exact task', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, status)
    room.answer(room.approvals[0], 'once')
    const params = await gateway.answer(2, 'groups.approve', { approved: true })
    expect(params).toEqual({ room_id: 'r1', member_id: 'm-writer', task_id: 'k1', execution_generation: 2, choice: 'once', request_id: 'req-1' })
    const last = room.state.items[room.state.items.length - 1].content
    expect(last.kind === 'approvals' ? last.answers : null).toEqual([{ command: 'git push', choice: 'once', asker: expect.any(String), subject: 'command' }])
  })

  it('offers a stopped turn again, and needs you', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, retrying())
    expect(room.retries).toEqual(['t1'])
    expect(room.activity).toBe('needsYou')
    room.retry('t1')
    expect(room.retries).toEqual([])
    const params = await gateway.answer(2, 'groups.retry', { retried: true })
    expect(params).toEqual({ room_id: 'r1', task_id: 't1' })
  })

  // The gateway's retry names only its task: the member who stopped answering as it appeared is
  // the one it belongs to.
  it('puts a stopped turn to the member who stopped answering', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, { driver_status: { running: true, member_activity: [{ member_id: 'm-scout', status: 'running' }] } })
    await sync(room, gateway, retrying())
    expect(room.retryMember('t1')).toBe('m-scout')
  })

  it('names no one when two stopped at once', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, {
      driver_status: { running: true, member_activity: [{ member_id: 'm-scout', status: 'running' }, { member_id: 'm-atlas', status: 'queued' }] }
    })
    await sync(room, gateway, retrying())
    expect(room.retryMember('t1')).toBeNull()
  })

  // Without the task the gateway reported, dismissing is `groups.stop`, which unblocks the room.
  it('stops the room to dismiss a stopped turn the gateway named no task for', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, retrying())
    expect(room.dismissStopsOthers('t1')).toBe(true)
    room.dismiss('t1')
    expect(room.retries).toEqual([])
    expect(room.activity).toBe('idle')
    const params = await gateway.answer(2, 'groups.stop', { cancelled: 1 })
    expect(params.room_id).toBe('r1')
    expect(params.cancel_id).toMatch(/^usualbot-/)
  })

  it('discards only that turn when the gateway said whose it is', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, { driver_status: { running: true, pending_actions: [{ kind: 'retry', task_id: 't1', member_id: 'm-scout', execution_generation: 7 }] } })
    expect(room.dismissStopsOthers('t1')).toBe(false)
    room.dismiss('t1')
    const params = await gateway.answer(2, 'groups.discard', { discarded: true })
    expect(params).toEqual({ room_id: 'r1', task_id: 't1', member_id: 'm-scout', execution_generation: 7 })
  })

  it('says a retry failed', async () => {
    const { room, gateway } = await open()
    room.retry('t1')
    await gateway.answer(0, 'groups.retry', undefined, { code: 4123, message: 'worker unavailable' })
    await until(() => room.state.items.length > 0, 'the notice')
    expect(lastNotice(room)).toContain('worker unavailable')
  })
})

describe('editing a room', () => {
  it('seats Bots by profile when it creates a room', async () => {
    const { gateway } = await open()
    const created = createRoomOn(gateway.link, ' Launch room ', ['writer', 'scout'])
    const params = await gateway.answer(0, 'groups.create', { room: launchRoom })
    // The gateway checks these exact fields (gateway/hosted_room_discussion.py `_validate_member`).
    expect(params).toEqual({
      room_id: params.room_id,
      name: 'Launch room',
      members: [
        { member_id: 'writer', profile: 'writer', handle: 'writer', target: { kind: 'local', profile: 'writer' } },
        { member_id: 'scout', profile: 'scout', handle: 'scout', target: { kind: 'local', profile: 'scout' } }
      ]
    })
    expect(params.room_id).toMatch(/^[0-9a-f-]{36}$/)
    expect((await created).id).toBe('r1')
  })

  it('passes on the gateway’s reason a room wasn’t created', async () => {
    const { gateway } = await open()
    const created = createRoomOn(gateway.link, 'Solo', ['writer']).catch((error: Error) => error)
    await gateway.answer(0, 'groups.create', undefined, { code: 5111, message: 'members must contain between 2 and 6 entries' })
    expect(((await created) as Error).message).toContain('members must contain between 2 and 6 entries')
  })

  it('renames with an event ID that makes a repeat harmless', async () => {
    const { room, gateway } = await open()
    const done = room.rename('Launch', gateway.link)
    const params = await gateway.answer(0, 'groups.rename', { room: launchRoom })
    await done
    expect(params.room_id).toBe('r1')
    expect(params.name).toBe('Launch')
    expect(params.event_id).toMatch(/.+/)
  })

  it('keeps the old name when a rename fails', async () => {
    const { room, gateway } = await open()
    const done = room.rename('Launch', gateway.link).catch((error: unknown) => error)
    await gateway.answer(0, 'groups.rename', undefined, { code: 4123, message: 'worker unavailable' })
    expect(await done).toBeInstanceOf(Error)
    expect(room.name).toBe('Launch room')
  })

  it('disbands a deleted room', async () => {
    const { room, gateway } = await open()
    const done = room.disband(gateway.link)
    const params = await gateway.answer(0, 'groups.disband', { tombstone: {} })
    await done
    expect(params.room_id).toBe('r1')
  })
})

describe('a room’s settings', () => {
  it('reads the lead and the routing the gateway takes', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, {
      room: launchRoom,
      context: context('lead', { lead: 'm-scout', purpose: 'Ship it', notes: 'Facts' }),
      driver_status: { running: true, max_continues: 5, routing_modes: ['everyone', 'lead', 'auto'] }
    })
    expect(room.settings).toEqual(roomSettings({ purpose: 'Ship it', notes: 'Facts', routing: 'lead', leadId: 'm-scout' }))
    expect(room.leadId).toBe('m-scout')
    expect(room.routingModes).toEqual(['everyone', 'lead', 'auto'])
  })

  it('has none on an older gateway', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, idle)
    expect(room.settings).toBeNull()
    expect(room.routingModes).toEqual([])
    expect(room.leadId).toBeNull()
  })

  it('offers everyone and a lead on a gateway from before the room picked', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, { room: launchRoom, context: context('everyone'), driver_status: { running: true } })
    expect(room.routingModes).toEqual(['everyone', 'lead'])
  })

  it('sends no routing to a gateway with only a purpose and notes', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, { room: launchRoom, context: { purpose: 'Ship it', notes: '' }, driver_status: {} })
    expect(room.settings?.purpose).toBe('Ship it')
    expect(room.routingModes).toEqual([])
    const saved = room.save(roomSettings({ purpose: 'Ship it', notes: 'New' }), gateway.link)
    const params = await gateway.answer(2, 'groups.context', { context: { purpose: 'Ship it', notes: 'New' } })
    await saved
    expect(params).not.toHaveProperty('routing')
    expect(params).not.toHaveProperty('lead_member_id')
    expect(params.notes).toBe('New')
  })

  // `groups.context` saves all four together, so a change of lead sends the purpose and notes too.
  it('sends everything when saving, and takes the gateway’s answer', async () => {
    const { room, gateway } = await open()
    await sync(room, gateway, { room: launchRoom, context: context('everyone', { purpose: 'Ship it' }), driver_status: {} })
    const changed = roomSettings({ purpose: 'Ship it', notes: '', routing: 'lead', leadId: 'm-scout' })
    const saved = room.save(changed, gateway.link)
    const params = await gateway.answer(2, 'groups.context', { context: context('lead', { lead: 'm-scout', purpose: 'Ship it' }), event: {} })
    await saved
    expect(params).toEqual({ room_id: 'r1', event_id: params.event_id, purpose: 'Ship it', notes: '', routing: 'lead', lead_member_id: 'm-scout' })
    expect(params.event_id).toMatch(/.+/)
    expect(room.settings).toEqual(changed)
  })

  const paused = (maxContinues?: number) => ({
    status: { room: launchRoom, context: context('everyone'), driver_status: { running: true, ...(maxContinues === undefined ? {} : { max_continues: maxContinues }) } },
    events: [
      event(1, 'message.user', user, { text: 'Plan the launch', thread_id: 't1' }, 'u1'),
      event(2, 'room.activity', gatewayActor, { status: 'bounded', reason_code: 'max_rounds', thread_id: 't1', discussion_event_id: 'u1' })
    ]
  })

  it('names the discussion to carry on', async () => {
    const { room, gateway } = await open()
    const { status: state, events } = paused(5)
    await sync(room, gateway, state, events)
    const pause = room.pause!
    expect(room.continuesLeft(pause)).toBe(5)
    room.carryOn(pause)
    expect(room.pause).toBeNull()
    const params = await gateway.answer(2, 'groups.continue', { continued: true, event: {} })
    expect(params).toEqual({ room_id: 'r1', discussion_event_id: 'u1' })
  })

  it('says a refused carry-on and offers it again', async () => {
    const { room, gateway } = await open()
    const { status: state, events } = paused(5)
    await sync(room, gateway, state, events)
    room.carryOn(room.pause!)
    await gateway.answer(2, 'groups.continue', undefined, { code: 4128, message: 'This discussion is not paused.' })
    await until(() => room.pause !== null, 'the offer again')
    expect(lastNotice(room)).toBe('Couldn’t continue: This discussion is not paused.')
  })

  it('offers nothing on a gateway that can’t carry on', async () => {
    const { room, gateway } = await open()
    const { status: state, events } = paused()
    await sync(room, gateway, state, events)
    expect(room.state.pause).not.toBeNull()
    expect(room.pause).toBeNull()
  })

  it('hides a pause you leave in this browser only', async () => {
    const { room, gateway } = await open()
    const { status: state, events } = paused(5)
    await sync(room, gateway, state, events)
    room.leavePaused(room.pause!)
    expect(room.pause).toBeNull()
    expect(gateway.sent).toHaveLength(2)
  })
})

describe('alerts about a room', () => {
  const reply = (seq: number, secondsAgo: number) => ({
    ...event(seq, 'message.member', member('m-scout'), { text: 'Found it' }),
    created_at: Date.now() / 1000 - secondsAgo
  })
  const quiet = { driver_status: { running: true, working: false, pending_actions: [] } }

  it('leaves a room’s views alone when a read finds nothing new', async () => {
    const { room, gateway } = await open()
    room.isVisible = true
    await sync(room, gateway, retrying(), [reply(1, 60)])
    let changes = 0
    const stop = room.subscribe(() => (changes += 1))
    await sync(room, gateway, retrying())
    stop()
    expect(changes).toBe(0)
  })

  it('isn’t news on the first load, but the next reply is', async () => {
    const { room, gateway, heard } = await open()
    await sync(room, gateway, quiet, [reply(1, 60)])
    expect(heard.alerts).toEqual([])
    await sync(room, gateway, quiet, [reply(2, -5)])
    expect(heard.alerts.map((alert) => alert.kind)).toEqual(['message'])
    expect(heard.alerts[0].subtitle).toBe('Scout')
    expect(heard.alerts[0].preview).toBe('Found it')
    expect(room.unreadCount).toBe(1)
  })

  it('alerts once about a stopped reply, and takes it back when it’s done', async () => {
    const { room, gateway, heard } = await open()
    await sync(room, gateway, retrying())
    await sync(room, gateway, retrying())
    expect(heard.alerts.map((alert) => alert.id)).toEqual(['t1'])
    expect(heard.alerts[0].kind).toBe('needsYou')
    await sync(room, gateway, quiet)
    expect(heard.withdrawn).toEqual(['t1'])
  })

  it('opened before it’s read, goes to the first reply you were missing', async () => {
    const { room, gateway } = await open()
    room.lastViewed = Date.now() - 60_000
    room.isVisible = true
    await sync(room, gateway, quiet, [reply(1, 90), reply(2, 30), reply(3, 20)])
    room.opened()
    const line = newLineItem(room.newLine!, room.state.items.map(({ id, content, date }) => ({ id, kind: content.kind, date })))
    expect(line).toBe(room.state.items[1].id)
    expect(room.lineLoads).toBe(1)
    // What comes while you're there isn't.
    await sync(room, gateway, quiet, [reply(4, -5)])
    expect(room.lineLoads).toBe(1)
  })

  it('doesn’t alert about a room on screen', async () => {
    const { room, gateway, heard } = await open()
    room.isVisible = true
    await sync(room, gateway, retrying(), [reply(1, -5)])
    expect(heard.alerts).toEqual([])
  })
})
