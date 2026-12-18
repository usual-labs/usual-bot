/**
 * Port of RoomTests.swift's parsing and state cases and RoomRoutingTests.swift's state cases: a
 * room's log as a conversation, who answers, and a discussion paused at its cap.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readable } from '@/model/chat/summary'
import type { Content } from '@/model/chat/transcriptItem'
import { parseRoomEvent, parseRoomSummary, type RoomEvent, roomContactId } from '@/model/rooms/room'
import { pausedDiscussion, roomSettings, settingsParams, settingsProblem } from '@/model/rooms/roomSettings'
import { mentionsIn, RoomState } from '@/model/rooms/roomState'
import { sha256Hex } from '@/model/rooms/sha256'
import { userEventId } from '@/model/rooms/RoomThread'
import { context, event, gateway, launchRoom, member, user } from './fixtures'

const message = (seq: number, text: string, thread?: string, actor: unknown = user) => event(seq, 'message.user', actor, { text, thread_id: thread ?? `t${seq}` }, `u${seq}`)

const parsed = (events: unknown[]) => events.map(parseRoomEvent).filter((item): item is RoomEvent => item !== null)

function state(events: unknown[] = []) {
  const room = new RoomState(parseRoomSummary(launchRoom)!.members)
  room.apply(parsed(events))
  return room
}

const contents = (room: RoomState): Content[] => room.items.map((item) => item.content)
const notices = (room: RoomState) => room.items.flatMap((item) => (item.content.kind === 'notice' ? [item.content.text] : []))

describe('a room’s parts', () => {
  it('reads a listed room', () => {
    const summary = parseRoomSummary(launchRoom)!
    expect(summary.name).toBe('Launch room')
    expect(summary.members.map((item) => item.handle)).toEqual(['writer', 'scout'])
    expect(summary.members.map((item) => item.profile)).toEqual(['writer', 'scout'])
    expect(summary.latestSeq).toBe(4)
    expect(roomContactId('r1')).toBe('room:r1')
    expect(parseRoomSummary({ room_id: 'gone', disbanded_at: 1.0 })).toBeNull()
  })

  it('files your message under the event ID the gateway gives it', () => {
    // python3 -c 'import hashlib; print("user:" + hashlib.sha256(b"3f2b1c9e-…").hexdigest())'
    expect(userEventId('3f2b1c9e-0d4a-4e7b-9a51-2c6f8e0b7d13')).toBe('user:d53d79d26be9c338e90b3087ad941ce69103f4dcb0da56a4b78ba2f32ccc2122')
  })

  // Pages served over plain HTTP have no `crypto.subtle`, so the hash is the page's own.
  it('hashes as SHA-256 does, past one block and with Unicode', () => {
    for (const text of ['', 'abc', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), 'ünïcode ✓ '.repeat(30)]) {
      expect(sha256Hex(text)).toBe(createHash('sha256').update(text).digest('hex'))
    }
  })

  it('leaves out of a preview the files a message carries', () => {
    expect(readable('Here’s the **teaser**.\nMEDIA:/home/hermes/.hermes/cache/video/teaser.mp4')).toBe('Here’s the teaser.')
    expect(readable('MEDIA:/home/hermes/.hermes/cache/video/teaser.mp4')).toBe('Sent a file')
  })
})

describe('a room’s conversation', () => {
  it('builds the conversation with handoffs', () => {
    const room = state([
      event(1, 'room.created', { kind: 'system', id: 'room-control' }, {}),
      message(2, 'Draft the 0.3.1 post', 't'),
      event(3, 'turn.started', gateway, { member_id: 'm-scout' }),
      event(4, 'message.member', member('m-scout'), { member_id: 'm-scout', text: 'Found 4 mentions. @writer over to you.', task_id: 'k' }),
      event(5, 'message.member', member('m-writer'), { member_id: 'm-writer', text: 'Draft ready.' })
    ])
    expect(contents(room)).toEqual([
      { kind: 'user', text: 'Draft the 0.3.1 post' },
      { kind: 'member', id: 'm-scout', text: 'Found 4 mentions. @writer over to you.' },
      { kind: 'notice', text: 'Scout handed off to Writer' },
      { kind: 'member', id: 'm-writer', text: 'Draft ready.' }
    ])
    expect(room.cursor).toBe(5)
  })

  it('applies events once, in order', () => {
    const room = state()
    const first = message(1, 'One', 't')
    const second = message(2, 'Two', 't')
    room.apply(parsed([second, first]))
    room.apply(parsed([first, second]))
    expect(contents(room)).toEqual([
      { kind: 'user', text: 'One' },
      { kind: 'user', text: 'Two' }
    ])
  })

  it('turns failures and room changes into notices', () => {
    const room = state([
      event(1, 'turn.failed', gateway, { member_id: 'm-writer', error: 'provider timeout' }),
      event(2, 'member.unavailable', gateway, { member_id: 'm-scout' }),
      event(3, 'room.renamed', { kind: 'system', id: 'x' }, { name: 'Release room' }),
      event(4, 'room.activity', gateway, { status: 'settled' })
    ])
    expect(notices(room)).toEqual(['Writer couldn’t answer: provider timeout', 'Scout is unavailable', 'Room renamed to “Release room”'])
  })

  it('explains deferrals and limits, but not passes', () => {
    const room = state([
      message(1, 'yoo everyone', 't'),
      event(2, 'turn.settled', gateway, { member_id: 'm-writer', passed: true }),
      event(3, 'turn.settled', gateway, { member_id: 'm-scout', passed: true }),
      event(4, 'turn.settled', gateway, { member_id: 'm-scout', passed: false }),
      event(5, 'turn.deferred', gateway, { member_id: 'm-writer', reason: 'busy elsewhere', execution_generation: 1 }),
      event(6, 'room.activity', gateway, { status: 'bounded', reason_code: 'max_rounds' }),
      event(7, 'turn.settled', gateway, { member_id: 'm-scout', passed: true })
    ])
    expect(contents(room)).toEqual([
      { kind: 'user', text: 'yoo everyone' },
      { kind: 'notice', text: 'Writer’s turn was put off: busy elsewhere' },
      { kind: 'notice', text: 'The discussion reached its round limit' }
    ])
  })

  it('finds mentions as the gateway does', () => {
    const room = state()
    expect(mentionsIn('Hi @writer, cc @Scout and @nobody.')).toEqual(['writer', 'Scout', 'nobody.'])
    expect(room.mentionedMembers('@all please', 'm-writer')).toEqual(['m-scout'])
    expect(room.mentionedMembers('@writer thoughts?', 'm-writer')).toEqual([])
  })
})

describe('who answers in a room', () => {
  it('says the lead’s pick with who leads', () => {
    const assigned = { discussion_event_id: 'u1', thread_id: 't1', task_id: 'k1', lead_member_id: 'm-writer', member_ids: ['m-scout'], fallback: false }
    const room = state([
      message(1, 'Who has the numbers?'),
      event(2, 'room.assignment', gateway, assigned),
      message(3, 'And the copy?'),
      event(4, 'room.assignment', gateway, { ...assigned, member_ids: ['m-writer'], fallback: true }),
      message(5, 'And the plan?'),
      event(6, 'room.assignment', gateway, { ...assigned, member_ids: ['m-writer', 'm-scout'] })
    ])
    expect(notices(room)).toEqual(['Writer, the lead, gave this to Scout', 'Writer, the lead, is taking this', 'Writer, the lead, is taking this with Scout'])
  })

  it('says the room’s pick, leaving out a Bot that left', () => {
    const routed = (members: string[], everyone = false, fallback = false) => ({ discussion_event_id: 'u1', thread_id: 't1', member_ids: members, everyone, fallback })
    const room = state([
      event(1, 'room.routed', gateway, routed(['m-scout', 'm-gone'])),
      event(2, 'room.routed', gateway, routed([], true)),
      event(3, 'room.routed', gateway, routed([], true, true)),
      event(4, 'room.routed', gateway, routed(['m-gone']))
    ])
    expect(notices(room)).toEqual(['The room picked Scout to answer', 'The room picked everyone to answer', 'The room couldn’t pick who answers, so everyone will'])
  })

  it('says what a change of settings changed', () => {
    const room = state([
      event(1, 'room.context_set', gateway, context('lead', { lead: 'm-scout' })),
      event(2, 'room.context_set', gateway, context('lead', { lead: 'm-scout', purpose: 'Ship it' })),
      event(3, 'room.context_set', gateway, context('lead', { lead: 'm-scout', purpose: 'Ship it', notes: 'n' })),
      // Saved again unchanged: nothing to say.
      event(4, 'room.context_set', gateway, context('lead', { lead: 'm-scout', purpose: 'Ship it', notes: 'n' })),
      event(5, 'room.context_set', gateway, context('auto', { purpose: 'Ship it', notes: 'n' })),
      // A gateway from before routing saves only these two.
      event(6, 'room.context_set', gateway, { purpose: '', notes: 'n' })
    ])
    expect(notices(room)).toEqual([
      'Scout now leads, and picks who answers a message without an @mention',
      'The room’s purpose is now “Ship it”',
      'The room’s notes changed',
      'The room now picks who answers a message without an @mention',
      'Everyone now answers a message without an @mention'
    ])
  })

  // The lead's status says only that it runs a turn, so the log says when that turn is the pick.
  it('shows the lead choosing until its pick lands', () => {
    const room = state([event(1, 'room.context_set', gateway, context('lead', { lead: 'm-writer' })), message(2, 'What’s left?')])
    expect(room.choosingLead).toBe('m-writer')
    room.apply(parsed([event(3, 'room.assignment', gateway, { discussion_event_id: 'u2', thread_id: 't2', task_id: 'k', lead_member_id: 'm-writer', member_ids: ['m-scout'], fallback: false })]))
    expect(room.choosingLead).toBeNull()
  })

  // Hermes's `routes_through_lead`: an @mention, a routine's post and a message in a thread already
  // going skip the lead.
  it('skips the lead for a message that names someone', () => {
    const lead = event(1, 'room.context_set', gateway, context('lead', { lead: 'm-writer' }))
    expect(state([lead, message(2, '@scout go')]).choosingLead).toBeNull()
    expect(state([lead, message(2, '@everyone go')]).choosingLead).toBeNull()
    expect(state([lead, message(2, 'hello@example.com wrote in')]).choosingLead).toBe('m-writer')
    expect(state([lead, message(2, 'Report', undefined, { kind: 'user', id: 'cron:daily' })]).choosingLead).toBeNull()
    expect(state([lead, message(2, 'One'), message(3, 'Two', 't2')]).choosingLead).toBeNull()
    expect(state([message(2, 'What’s left?')]).choosingLead).toBeNull()
    // A stop ends the lead's turn with everyone else's.
    expect(state([lead, message(2, 'Go'), event(3, 'room.stop_requested', gateway, { cancel_id: 'c' })]).choosingLead).toBeNull()
  })

  it('keeps a lead only while the lead picks', () => {
    expect(roomSettings({ routing: 'everyone', leadId: 'm-scout' }).leadId).toBeNull()
    expect(settingsParams(roomSettings({ routing: 'auto', leadId: 'm-scout' }), 'r1', true).lead_member_id).toBe('')
    expect(settingsProblem(roomSettings({ routing: 'lead' }))).not.toBeNull()
    expect(settingsProblem(roomSettings({ purpose: 'a'.repeat(501) }))).not.toBeNull()
    expect(settingsProblem(roomSettings({ notes: 'é'.repeat(2049) }))).not.toBeNull()
    expect(settingsProblem(roomSettings({ notes: 'é'.repeat(2048) }))).toBeNull()
  })
})

describe('a discussion paused at its cap', () => {
  const activity = (seq: number, discussion: string, status = 'bounded', reason = 'max_rounds') =>
    event(seq, 'room.activity', gateway, { status, reason_code: reason, thread_id: 't', discussion_event_id: discussion })
  const continued = (seq: number, discussion: string, grant: number) => event(seq, 'room.continued', gateway, { discussion_event_id: discussion, thread_id: 't', grant })

  it('lets the newest message’s discussion carry on each time it pauses', () => {
    const room = state([message(1, 'Plan the launch'), activity(2, 'u1')])
    expect(room.pause).toEqual(pausedDiscussion('u1', 1, 'rounds'))

    room.apply(parsed([continued(3, 'u1', 1)]))
    expect(room.pause).toBeNull()
    expect(notices(room).at(-1)).toBe('The discussion carried on')

    room.apply(parsed([activity(4, 'u1', 'bounded', 'max_messages')]))
    expect(room.pause).toEqual(pausedDiscussion('u1', 2, 'messages'))
  })

  it('ends the offer on a new message or a stop', () => {
    expect(state([message(1, 'Plan'), activity(2, 'u1'), message(3, 'Never mind')]).pause).toBeNull()
    expect(state([message(1, 'Plan'), activity(2, 'u1'), event(3, 'room.stop_requested', gateway, { cancel_id: 'c' })]).pause).toBeNull()
    // A stop that landed before the cap was written still ends it, as the gateway refuses it.
    expect(state([message(1, 'Plan'), event(2, 'room.stop_requested', gateway, { cancel_id: 'c' }), activity(3, 'u1')]).pause).toBeNull()
    // An earlier message's cap, written late.
    expect(state([message(1, 'Plan'), message(2, 'Other'), activity(3, 'u1')]).pause).toBeNull()
    // A discussion that ended on its own has nothing to carry on.
    expect(state([message(1, 'Plan'), activity(2, 'u1', 'settled', 'silent_round')]).pause).toBeNull()
  })
})
