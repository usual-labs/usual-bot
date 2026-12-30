/**
 * Making a room (with who answers), saving its settings, renaming and deleting it on the gateway in use,
 * and the words New Room and the room's panel use.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { seatsNote, suggestedName } from '@/features/rooms/NewRoomDialog'
import { GatewayRPCError } from '@/gateway/channel'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { contactFromRoom, parseRoomSummary } from '@/model/rooms/room'
import { panesOf } from '@/model/pane/panes'
import { createRoom, deleteRoom, newRoomRouting, renameRoom, roomEditingUnavailable, saveRoomSettings } from '@/model/rooms/roomEditing'
import { roomSettings } from '@/model/rooms/roomSettings'
import { resolvedLead, routingExplanation, routingTitle, whoAnswers } from '@/model/rooms/whoAnswers'
import { FakeLink, fakeHTTP, fakeSharedStore, TestThread } from '../model/fakes'
import { context, launchRoom } from './fixtures'

const made: GatewayModel[] = []
let databases = 0
afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

const agents = [makeContact({ id: 'writer', name: 'Writer' }), makeContact({ id: 'scout', name: 'Scout' })]

function signedIn() {
  const link = new FakeLink()
  link.set('online', null)
  link.answers['groups.create'] = () => ({ room: launchRoom })
  link.answers['groups.log'] = () => ({ events: [], has_more: false })
  link.answers['groups.state'] = () => ({ room: launchRoom, driver_status: { running: true } })
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http: fakeHTTP({}),
    cache: new OfflineCache(`room-editing-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (threadContext, id, cached) => new TestThread(threadContext, id, cached)
  })
  made.push(model)
  model.contacts = [...agents]
  return { model, link }
}

/** A room already listed, its settings read. */
function withRoom(model: GatewayModel, routingModes = ['everyone', 'lead'] as const) {
  const summary = parseRoomSummary(launchRoom)!
  const room = model.makeRoomThread(summary)
  room.readSettings({ context: context('everyone'), driver_status: { routing_modes: [...routingModes] } })
  model.rooms.set('room:r1', room)
  const contact = contactFromRoom(summary)
  model.contacts = [...model.contacts, contact]
  return { room, contact }
}

describe('making a room', () => {
  it('seats Bots by profile, then sets a lead once the room exists', async () => {
    const { model, link } = signedIn()
    link.answers['groups.context'] = () => ({ context: context('lead', { lead: 'scout' }) })
    const id = await createRoom(model, 'Launch', agents, 'lead', agents[1])
    expect(id).toBe('room:r1')
    expect(link.sent[0].method).toBe('groups.create')
    expect(link.sent[0].params.members).toEqual([
      { member_id: 'writer', profile: 'writer', handle: 'writer', target: { kind: 'local', profile: 'writer' } },
      { member_id: 'scout', profile: 'scout', handle: 'scout', target: { kind: 'local', profile: 'scout' } }
    ])
    const set = link.sent[1]
    expect(set.method).toBe('groups.context')
    expect(set.params).toMatchObject({ room_id: 'r1', routing: 'lead', lead_member_id: 'scout', purpose: '', notes: '' })
    expect(model.contacts.map((contact) => contact.id)).toContain('room:r1')
  })

  it('needs no second call for everyone', async () => {
    const { model, link } = signedIn()
    await createRoom(model, 'Launch', agents)
    // The room's first read, not `groups.context`.
    await vi.waitFor(() => expect(link.sent.map((call) => call.method)).toEqual(['groups.create', 'groups.log', 'groups.state']))
  })

  it('keeps the room and says so when the gateway refuses who answers', async () => {
    const { model, link } = signedIn()
    link.answers['groups.context'] = () => {
      throw new GatewayRPCError(5121, "routing must be 'everyone' or 'lead'")
    }
    const id = await createRoom(model, 'Launch', agents, 'auto')
    const notices = model.room(id)!.state.items.flatMap((item) => (item.content.kind === 'notice' ? [item.content] : []))
    expect(notices[0].detail).toContain("routing must be 'everyone' or 'lead'")
    expect(notices[0].text).toContain('so everyone does')
    expect(model.contacts.map((contact) => contact.id)).toEqual(['writer', 'scout', id])
  })

  it('offers no choice on a gateway without room settings', async () => {
    const { model, link } = signedIn()
    link.answers['groups.capabilities'] = () => ({ methods: ['groups.list', 'groups.create', 'groups.state'] })
    expect(await newRoomRouting(model)).toEqual([])
  })

  it('offers what the gateway’s calls show', async () => {
    const { model, link } = signedIn()
    link.answers['groups.capabilities'] = () => ({ methods: ['groups.context', 'groups.continue'] })
    expect(await newRoomRouting(model)).toEqual(['everyone', 'lead', 'auto'])
    link.answers['groups.capabilities'] = () => ({ methods: ['groups.context'] })
    expect(await newRoomRouting(model)).toEqual(['everyone', 'lead'])
  })

  it('takes what a room already read says, exactly', async () => {
    const { model, link } = signedIn()
    withRoom(model)
    expect(await newRoomRouting(model)).toEqual(['everyone', 'lead'])
    expect(link.sent).toEqual([])
  })

  it('can’t make or change rooms offline, and says why', () => {
    const { model, link } = signedIn()
    expect(roomEditingUnavailable(model)).toBeNull()
    link.set('offline', 'Can’t reach the gateway.')
    expect(roomEditingUnavailable(model)).toBe('Offline. Change rooms when the gateway is back.')
  })
})

describe('changing a room', () => {
  it('saves its settings for everyone, and sends nothing unchanged', async () => {
    const { model, link } = signedIn()
    const { room, contact } = withRoom(model)
    await saveRoomSettings(model, contact, roomSettings())
    expect(link.sent.filter((call) => call.method === 'groups.context')).toEqual([])

    link.answers['groups.context'] = (params) => ({ context: context('lead', { lead: String(params.lead_member_id), purpose: String(params.purpose) }) })
    await saveRoomSettings(model, contact, roomSettings({ purpose: 'Ship Thursday', routing: 'lead', leadId: 'm-scout' }))
    const sent = link.sent.find((call) => call.method === 'groups.context')!
    expect(sent.params).toMatchObject({ room_id: 'r1', purpose: 'Ship Thursday', notes: '', routing: 'lead', lead_member_id: 'm-scout' })
    expect(typeof sent.params.event_id).toBe('string')
    expect(room.settings).toEqual({ purpose: 'Ship Thursday', notes: '', routing: 'lead', leadId: 'm-scout' })
    expect(room.leadId).toBe('m-scout')
  })

  it('sends no routing to a gateway whose rooms have only a purpose and notes', async () => {
    const { model, link } = signedIn()
    const { room, contact } = withRoom(model)
    room.routingModes = []
    link.answers['groups.context'] = () => ({})
    await saveRoomSettings(model, contact, roomSettings({ notes: 'Launch is Thursday' }))
    const sent = link.sent.find((call) => call.method === 'groups.context')!
    expect(sent.params).not.toHaveProperty('routing')
    expect(sent.params).not.toHaveProperty('lead_member_id')
    expect(room.settings?.notes).toBe('Launch is Thursday')
  })

  it('renames it for everyone, trimmed, and lists the new name', async () => {
    const { model, link } = signedIn()
    const { room, contact } = withRoom(model)
    link.answers['groups.rename'] = () => ({})
    await renameRoom(model, contact, '  Ship it  ')
    const sent = link.sent.find((call) => call.method === 'groups.rename')!
    expect(sent.params).toMatchObject({ room_id: 'r1', name: 'Ship it' })
    expect(room.name).toBe('Ship it')
    expect(model.contact('room:r1')?.name).toBe('Ship it')
  })

  it('sends nothing for a blank or unchanged name', async () => {
    const { model, link } = signedIn()
    const { contact } = withRoom(model)
    await renameRoom(model, contact, '   ')
    await renameRoom(model, contact, contact.name)
    expect(link.sent.filter((call) => call.method === 'groups.rename')).toEqual([])
  })

  it('keeps the old name when a rename is refused', async () => {
    const { model, link } = signedIn()
    const { contact } = withRoom(model)
    link.answers['groups.rename'] = () => {
      throw new GatewayRPCError(5120, 'room is disbanded')
    }
    await expect(renameRoom(model, contact, 'Ship it')).rejects.toThrow('room is disbanded')
    expect(model.contact('room:r1')?.name).toBe('Launch room')
  })

  it('deletes it for good, and its draft, pin and side pane go with it', async () => {
    const { model, link } = signedIn()
    const { contact } = withRoom(model)
    link.answers['groups.disband'] = () => ({})
    model.drafts.entry(contact.id).setText('half a thought')
    panesOf(model).setOpen(contact.id, true)
    await deleteRoom(model, contact)
    expect(link.sent.find((call) => call.method === 'groups.disband')?.params).toMatchObject({ room_id: 'r1' })
    expect(model.contact('room:r1')).toBeNull()
    expect(model.room('room:r1')).toBeNull()
    expect(model.drafts.entry(contact.id).text).toBe('')
    expect(panesOf(model).of(contact.id).isOpen).toBe(false)
  })

  it('keeps a room the gateway wouldn’t delete', async () => {
    const { model, link } = signedIn()
    const { contact } = withRoom(model)
    link.answers['groups.disband'] = () => {
      throw new GatewayRPCError(5120, 'not allowed')
    }
    await expect(deleteRoom(model, contact)).rejects.toThrow('not allowed')
    expect(model.contact('room:r1')).not.toBeNull()
  })

  it('changes the demo room’s lead without a gateway', async () => {
    const model = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
    made.push(model)
    const contact = model.contact('room:launch')!
    const room = model.room(contact.id)!
    expect(room.leadId).toBe('forge')
    await saveRoomSettings(model, contact, roomSettings({ routing: 'auto' }))
    expect(room.settings?.routing).toBe('auto')
    expect(room.leadId).toBeNull()
  })
})

describe('who answers, in words', () => {
  it('names each choice and what it does', () => {
    expect(['everyone', 'lead', 'auto'].map((routing) => routingTitle(routing as 'everyone'))).toEqual(['Everyone answers', 'A lead picks', 'The room picks'])
    expect(routingExplanation('everyone')).not.toContain('@mention still')
    expect(routingExplanation('lead')).toContain('An @mention still goes straight to that Bot.')
  })

  it('says who leads', () => {
    expect(whoAnswers(roomSettings({ routing: 'lead', leadId: 'm1' }), 'Forge')).toBe('Forge picks who answers')
    expect(whoAnswers(roomSettings({ routing: 'lead', leadId: 'm1' }), null)).toBe('A lead picks who answers')
    expect(whoAnswers(roomSettings({ routing: 'auto' }), null)).toBe('The room picks who answers')
  })

  it('keeps the chosen lead while it’s a member, else the first', () => {
    const members = [
      { id: 'forge', name: 'Forge' },
      { id: 'atlas', name: 'Atlas' }
    ]
    expect(resolvedLead('atlas', members)).toBe('atlas')
    expect(resolvedLead('scribe', members)).toBe('forge')
    expect(resolvedLead(null, [])).toBeNull()
  })

  it('names a new room after its Bots and says how many to pick', () => {
    expect(suggestedName(['Forge', 'Atlas', 'Scribe'])).toBe('Forge, Atlas & Scribe')
    expect(suggestedName(['Forge'])).toBe('Forge')
    expect(seatsNote(0, 0)).toBe('A room needs two or more Bots. There are none yet.')
    expect(seatsNote(0, 1)).toContain('Make one with New Bot.')
    expect(seatsNote(1, 4)).toBe('Pick one more Bot.')
    expect(seatsNote(2, 4)).toBeNull()
  })
})
