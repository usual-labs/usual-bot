/**
 * Port of RoomTests.swift's live-room and file cases: a room that's told when it moves, files sent
 * through the real link, and a change of members naming the room's revision.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { parseRoomSummary } from '@/model/rooms/room'
import { roomFileData, sendWithFiles } from '@/model/rooms/roomFiles'
import { updateMembers } from '@/model/rooms/roomMembers'
import { RoomThread } from '@/model/rooms/RoomThread'
import { ScriptedGateway, until } from '../chat/gateway'
import { launchRoom } from './fixtures'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

async function open() {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect()
  const context = {
    gatewayId: 'gw',
    isDemo: false,
    link: () => (gateway.link.isOnline ? gateway.link : null),
    sidebarChanged: () => undefined,
    alert: () => undefined,
    alertWithdrawn: () => undefined
  }
  return { room: new RoomThread(context, parseRoomSummary(launchRoom)!), gateway }
}

/** A room as Hermes 0.23.3 and later report it: it says when it moves. */
const pushing = { room: { ...launchRoom, revision: 7 }, change_events: true, driver_status: { running: true } }

async function read(room: RoomThread, gateway: ScriptedGateway, status: unknown = pushing) {
  const first = gateway.sent.length
  const synced = room.sync()
  await gateway.answer(first, 'groups.log', { events: [], has_more: false })
  await gateway.answer(first + 1, 'groups.state', status)
  await synced
}

describe('a room that’s told when it moves', () => {
  it('polls only as a backstop, and keeps the revision and members as listed', async () => {
    const { room, gateway } = await open()
    expect(room.pollInterval).toBe(2000)
    await read(room, gateway)
    expect(room.pushesChanges).toBe(true)
    expect(room.pollInterval).toBe(30_000)
    expect(room.revision).toBe(7)
    expect(room.rosterRows).toEqual(launchRoom.members)
  })

  it('reads once more when told of a change during a read', async () => {
    const { room, gateway } = await open()
    const first = room.sync()
    await until(() => gateway.sent.length === 1, 'the first read')
    // Told meanwhile: the read under way may have missed it.
    void room.sync()
    await gateway.answer(0, 'groups.log', { events: [], has_more: false })
    await gateway.answer(1, 'groups.state', pushing)
    await gateway.answer(2, 'groups.log', { events: [], has_more: false })
    await gateway.answer(3, 'groups.state', pushing)
    await first
    expect(gateway.sent).toHaveLength(4)
  })
})

describe('files in a room', () => {
  const file = (name: string, text: string) => ({ id: name, name, data: new Blob([text]) })

  it('sends each file up first, then the message naming them', async () => {
    const { room, gateway } = await open()
    room.methods = new Set(['groups.attachment.upload', 'groups.attachment.download'])
    await read(room, gateway)
    const sending = sendWithFiles(room, ' Here ', [file('notes.md', '# Hi')])
    expect(room.pending.map((message) => message.files)).toEqual([['notes.md']])
    const upload = await gateway.answer(2, 'groups.attachment.upload', { attachment_id: 'att_1', kind: 'file', name: 'notes.md', size: 4, mime: 'text/markdown' })
    expect(upload).toMatchObject({ room_id: 'r1', kind: 'file', name: 'notes.md', mime: 'text/markdown', data_base64: btoa('# Hi') })
    expect(String(upload.upload_id)).toMatch(/^up-/)
    const sent = await gateway.answer(3, 'groups.send', { accepted: true })
    expect(sent.payload).toEqual({ text: 'Here', thread_id: sent.event_id, attachments: [{ attachment_id: 'att_1', kind: 'file', name: 'notes.md', size: 4, mime: 'text/markdown' }] })
    expect(await sending).toBe(true)
    // What you sent is read from this browser, not the gateway.
    const data = await roomFileData(room, { attachmentId: 'att_1', eventId: 'e9', kind: 'file', name: 'notes.md', size: 4, mime: 'text/markdown' })
    expect(await data.text()).toBe('# Hi')
  })

  it('keeps a message whose file didn’t go up, and sends it again under the same upload', async () => {
    const { room, gateway } = await open()
    room.methods = new Set(['groups.attachment.upload', 'groups.attachment.download'])
    await read(room, gateway)
    const notes = file('notes.md', '# Hi')
    const failed = sendWithFiles(room, 'Here', [notes])
    const first = await gateway.answer(2, 'groups.attachment.upload', {}, { code: -32000, message: 'disk full' })
    expect(await failed).toBe(false)
    expect(room.pending).toEqual([])
    expect(room.state.items.at(-1)?.content).toMatchObject({ kind: 'notice', text: expect.stringContaining('Didn’t send. It’s back in the message box') })
    void sendWithFiles(room, 'Here', [notes])
    const again = await gateway.answer(3, 'groups.attachment.upload', { attachment_id: 'att_2' })
    expect(again.upload_id).toBe(first.upload_id)
  })

  it('reads a file from the gateway', async () => {
    const { room, gateway } = await open()
    const reading = roomFileData(room, { attachmentId: 'att_3', eventId: 'e2', kind: 'image', name: 'a.png', size: 3, mime: 'image/png' })
    const asked = await gateway.answer(0, 'groups.attachment.download', { data_base64: btoa('abc') })
    expect(asked).toEqual({ room_id: 'r1', event_id: 'e2', attachment_id: 'att_3' })
    const data = await reading
    expect(data.type).toBe('image/png')
    expect(await data.text()).toBe('abc')
  })
})

describe('changing members on the gateway', () => {
  it('names the room’s revision and takes the gateway’s answer', async () => {
    const { room, gateway } = await open()
    await read(room, gateway)
    const updating = updateMembers(room, ['writer', 'ops'], new Set(['writer', 'scout', 'ops']), gateway.link)
    const ops = { member_id: 'ops', profile: 'ops', handle: 'ops', target: { kind: 'local', profile: 'ops' } }
    const asked = await gateway.answer(2, 'groups.members.update', { room: { revision: 8, members: [launchRoom.members[0], ops] } })
    expect(asked.expected_revision).toBe(7)
    expect(String(asked.event_id)).toMatch(/^members-/)
    expect(asked.members).toEqual([launchRoom.members[0], ops])
    await gateway.answer(3, 'groups.log', { events: [], has_more: false })
    await gateway.answer(4, 'groups.state', { ...pushing, room: { ...launchRoom, revision: 8, members: [launchRoom.members[0], ops] } })
    await updating
    expect(room.state.members.map((member) => member.id)).toEqual(['m-writer', 'ops'])
    expect(room.revision).toBe(8)
  })
})
