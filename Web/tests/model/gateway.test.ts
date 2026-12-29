/**
 * The gateway's model on a fake link: roster reads, chats kept attached, events and requests, renames on
 * the gateway, the sidebar's previews and activity reports.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { steerPreview } from '@/model/chat/gatewayTurn'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { refreshRoster } from '@/model/gateway/roster'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { plainPreview } from '@/model/roster/profileRow'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, settle, TestThread } from './fakes'

const made: GatewayModel[] = []
let databases = 0

function setUp(profiles: unknown[] = [profile('default'), profile('scout')], rooms: unknown[] = []) {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles })
  link.answers['groups.list'] = () => ({ rooms })
  link.answers['client.activity'] = () => ({})
  const http = fakeHTTP({})
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`gateway-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  return { model, link, http }
}

async function online(model: GatewayModel, link: FakeLink) {
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
}

const thread = (model: GatewayModel, id: string) => model.existingThread(id) as TestThread

afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

describe('the gateway model', () => {
  it('reads the roster when the link comes up, hides hidden Bots and lists rooms', async () => {
    const { model, link } = setUp(
      [profile('default'), profile('scout'), profile('old', { ui_meta: { 'hermes-bots': { hidden: true } } })],
      [{ room_id: 'launch', name: 'Launch', members: [{ member_id: 'scout', profile: 'scout', handle: 'scout' }], latest_seq: 0 }]
    )
    await online(model, link)
    expect(model.contacts.map((contact) => contact.id)).toEqual(['default', 'scout', 'room:launch'])
    expect(model.hiddenBots.map((contact) => contact.id)).toEqual(['old'])
    expect(model.room('room:launch')?.name).toBe('Launch')
    expect(model.roomsIncluding(model.contact('scout')!).map((room) => room.id)).toEqual(['room:launch'])
    expect(model.takenBotNames).toEqual(new Set(['default', 'scout', 'old']))
    expect(link.sent[0]).toEqual({ method: 'profiles.list', params: { include_sessions: true } })
  })

  it('opens the chat on screen first, then the others two at a time', async () => {
    const { model, link } = setUp([profile('a'), profile('b'), profile('c'), profile('d')])
    model.setVisibleContact('c')
    await online(model, link)
    const opened = () => ['a', 'b', 'c', 'd'].map((id) => model.existingThread(id) && thread(model, id).opens)
    // The rest wait for the chat on screen, as the gateway answers in order.
    expect(opened()).toEqual([null, null, 1, null])
    thread(model, 'c').attach('sc')
    expect(opened()).toEqual([1, 1, 1, null])
    thread(model, 'a').attach('sa')
    expect(opened()).toEqual([1, 1, 1, 1])
  })

  it('sends an answer given away from the app before the roster and the other chats', async () => {
    const { model, link } = setUp([profile('a'), profile('b')])
    await online(model, link)
    const opens = () => ['a', 'b'].map((id) => thread(model, id).opens)
    expect(opens()).toEqual([1, 1])
    for (const id of ['a', 'b']) thread(model, id).attach(`s${id}`)
    link.set('reconnecting', null)
    link.sent.length = 0

    let sent = () => {}
    const answered = model.answerFirst('b', () => new Promise<void>((resolve) => (sent = resolve)))
    link.set('online', null)
    await settle()
    thread(model, 'b').attach('sb2')
    await settle()
    expect(opens()).toEqual([1, 2])
    expect(link.sent.filter((call) => call.method === 'profiles.list')).toEqual([])

    sent()
    await answered
    await vi.waitFor(() => expect(link.sent.some((call) => call.method === 'profiles.list')).toBe(true))
    expect(opens()).toEqual([2, 2])
  })

  it('asks for a chat the gateway refused again only once it has read the roster', async () => {
    const { model, link } = setUp([profile('a'), profile('b'), profile('c')])
    await online(model, link)
    const opens = () => ['a', 'b', 'c'].map((id) => model.existingThread(id) && thread(model, id).opens)
    expect(opens()).toEqual([1, 1, null])
    thread(model, 'a').refuse()
    // The one behind it gets its turn, and the refused one isn't asked for at once.
    expect(opens()).toEqual([1, 1, 1])
    thread(model, 'c').attach('sc')
    expect(opens()).toEqual([1, 1, 1])
    // What a roster read ends with.
    model.attachChats()
    expect(opens()).toEqual([2, 1, 1])
  })

  it('asks Hermes which messages to other Bots still wait, for the chat on screen', async () => {
    const { model, link } = setUp()
    let deliveries: unknown[] = [{ target: 'ledger', state: 'working', preview: 'What did the disk…' }]
    link.answers['bot_delivery.list'] = () => ({ deliveries })
    const asked = () => link.sent.filter((call) => call.method === 'bot_delivery.list').map((call) => call.params.profile)
    await online(model, link)
    const scout = thread(model, 'scout')
    const ask = (id: string, target: string, message: string): TranscriptItem => ({
      id: Number(id),
      rowId: null,
      reactions: [],
      date: Date.now(),
      content: { kind: 'botAsk', ask: { id, to: [target], message, wantsReply: true, state: 'done' } }
    })
    // One Hermes still has, and one whose answer was lost: by the clock alone both would wait.
    scout.state.items = [ask('1', 'ledger', 'What did the disk cost?'), ask('2', 'atlas', 'Where is the plan?')]
    scout.attach('s1')
    await settle()
    expect(asked()).toEqual([])

    model.setVisibleContact('scout')
    await settle()
    expect(asked()).toEqual(['scout'])
    expect([...scout.waitingAsks]).toEqual(['1'])

    // Read again with the roster, which a link that's back reads at once.
    deliveries = []
    link.set('reconnecting', null)
    link.set('online', null)
    await vi.waitFor(() => expect([...scout.waitingAsks]).toEqual([]))

    // A chat that opens on screen asks once it has its messages.
    model.setVisibleContact('default')
    const main = thread(model, 'default')
    main.state.items = [ask('3', 'ledger', 'And the backups?')]
    await settle()
    link.sent.length = 0
    main.attach('s2')
    await settle()
    expect(asked()).toEqual(['default'])
  })

  it('hands events to the chat whose session they belong to, and keeps early ones while a chat opens', async () => {
    const { model, link } = setUp()
    await online(model, link)
    thread(model, 'scout').attach('s1')
    link.emit({ type: 'message.delta', session_id: 's1', seq: 1 })
    expect(thread(model, 'scout').applied).toHaveLength(1)

    expect(thread(model, 'default').isOpening).toBe(true)
    link.emit({ type: 'message.delta', session_id: 's2', seq: 4 })
    link.emit({ type: 'message.delta', session_id: 's2' })
    expect(model.earlyEvents.take('s2').map((event) => event.seq)).toEqual([4])
    expect(model.earlyEvents.take('s2')).toEqual([])
  })

  it('tells a chat Hermes took back, which is named only inside', async () => {
    const { model, link } = setUp()
    await online(model, link)
    thread(model, 'scout').attach('s1')
    link.emit({ type: 'session.reclaimed', payload: { session_id: 's1', stored_session_id: 'chat', reason: 'idle_timeout' } })
    link.emit({ type: 'session.reclaimed', payload: { session_id: 'elsewhere', stored_session_id: 'other', reason: 'idle_timeout' } })
    expect(thread(model, 'scout').applied).toHaveLength(1)
  })

  it('looks at read times and reads the roster soon when a conversation changed', async () => {
    const { model, link } = setUp()
    await online(model, link)
    const looked = vi.spyOn(model.readSync, 'somethingChanged')
    const soon = vi.spyOn(model, 'readRosterSoon')
    link.emit({ type: 'sessions.changed' })
    expect(looked).toHaveBeenCalled()
    expect(soon).toHaveBeenCalled()
  })

  it('shows requests in their chat, leaves secrets with no chat unanswered and declines the rest', async () => {
    const { model, link } = setUp()
    await online(model, link)
    const scout = thread(model, 'scout')
    scout.attach('s1')
    scout.shows = ['approval.request']
    expect(link.ask('approval.request', { session_id: 's1' })).toMatchObject({ taken: true, declined: null })
    expect(link.ask('secret', { session_id: 'elsewhere' })).toMatchObject({ taken: true, declined: null })
    expect(link.ask('vault.code', {})).toMatchObject({ taken: true, declined: null })
    const other = link.ask('clarify.request', { session_id: 'elsewhere' })
    expect(other.taken).toBe(true)
    expect(other.declined).toMatch(/can’t answer/)
  })

  it('follows a Bot renamed on the gateway, and forgets one that’s gone', async () => {
    const { model, link } = setUp([profile('default'), profile('scout'), profile('ops')])
    await online(model, link)
    model.drafts.setText('scout', 'half a thought')
    model.setVisibleContact('scout')
    thread(model, 'scout').attach('s1')
    link.answers['profiles.list'] = () => ({ profiles: [profile('default'), profile('finder', { previous_names: ['scout'] })] })
    await refreshRoster(model, link)
    expect(model.existingThread('scout')).toBeNull()
    expect(model.existingThread('finder')).not.toBeNull()
    expect(model.existingThread('ops')).toBeNull()
    expect(model.drafts.text('finder')).toBe('half a thought')
    expect(model.currentId('scout')).toBe('finder')
    expect(model.takeRequest()).toBe('finder')
  })

  it('tells Hermes which chat you’re at, once more when it changes, and none once', async () => {
    const { model, link } = setUp()
    await online(model, link)
    model.setVisibleContact('scout')
    thread(model, 'scout').attach('s1')
    link.sent = []
    model.reportActivity()
    expect(link.sent).toEqual([{ method: 'client.activity', params: { sessions: ['s1'], idle_seconds: expect.any(Number), basis: 'page' } }])
    model.setVisibleContact(null)
    model.reportActivity()
    expect(link.sent.filter((item) => item.method === 'client.activity').map((item) => item.params.sessions)).toEqual([['s1'], []])
  })

  it('says when the sign-in ended', async () => {
    const { model, link } = setUp()
    await online(model, link)
    const ended = vi.fn()
    model.events.on('signInEnded', ended)
    link.set('signedOut', 'Your sign-in expired. Sign in again.')
    expect(ended).toHaveBeenCalledWith('Your sign-in expired. Sign in again.')
    expect(model.linkState.kind).toBe('offline')
    expect(model.botEditingUnavailable).toMatch(/^Offline/)
  })

  it('opens a new Bot’s chat when the link comes back, if you went to it while offline', async () => {
    const { model, link } = setUp([profile('default'), profile('fresh', { canonical_session: null })])
    await online(model, link)
    expect(model.contact('fresh')?.chatId).toBeUndefined()
    link.set('connecting', null)
    model.setVisibleContact('fresh')
    const reads = model.rosterReads
    link.set('online', null)
    await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(reads))
    expect(thread(model, 'fresh')?.opens).toBe(1)
  })

  it('tells the plugin a chat opened in this app', async () => {
    const { model, link, http } = setUp()
    await online(model, link)
    thread(model, 'scout').attach('s1')
    await settle()
    expect(http.calls).toContain('PUT /api/plugins/usual-bot/chats/s1')
  })
})

describe('the sidebar’s previews', () => {
  const rosterTime = 1_700_000_000_000

  function withChat() {
    const { model } = setUp()
    model.contacts = [makeContact({ id: 'atlas', name: 'Atlas', preview: 'From the roster', lastActive: rosterTime, chatId: 'c1' })]
    const atlas = model.thread('atlas') as TestThread
    return { model, atlas }
  }

  it('shows what you sent until the roster catches up', () => {
    const { model, atlas } = withChat()
    atlas.summarize({ line: { text: 'An older reply', date: rosterTime - 5 * 60_000 } })
    expect(model.sidebarContacts[0]).toMatchObject({ preview: 'From the roster', lastActive: rosterTime })
    atlas.summarize({ line: { text: 'Book the café for Friday', date: rosterTime + 60_000 } })
    expect(model.sidebarContacts[0]).toMatchObject({ preview: 'Book the café for Friday', lastActive: rosterTime + 60_000 })
  })

  it('lets the roster win when it heard of something newer', () => {
    const { model, atlas } = withChat()
    atlas.summarize({ line: { text: 'Old news', date: rosterTime - 60_000 } })
    expect(model.sidebarContacts[0].preview).toBe('From the roster')
  })

  it('shows your words, not the marker, for a message sent while it worked', () => {
    const { model, atlas } = withChat()
    model.contacts = [{ ...model.contacts[0], preview: plainPreview('[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at t...'), lastActive: Date.now() + 60_000 }]
    expect(model.contacts[0].preview).toBe(steerPreview)
    atlas.summarize({ line: { text: 'pr looks good', date: Date.now() } })
    expect(model.sidebarContacts[0].preview).toBe('pr looks good')
  })

  it('leaves a background command’s notice out in the Simple view, and keeps the row’s place', async () => {
    const { model, atlas } = withChat()
    await model.start()
    const notice = plainPreview('[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: ...')
    const listed = model.contacts[0]
    model.contacts = [{ ...listed, preview: notice, details: { description: 'Keeps the backups' } as Contact['details'] }]
    // The view, as a browser's storage holds it.
    const advanced = vi.spyOn(chatPreferences, 'advancedView', 'get').mockReturnValue(true)
    chatPreferences.set('advancedView', true)
    expect(model.sidebarContacts[0].preview).toBe('Background command finished')
    advanced.mockRestore()
    chatPreferences.set('advancedView', false)
    // No message read yet: the Bot's description, as for a silent reply.
    expect(model.sidebarContacts[0]).toMatchObject({ preview: 'Keeps the backups', lastActive: rosterTime })
    atlas.summarize({ line: { text: 'Backups verified.', date: rosterTime - 120_000 } })
    expect(model.sidebarContacts[0]).toMatchObject({ preview: 'Backups verified.', lastActive: rosterTime })
  })

  it('shows a chat’s live state and a routine running as working', () => {
    const { model, atlas } = withChat()
    atlas.showDemo({ unreadCount: 2 })
    expect(model.sidebarContacts[0]).toMatchObject({ unreadCount: 2, activity: 'idle' })
    model.setRunningRoutines(['atlas'])
    expect(model.sidebarContacts[0].activity).toBe('working')
  })
})
