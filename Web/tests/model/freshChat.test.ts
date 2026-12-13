/** Ports of HermesKit's FreshChatTests: starting a Bot Chat over on a fake gateway, and reading the earlier one back. */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { freshChatWords, isRetired, newChatRequest, newChatUnavailable, readEarlierChat, startNewChat } from '@/model/chat/freshChat'
import { ThreadState } from '@/model/chat/threadState'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, settle, TestThread } from './fakes'

const made: GatewayModel[] = []
let databases = 0

async function setUp(routes: Record<string, (body: unknown) => unknown> = {}) {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: [profile('default'), profile('scout')] })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  link.answers['session.close'] = () => ({})
  const http = fakeHTTP(routes)
  const id = databases++
  const model = new GatewayModel({
    summary: { id: `gw-fresh-${id}`, name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`fresh-chat-test-${id}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  const contact = model.contact('scout')!
  contact.chatId = 'chat-1'
  const thread = model.thread(contact) as TestThread
  thread.attach('live-1')
  thread.storedSessionId = 'chat-1'
  thread.state = ThreadState.fromHistory(
    [
      { role: 'user', text: 'Plan the launch', timestamp: 1_800_000_000, reactions: [] },
      { role: 'assistant', text: 'Here is the plan.', timestamp: 1_800_000_060, reactions: [] }
    ],
    false
  )
  thread.summarize({ line: { text: 'Here is the plan.', date: 1_800_000_060_000 } })
  return { model, link, http, contact, thread }
}

const archiving = (body: (sent: unknown) => unknown = () => ({ revision: 4 })) => ({
  'GET /api/sessions/chat-1/mutation-snapshot?profile=scout': () => ({ runtime_revision: 3 }),
  'PATCH /api/sessions/chat-1': body
})

afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

describe('New Chat', () => {
  it('archives the chat, keeps it as an earlier chat, and opens the Bot’s new one', async () => {
    const sent: unknown[] = []
    const { model, link, http, contact, thread } = await setUp(archiving((body) => sent.push(body) && { revision: 4 }))
    const keeps = chatKeeps(model)
    keeps.setPins('scout', [{ rowId: 1, date: null, key: 'plan', author: 'You', excerpt: 'Plan the launch' }])
    const opensBefore = thread.opens

    await startNewChat(model, contact, thread)

    expect(http.calls.filter((call) => call.includes('chat-1'))).toEqual(['GET /api/sessions/chat-1/mutation-snapshot?profile=scout', 'PATCH /api/sessions/chat-1'])
    expect(sent[0]).toMatchObject({ archived: true, expected_revision: 3, profile: 'scout' })
    expect(keeps.earlier('scout')).toEqual([{ id: 'chat-1', endedAt: expect.any(Number), startedAt: 1_800_000_000_000, preview: 'Here is the plan.' }])
    // Pins were the earlier chat's messages.
    expect(keeps.pins('scout')).toEqual([])
    expect(thread.state.items).toEqual([])
    expect(thread.storedSessionId).toBeNull()
    await settle()
    expect(link.sent.some((call) => call.method === 'session.close' && call.params.session_id === 'live-1')).toBe(true)
    // Opened again without the old ID: the gateway finds the Bot's chat by its freed name.
    expect(contact.chatId).toBeUndefined()
    expect(thread.opens).toBe(opensBefore + 1)
  })

  it('tries once more when another write moved the revision', async () => {
    let tries = 0
    const { model, contact, thread } = await setUp(
      archiving(() => {
        tries++
        if (tries === 1) throw new GatewayHTTPFailure(409, 'Conflict', { error: { code: 'revision_conflict' } })
        return {}
      })
    )
    await startNewChat(model, contact, thread)
    expect(tries).toBe(2)
  })

  it('says to update Hermes when the gateway has no archive, and to wait when the chat is gone', async () => {
    const old = await setUp({})
    await expect(startNewChat(old.model, old.contact, old.thread)).rejects.toThrow(freshChatWords.unsupported)
    expect(chatKeeps(old.model).earlier('scout')).toEqual([])
    expect(old.thread.state.items.length).toBe(2)

    const gone = await setUp({
      'GET /api/sessions/chat-1/mutation-snapshot?profile=scout': () => {
        throw new GatewayHTTPFailure(404, 'Not found', { error: { code: 'not_found' } })
      }
    })
    await expect(startNewChat(gone.model, gone.contact, gone.thread)).rejects.toThrow(freshChatWords.chatGone)
  })

  it('asks for the chat on screen, says why it can’t start, and does nothing without a Bot Chat', async () => {
    const { model, contact, thread } = await setUp()
    expect(newChatRequest(model, 'scout')).toEqual({ contact, thread })
    // As Scout's demo chat has: messages waiting to go. File ▸ New Chat… says so instead of nothing.
    thread.queue = [{ id: 'm', text: 'Next', isHeld: false }]
    expect(newChatRequest(model, 'scout')).toEqual({ reason: 'Messages are waiting to go. Send or remove them first.' })
    expect(newChatRequest(model, null)).toBeNull()
    expect(newChatRequest(model, 'default-not-opened')).toBeNull()
  })

  it('says why it can’t start now', async () => {
    const { model, thread } = await setUp()
    expect(newChatUnavailable(model, thread, 'Scout')).toBeNull()
    thread.questions = [{ id: 'q', question: 'Which one?', choices: [] } as never]
    expect(newChatUnavailable(model, thread, 'Scout')).toBe('Scout is waiting for you. Answer it first.')
    thread.questions = []
    thread.queue = [{ id: 'm', text: 'Next', isHeld: false }]
    expect(newChatUnavailable(model, thread, 'Scout')).toBe('Messages are waiting to go. Send or remove them first.')
    thread.queue = []
    thread.state = ThreadState.fromHistory([{ role: 'user', text: 'Go', reactions: [] }], true)
    expect(newChatUnavailable(model, thread, 'Scout')).toBe('Scout is still working. Start a new chat once it’s done, or stop it.')
    thread.detach()
    expect(newChatUnavailable(model, thread, 'Scout')).toBe('Connect to your gateway to start a new chat.')
  })

  it('follows a chat started over on another device', async () => {
    const { model, link, thread, contact } = await setUp()
    // Not in the vendored client's event map: Hermes publishes a mutation's receipt under it.
    link.emit({ type: 'session.updated' as never, session_id: 'live-1', payload: { operation: 'archive', archived: true } })
    expect(chatKeeps(model).earlier('scout').map((chat) => chat.id)).toEqual(['chat-1'])
    expect(thread.state.items).toEqual([])
    expect(contact.chatId).toBeUndefined()
  })

  it('takes back the archive when the gateway kept the same chat', async () => {
    const sent: unknown[] = []
    const { model, contact, thread } = await setUp(archiving((body) => sent.push(body) && {}))
    await startNewChat(model, contact, thread)
    // This Hermes found the archived chat again by its title.
    thread.attach('live-2')
    thread.storedSessionId = 'chat-1'
    thread.update()
    await settle()
    await settle()
    expect(chatKeeps(model).earlier('scout')).toEqual([])
    expect(thread.state.items.at(-1)?.content).toEqual({ kind: 'notice', text: freshChatWords.keptSameChat })
    expect(sent.at(-1)).toMatchObject({ archived: false })
  })
})

describe('Earlier chats', () => {
  it('reads an earlier chat’s newest messages in the order they were written', async () => {
    const { model, contact } = await setUp({
      'GET /api/sessions/old-1/messages?profile=scout&order=latest&limit=500&inline_images=false': () => ({
        messages: [
          { role: 'assistant', content: 'Postgres is enough.', timestamp: 1_700_000_060 },
          { role: 'user', content: 'What should we use?', timestamp: 1_700_000_000 },
          { role: 'system', content: 'hidden', display_kind: 'hidden', timestamp: 1_700_000_001 }
        ]
      })
    })
    const transcript = await readEarlierChat(model, contact, { id: 'old-1', endedAt: 0, startedAt: null, preview: null })
    expect(transcript.isCut).toBe(false)
    expect(transcript.items.map((item) => item.content)).toEqual([
      { kind: 'user', text: 'What should we use?' },
      { kind: 'assistant', text: 'Postgres is enough.' }
    ])
  })

  it('takes a chat as retired when Hermes archived it and took its title', () => {
    expect(isRetired({ archived: true, title: '' })).toBe(true)
    expect(isRetired({ archived: 1, title: null })).toBe(true)
    expect(isRetired({ archived: true, title: 'Bot Chat' })).toBe(false)
    expect(isRetired({ archived: false, title: '' })).toBe(false)
  })
})
