/**
 * Port of HelloTests.swift's `SessionsChangeTests`: what a `sessions.changed` makes the page read
 * again, from Hermes 0.23.6's `{}` and from 1.0's named chats; and where the open chats left off for
 * the next link's `client.hello`.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Link } from '@/gateway/link'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { replayCursors, sessionsReads } from '@/model/gateway/sessionsChanged'
import { OfflineCache } from '@/model/offline/OfflineCache'
import '@/model/routines/inbox'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from './fakes'

const bots = [makeContact({ id: 'scout', name: 'Scout', chatId: 'stored-1' }), makeContact({ id: 'ops', name: 'Ops', chatId: 'stored-2' })]
const change = (changes: unknown[]) => sessionsReads({ profiles: [], changes }, bots)
const reads = (chats: string[], roster: boolean, inbox: string[]) => ({ chats: new Set(chats), roster, inboxProfiles: new Set(inbox) })

describe('what a sessions.changed names', () => {
  it('reads everything on an empty change (Hermes 0.23.6) or a full refresh', () => {
    expect(sessionsReads({}, bots)).toBeNull()
    expect(sessionsReads(undefined, bots)).toBeNull()
    expect(sessionsReads({ full_refresh: true, changes: [] }, bots)).toBeNull()
    expect(sessionsReads({ full_refresh: true, changes: [{ profile: 'scout', seq: 1, full_refresh: true }] }, bots)).toBeNull()
  })

  it('reads a changed Bot Chat and the roster', () => {
    expect(change([{ profile: 'scout', seq: 4, session_ids: ['stored-1'] }])).toEqual(reads(['scout'], true, []))
  })

  it('reads only the Inbox for another chat of a Bot', () => {
    expect(change([{ profile: 'ops', seq: 2, session_ids: ['cron-7'] }])).toEqual(reads([], false, ['ops']))
  })

  it('reads everything for a Bot whose chats were made or deleted', () => {
    expect(change([{ profile: 'ops', seq: 3, session_ids: ['cron-8'], tree_changed: true }])).toEqual(reads(['ops'], true, ['ops']))
    expect(change([{ profile: 'scout', seq: 5, deleted_ids: ['stored-1'], tree_changed: true }])).toEqual(reads(['scout'], true, ['scout']))
    // One profile in full, another named: the named one still reads only its chat.
    expect(
      change([
        { profile: 'ops', seq: 6, full_refresh: true, tree_changed: true },
        { profile: 'scout', seq: 7, session_ids: ['stored-1'] }
      ])
    ).toEqual(reads(['ops', 'scout'], true, ['ops']))
  })

  it('reads the roster for a Bot this page doesn’t know', () => {
    expect(change([{ profile: 'new-bot', seq: 1, session_ids: ['s-1'] }])).toEqual(reads([], true, ['new-bot']))
  })
})

const made: GatewayModel[] = []
let databases = 0
afterEach(() => made.splice(0).forEach((model) => model.stop()))

async function online() {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: [profile('default'), profile('scout')] })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http: fakeHTTP({}),
    cache: new OfflineCache(`sessions-changed-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  const looked = vi.spyOn(model.readSync, 'somethingChanged')
  const soon = vi.spyOn(model, 'readRosterSoon')
  return { model, link, looked, soon }
}

describe('the gateway model on a sessions.changed', () => {
  it('looks at every chat and reads the roster when Hermes doesn’t say which chat (0.23.6)', async () => {
    const { link, looked, soon } = await online()
    link.emit({ type: 'sessions.changed', payload: {} })
    expect(looked).toHaveBeenCalledWith()
    expect(soon).toHaveBeenCalled()
  })

  it('looks at only the Bot Chat Hermes 1.0 names, and reads the roster', async () => {
    const { link, looked, soon } = await online()
    link.emit({ type: 'sessions.changed', payload: { profiles: ['scout'], changes: [{ profile: 'scout', seq: 3, session_ids: ['chat-scout'] }] } })
    expect(looked).toHaveBeenCalledWith(new Set(['scout']))
    expect(soon).toHaveBeenCalled()
  })

  it('looks at no chat and leaves the roster for a routine’s run', async () => {
    const { link, looked, soon } = await online()
    link.emit({ type: 'sessions.changed', payload: { profiles: ['scout'], changes: [{ profile: 'scout', seq: 4, session_ids: ['cron-1'] }] } })
    expect(looked).not.toHaveBeenCalled()
    expect(soon).not.toHaveBeenCalled()
  })

  // InboxChangeTests.swift: a burst within the Inbox's delay costs one read for each Bot named.
  it('reads the Inbox once for each Bot named, and every Bot’s when none is', async () => {
    const { link } = await online()
    const inboxes = () => link.sent.filter((call) => call.method === 'inbox.list').map((call) => call.params.profile)
    link.answers['inbox.list'] = () => ({ items: [] })
    const run = (name: string, session: string) => link.emit({ type: 'sessions.changed', payload: { profiles: [name], changes: [{ profile: name, seq: 2, session_ids: [session] }] } })
    vi.useFakeTimers()
    try {
      // The read the roster brought on.
      await vi.advanceTimersByTimeAsync(2_000)
      let before = inboxes().length
      const added = async () => {
        await vi.advanceTimersByTimeAsync(2_000)
        const read = inboxes().slice(before)
        before += read.length
        return read.sort()
      }
      run('scout', 'cron-7')
      expect(await added()).toEqual(['scout'])
      run('scout', 'cron-8')
      run('default', 'cron-9')
      run('scout', 'cron-10')
      expect(await added()).toEqual(['default', 'scout'])
      run('ghost', 'cron-11')
      expect(await added()).toEqual([])
      for (let i = 0; i < 3; i++) link.emit({ type: 'sessions.changed', payload: {} })
      expect(await added()).toEqual(['default', 'scout'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives the link each open chat’s place, the one on screen first', async () => {
    const { model, link } = await online()
    const cursors = (link as Link).replayCursors
    expect(cursors).toBeTypeOf('function')
    const place = (id: string, session: string, sequence: number) => {
      const thread = model.thread(id)
      Object.assign(thread, { phase: 'ready', lastSessionId: session, seqEpoch: 'e1', seqKnown: true, lastSeq: sequence })
      return thread
    }
    place('default', 's-default', 7)
    place('scout', 's-scout', 3)
    model.setVisibleContact('scout')
    expect(replayCursors(model)).toEqual([
      { profile: 'scout', point: { sessionId: 's-scout', epoch: 'e1', sequence: 3 } },
      { profile: 'default', point: { sessionId: 's-default', epoch: 'e1', sequence: 7 } }
    ])
    expect(cursors!()).toHaveLength(2)
    // A chat still loading, or one that must load in full, has no place to catch up from.
    model.thread('default').phase = 'loading'
    Object.assign(model.thread('scout'), { forcesFullOpen: true })
    expect(replayCursors(model)).toEqual([])
  })
})
