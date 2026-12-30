// @vitest-environment jsdom
/** Side chats: their titles on Hermes, what they show, starting, following and ending one, and Add to Main Chat. */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { refreshRoster } from '@/model/gateway/roster'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { panesOf } from '@/model/pane/panes'
import { parseSideTitle, saidSince, sideChatId, sideChatName, sideTitle } from '@/model/sideChats/sideChat'
import { sidebarWaitingRows } from '@/model/sidebar/waiting'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, settle, TestThread } from './fakes'

const made: GatewayModel[] = []
let databases = 0
beforeEach(() => window.localStorage.clear())
afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

type Row = Record<string, unknown>
const row = (session: string, name: string, fields: Row = {}): Row => ({ session_id: session, title: sideTitle('0123abcd', name), started_at: 1000, last_active_at: 900, running: false, last_reply: 'From the main chat', ...fields })

/** `listed` is what Hermes says it has, open and closed. */
async function online(listed: { open?: Row[]; closed?: Row[] } = {}, profiles = [profile('scout')]) {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  link.answers['session.list'] = ({ scope, profile: name }) => ({ sessions: name !== 'scout' ? [] : ((scope === 'stored' ? listed.closed : listed.open) ?? []) })
  link.answers['session.title'] = () => ({})
  link.answers['session.delete'] = () => ({})
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http: fakeHTTP({}),
    cache: new OfflineCache(`side-chats-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  ;(model.existingThread('scout') as TestThread).attach('live-main')
  await settle()
  return { model, link, listed, scout: () => model.contact('scout')! }
}

const calls = (link: FakeLink, method: string) => link.sent.filter((call) => call.method === method).map((call) => call.params)

describe('a side chat’s title', () => {
  it('goes onto Hermes and back, with or without a name', () => {
    expect(parseSideTitle(sideTitle('0123abcd', 'Pricing: ours'))).toEqual({ tag: '0123abcd', name: 'Pricing: ours' })
    expect(parseSideTitle(sideTitle('0123abcd', ''))).toEqual({ tag: '0123abcd', name: '' })
    // One a person named that way themselves.
    expect(parseSideTitle('Side chat about lunch')).toBeNull()
  })

  it('is named by your own first words', () => {
    expect(sideChatName('> Fable: The price is $60\n\nWhat about **yearly**?')).toBe('What about yearly?')
    expect(sideChatName('Could you look at how the others price this, and what they include for free?')).toBe('Could you look at how the others price…')
  })
})

describe('what a side chat shows', () => {
  it('leaves out what the main chat said before it started', () => {
    const said = (text: string, timestamp?: number) => ({ role: 'user', text, timestamp, reactions: [] })
    expect(saidSince([said('old', 10), said('older, untimed'), said('new', 20), said('newer, untimed')], 20_000).map(({ text }) => text)).toEqual(['new', 'newer, untimed'])
    expect(saidSince([said('old', 10)], 20_000)).toEqual([])
  })
})

describe('the list', () => {
  it('has the open ones and the closed ones once each, and nothing else', async () => {
    const { model } = await online({ open: [row('s1', 'Names', { started_at: 2000 }), { session_id: 'x', title: 'Bot Chat', started_at: 1 }], closed: [row('s1', 'Names', { started_at: 2000 }), row('s2', 'Pricing')] })
    await model.sideChats.refresh('scout')
    expect(model.sideChats.of('scout').map(({ name }) => name)).toEqual(['Names', 'Pricing'])
    // They're beside the Bots, not among them.
    expect(model.contacts.map(({ id }) => id)).toEqual(['scout'])
  })

  it('says nothing was said in one until something was: its last reply is the main chat’s', async () => {
    const { model, listed } = await online({ open: [row('s1', 'Names')] })
    await model.sideChats.refresh('scout')
    expect(model.sideChats.get('side:s1')).not.toHaveProperty('line')
    listed.open = [row('s1', 'Names', { last_active_at: 1100, last_reply: 'Find' })]
    await model.sideChats.refresh('scout')
    expect(model.sideChats.get('side:s1')).toMatchObject({ line: 'Find', lastActive: 1_100_000 })
  })

  it('drops one deleted elsewhere with its tab, but not when Hermes’s list is cut short', async () => {
    const { model, listed } = await online({ open: [row('s1', 'Names')] })
    await model.sideChats.refresh('scout')
    panesOf(model).open('scout', { kind: 'sideChat', id: 'side:s1' })
    listed.open = Array.from({ length: 200 }, (_, index) => ({ session_id: `x${index}`, title: `Chat ${index}`, started_at: 1 }))
    await model.sideChats.refresh('scout')
    expect(model.sideChats.of('scout')).toHaveLength(1)
    listed.open = []
    await model.sideChats.refresh('scout')
    expect(model.sideChats.of('scout')).toEqual([])
    expect(panesOf(model).of('scout').tabs).toEqual([])
  })

  it('follows one that’s at work, as it may need you', async () => {
    const { model } = await online({ open: [row('s1', 'Names', { running: true }), row('s2', 'Pricing')] })
    await vi.waitFor(() => expect(model.sideChats.threads.has('side:s1')).toBe(true))
    expect(model.sideChats.threads.has('side:s2')).toBe(false)
    expect((model.sideChats.threads.get('side:s1') as TestThread).opens).toBe(1)
  })

  it('is kept on this device, and outlives a roster read', async () => {
    const { model } = await online({ open: [row('s1', 'Names')] })
    await model.sideChats.refresh('scout')
    const thread = model.thread('side:s1')
    await refreshRoster(model, model.onlineLink!)
    expect(model.existingThread('side:s1')).toBe(thread)
    const again = new GatewayModel({ summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, makeLink: () => new FakeLink(), http: fakeHTTP({}), cache: new OfflineCache(`side-chats-test-${databases++}`), sharedStore: fakeSharedStore() })
    made.push(again)
    expect(again.sideChats.of('scout').map(({ name }) => name)).toEqual(['Names'])
  })
})

describe('one side chat', () => {
  it('starts from the main chat’s session, in the Bot’s profile, named by what it’s about', async () => {
    const { model, link, listed, scout } = await online()
    link.answers['session.branch'] = ({ title }) => {
      listed.open = [{ session_id: 'made', title, started_at: 5000, running: false }]
      return { session_id: 'made' }
    }
    const chat = await model.sideChats.start(scout(), 'Turbopuffer fits best')
    expect(calls(link, 'session.branch')).toEqual([{ profile: 'scout', session_id: 'live-main', title: sideTitle(chat.tag, 'Turbopuffer fits best') }])
    // By the gateway's clock, not this device's.
    expect(chat).toMatchObject({ id: 'side:made', bot: 'scout', name: 'Turbopuffer fits best', startedAt: 5_000_000 })
    expect(model.contact(chat.id)).toMatchObject({ id: chat.id, name: 'Scout', chatId: 'made', details: { profile: 'scout' } })
  })

  it('says why it can’t start offline', async () => {
    const { model, link, scout } = await online()
    link.set('reconnecting', null)
    await expect(model.sideChats.start(scout())).rejects.toThrow('Not connected')
  })

  it('shows under its Bot when it waits on you, and says which chat', async () => {
    const { model } = await online({ open: [row('s1', 'Names')] })
    await model.sideChats.refresh('scout')
    const thread = model.thread('side:s1') as TestThread
    thread.attach('live-side')
    thread.approvals = [{ id: 'p1', command: 'npm publish', description: 'Publishes it', choices: ['once', 'deny'] } as unknown as (typeof thread.approvals)[number]]
    thread.update()
    await vi.waitFor(() => expect(model.sidebarContacts[0].activity).toBe('needsYou'))
    expect(sidebarWaitingRows(model)).toMatchObject([{ contact: { id: 'scout' }, sideChat: 'side:s1', detail: expect.stringContaining('In the side chat “Names”') }])
  })

  it('opens beside its Bot’s chat when asked for', async () => {
    const { model } = await online({ open: [row('s1', 'Names')] })
    await model.sideChats.refresh('scout')
    model.requestChat('side:s1')
    expect(model.takeRequest()).toBe('scout')
    expect(panesOf(model).of('scout')).toMatchObject({ isOpen: true, chosen: 'side-chat:side:s1' })
  })

  it('counts as on screen while its tab shows, beside the main chat', async () => {
    const { model } = await online({ open: [row('s1', 'Names')] })
    await model.sideChats.refresh('scout')
    model.setVisibleContact('scout')
    model.sideChats.show('side:s1', true)
    expect([model.isShown('scout'), model.isShown('side:s1')]).toEqual([true, true])
    expect(model.existingThread('side:s1')?.isVisible).toBe(true)
    model.sideChats.show('side:s1', false)
    expect([model.isShown('scout'), model.isShown('side:s1')]).toEqual([true, false])
  })

  it('is deleted from Hermes, and one never used goes with its tab', async () => {
    const { model, link } = await online({ open: [row('s1', 'Names'), row('s2', '')] })
    await model.sideChats.refresh('scout')
    await model.sideChats.remove('side:s1')
    expect(calls(link, 'session.delete')).toEqual([{ profile: 'scout', session_id: 's1' }])
    ;(model.thread('side:s2') as TestThread).attach('live-side')
    panesOf(model).open('scout', { kind: 'sideChat', id: 'side:s2' })
    panesOf(model).close('scout', 'side-chat:side:s2')
    await settle()
    expect(calls(link, 'session.delete')).toHaveLength(2)
    expect(model.sideChats.of('scout')).toEqual([])
  })

  it('stays when its tab closes with words waiting in its box', async () => {
    const { model, link } = await online({ open: [row('s2', '')] })
    await model.sideChats.refresh('scout')
    ;(model.thread('side:s2') as TestThread).attach('live-side')
    model.drafts.setText('side:s2', 'Half a thought')
    model.sideChats.putAway('side:s2')
    await settle()
    expect(calls(link, 'session.delete')).toEqual([])
  })
})

describe('Add to Main Chat', () => {
  const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [] }

  it('sends the main chat one message, naming the side chat, and says it was added', async () => {
    vi.useFakeTimers()
    try {
      const app = createDemoApp(info, new URLSearchParams())
      app.start()
      const model = app.active!
      const chat = model.sideChats.of('tutor')[0]
      const main = model.thread('tutor')
      const adding = model.sideChats.addToMain(chat.id)
      expect(model.sideChats.isAdding(chat.id)).toBe(true)
      // A second press while it's on its way sends nothing more.
      expect(await model.sideChats.addToMain(chat.id)).toBe(false)
      await vi.advanceTimersByTimeAsync(1600)
      expect(await adding).toBe(true)
      // By its words: the chat's earlier messages may arrive in the meantime.
      const sent = main.state.items.filter((item) => item.content.kind === 'user' && item.content.text.includes(`side chat “${chat.name}”`))
      expect(sent).toHaveLength(1)
      expect(model.sideChats.get(chat.id)?.addedAt).toBeDefined()
    } finally {
      vi.useRealTimers()
    }
  })
})

it('has one ID for each session', () => expect(sideChatId('local-1')).toBe('side:local-1'))
