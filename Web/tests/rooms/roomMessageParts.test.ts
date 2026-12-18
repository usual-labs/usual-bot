/**
 * Port of RoomMessagePartsTests.swift and RoomTests.swift's naming cases: which message a late
 * reply answers, files in rooms, Bots named as the sidebar names them, and changing who's in a room.
 */
import { describe, expect, it } from 'vitest'
import type { Content } from '@/model/chat/transcriptItem'
import { readable } from '@/model/chat/summary'
import { parseRoomEvent, parseRoomMember, parseRoomSummary, type RoomEvent, type RoomMember } from '@/model/rooms/room'
import { parseRoomCalls } from '@/model/rooms/roomCalls'
import { filesProblem } from '@/model/rooms/roomFiles'
import { roster, updateSampleMembers } from '@/model/rooms/roomMembers'
import { fileManifest, roomFiles, roomUpload } from '@/model/rooms/roomMessages'
import { RoomState } from '@/model/rooms/roomState'
import { RoomThread } from '@/model/rooms/RoomThread'
import { event, gateway, launchRoom, member, user } from './fixtures'

const rows = launchRoom.members
const members = () => rows.map(parseRoomMember).filter((item): item is RoomMember => item !== null)
const parsed = (events: unknown[]) => events.map(parseRoomEvent).filter((item): item is RoomEvent => item !== null)
const contents = (room: RoomState): Content[] => room.items.map((item) => item.content)
const reply = (id: string, text: string, discussion: string, round = 0) => ({ member_id: id, text, discussion_event_id: discussion, round_index: round })

function state(events: unknown[] = []) {
  const room = new RoomState(members())
  room.apply(parsed(events))
  return room
}

function thread(isDemo = false) {
  const context = { gatewayId: 'gw', isDemo, link: () => null, sidebarChanged: () => undefined, alert: () => undefined, alertWithdrawn: () => undefined }
  return new RoomThread(context, parseRoomSummary(launchRoom)!)
}

const bytes = (text: string) => new TextEncoder().encode(text)
const attachment = (name: string, size: number) => ({ id: name, name, data: new Blob([new Uint8Array(size)]) })

describe('which message a reply answers', () => {
  it('quotes nothing for a reply right after its message or its siblings', () => {
    const room = state([
      event(1, 'message.user', user, { text: 'What’s left?', thread_id: 't' }, 'q'),
      event(2, 'message.member', member('m-writer'), reply('m-writer', 'The post.', 'q')),
      event(3, 'message.member', member('m-scout'), reply('m-scout', 'Pricing.', 'q'))
    ])
    expect(room.items.every((item) => room.replyTo(item.id) === undefined)).toBe(true)
  })

  it('quotes what a reply answers once the talk moved on', () => {
    const room = state([
      event(1, 'message.user', user, { text: 'What’s left?', thread_id: 't' }, 'q'),
      event(2, 'message.user', user, { text: '@scout and pricing?', thread_id: 'u' }, 'p'),
      event(3, 'message.member', member('m-writer'), reply('m-writer', 'The post.', 'q'))
    ])
    const quote = room.replyTo(room.items.at(-1)!.id)
    expect(quote).toEqual({ itemId: room.items[0].id, memberId: null, text: 'What’s left?' })
  })

  it('has a later round answer the reply that handed it on', () => {
    const room = state([
      event(1, 'message.user', user, { text: 'Plan the launch', thread_id: 't' }, 'q'),
      event(2, 'message.member', member('m-writer'), reply('m-writer', 'Draft done. @scout check the numbers', 'q'), 'w'),
      event(3, 'message.member', member('m-scout'), reply('m-scout', 'On it.', 'q')),
      event(4, 'message.member', member('m-scout'), reply('m-scout', 'Numbers check out.', 'q', 1))
    ])
    expect(room.replyTo(room.items.at(-1)!.id)?.memberId).toBe('m-writer')
  })
})

describe('files in rooms', () => {
  it('takes files alone as a message', () => {
    const manifest = [{ attachment_id: 'att_0123456789abcdef0123456789abcdef', kind: 'image', name: 'hero.png', size: 1200, mime: 'image/png' }]
    const room = state([event(1, 'message.user', user, { text: '', thread_id: 't', attachments: manifest })])
    const item = room.items[0]
    expect(item.content).toEqual({ kind: 'user', text: '' })
    const file = room.files.get(item.id)![0]
    expect(file.eventId).toBe('e1')
    expect(file.kind).toBe('image')
    expect(fileManifest(file)).toEqual(manifest[0])
    expect(readable('')).toBe('Sent a file')
  })

  it('leaves out entries it can’t read', () => {
    expect(roomFiles([{ name: 'x' }, { attachment_id: 'a', name: 'n', kind: 'zip' }], 'e')).toEqual([{ attachmentId: 'a', eventId: 'e', kind: 'file', name: 'n', size: 0, mime: 'application/octet-stream' }])
  })

  it('files uploads as the gateway checks them', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    expect(roomUpload('a.png', png)).toMatchObject({ kind: 'image', mime: 'image/png' })
    // Named an image, but isn't one: it goes as a plain file.
    expect(roomUpload('b.png', bytes('hello'))).toMatchObject({ kind: 'file', mime: 'application/octet-stream' })
    expect(roomUpload('c.pdf', bytes('%PDF-1.7')).kind).toBe('pdf')
    expect(roomUpload('notes.md', bytes('# Hi')).mime).toBe('text/markdown')
    expect(roomUpload('notes.md', new Uint8Array([0xff, 0xfe, 0])).mime).toBe('application/octet-stream')
    expect(roomUpload('data', bytes('plain words')).mime).toBe('text/plain')
    expect(roomUpload('dir/x.txt', bytes('x')).name).toBe('dir-x.txt')
    expect(roomUpload('..', bytes('x')).name).toBe('file')
  })

  it('says too many or too large files before sending', () => {
    const small = attachment('a.txt', 1)
    expect(filesProblem([small])).toBeNull()
    expect(filesProblem(Array.from({ length: 9 }, () => small))).toBe('A room message takes up to 8 files. Remove some and send again.')
    expect(filesProblem([attachment('big.bin', 15_000_001)])).toBe('“big.bin” is over the room’s 15 MB limit for a file.')
    expect(filesProblem([attachment('a.bin', 14_000_000), attachment('b.bin', 14_000_000)])).toContain('more than the room’s 25 MB')
  })
})

describe('Bots named as the sidebar names them', () => {
  it('names Bots in notices as the sidebar does', () => {
    const room = state()
    room.useNames(new Map([['writer', 'UX Writer'], ['scout', 'Field Scout']]))
    room.apply(
      parsed([
        event(1, 'message.member', member('m-scout'), { member_id: 'm-scout', text: 'Hi, @writer!' }),
        event(2, 'turn.cancelled', gateway, { member_id: 'm-scout' }),
        event(3, 'turn.deferred', gateway, { member_id: 'm-writer' })
      ])
    )
    expect(contents(room)).toEqual([
      { kind: 'member', id: 'm-scout', text: 'Hi, @writer!' },
      { kind: 'notice', text: 'Field Scout handed off to UX Writer' },
      { kind: 'notice', text: 'Field Scout stopped' },
      { kind: 'notice', text: 'UX Writer’s turn was put off' }
    ])
    expect(room.name('m-writer')).toBe('UX Writer')
  })

  it('renames a Bot renamed later in what the room shows, keeping its rows', () => {
    const room = state([
      event(1, 'message.member', member('m-scout'), { member_id: 'm-scout', text: '@writer over to you' }),
      event(2, 'message.user', user, { text: 'Thanks', thread_id: 't' })
    ])
    room.addNotice('Your message didn’t send')
    const before = room.items
    expect(room.useNames(new Map([['writer', 'Quill']]))).toBe(true)
    expect(contents(room)).toEqual([
      { kind: 'member', id: 'm-scout', text: '@writer over to you' },
      { kind: 'notice', text: 'Scout handed off to Quill' },
      { kind: 'user', text: 'Thanks' },
      { kind: 'notice', text: 'Your message didn’t send' }
    ])
    // The same rows, so a NEW line or a search jump still finds its message.
    expect(room.items.map((item) => item.id)).toEqual(before.map((item) => item.id))
    expect(room.items.map((item) => item.date)).toEqual(before.map((item) => item.date))
    expect(room.cursor).toBe(2)
    expect(room.useNames(new Map([['writer', 'Quill']]))).toBe(false)
    room.apply(parsed([event(3, 'message.member', member('m-writer'), { member_id: 'm-writer', text: 'Welcome' })]))
    expect(room.items).toHaveLength(5)
  })
})

describe('changing who’s in a room', () => {
  it('says who joined and left, and keeps old names', () => {
    const room = state([
      event(1, 'message.member', member('m-scout'), { member_id: 'm-scout', text: 'Hi' }),
      event(2, 'room.members_changed', { kind: 'system', id: 'room-control' }, { previous_members: rows, members: [rows[0], { member_id: 'ops', profile: 'ops', handle: 'ops' }] })
    ])
    expect(contents(room)).toContainEqual({ kind: 'notice', text: 'Ops joined the room' })
    expect(contents(room)).toContainEqual({ kind: 'notice', text: 'Scout left the room' })
    expect(room.member('m-scout')).toBeUndefined()
    expect(room.name('m-scout')).toBe('Scout')
    expect(room.formerMember('scout')?.id).toBe('m-scout')
  })

  it('keeps members as listed and seats a new Bot', () => {
    const room = thread()
    room.rosterRows = [
      ...rows,
      { member_id: 'peer', profile: 'far', handle: 'far', joined_at: 1, target: { kind: 'peer', peer_id: 'p', installation_id: 'i', profile: 'far', capability_digest: 'd' } }
    ]
    const sent = roster(room, ['writer', 'ops'])
    expect(sent.map((row) => row.member_id)).toEqual(['m-writer', 'peer', 'ops'])
    // Only the fields the gateway takes back.
    expect(sent[1].joined_at).toBeUndefined()
    expect(sent[2].target).toEqual({ kind: 'local', profile: 'ops' })
  })

  it('keeps a member whose Bot wasn’t offered', () => {
    const room = thread()
    room.rosterRows = rows
    // Scout's Bot isn't in this browser's list, so the sheet didn't offer it: only Writer could leave.
    expect(roster(room, ['ops'], new Set(['writer', 'ops'])).map((row) => row.member_id)).toEqual(['m-scout', 'ops'])
  })

  it('seats a Bot that left again under its old member ID', () => {
    const room = thread(true)
    room.showDemoRoom([])
    updateSampleMembers(room, ['writer'], new Set(['writer', 'scout']))
    expect(room.state.members.map((item) => item.id)).toEqual(['m-writer'])
    updateSampleMembers(room, ['writer', 'scout'], new Set(['writer', 'scout']))
    expect(room.state.members.map((item) => item.id)).toEqual(['m-writer', 'm-scout'])
    expect(contents(room.state).slice(-2)).toEqual([
      { kind: 'notice', text: 'Scout left the room' },
      { kind: 'notice', text: 'Scout joined the room' }
    ])
  })

  it('reads which room calls the gateway takes', () => {
    expect(parseRoomCalls({ methods: ['groups.send', 'groups.members.update', 3], seatable_profiles: ['ops'] })).toEqual({
      methods: new Set(['groups.send', 'groups.members.update']),
      seatable: new Set(['ops'])
    })
    expect(parseRoomCalls({}).seatable).toBeNull()
  })
})
