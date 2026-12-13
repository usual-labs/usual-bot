/** The offline copy (OfflineCache.swift's tests' ground): IndexedDB through fake-indexeddb. */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache, type OfflineSnapshot } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from './fakes'

let databases = 0
const made: GatewayModel[] = []
afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

const snapshot = (name: string): OfflineSnapshot => ({
  version: 1,
  contacts: [makeContact({ id: name, name })],
  hiddenBots: [],
  threads: {},
  rooms: {},
  pictures: {}
})

describe('the offline cache', () => {
  it('keeps one copy per gateway, and deletes them', async () => {
    const cache = new OfflineCache(`offline-test-${databases++}`)
    await cache.save('one', snapshot('a'))
    await cache.save('two', snapshot('b'))
    expect((await cache.load('one'))?.contacts.map((contact) => contact.id)).toEqual(['a'])
    await cache.delete('one')
    expect(await cache.load('one')).toBeNull()
    await cache.save('three', snapshot('c'))
    await cache.keepOnly(['three'])
    expect(await cache.load('two')).toBeNull()
    expect(await cache.load('three')).not.toBeNull()
  })

  it('writes in the order asked, so an older copy never lands last', async () => {
    const cache = new OfflineCache(`offline-test-${databases++}`)
    void cache.save('one', snapshot('old'))
    void cache.save('one', snapshot('new'))
    await cache.settled()
    expect((await cache.load('one'))?.contacts[0].id).toBe('new')
  })
})

describe('a gateway’s offline copy', () => {
  function gateway(cache: OfflineCache) {
    const link = new FakeLink()
    link.answers['profiles.list'] = () => ({ profiles: [profile('default'), profile('scout')] })
    link.answers['groups.list'] = () => ({
      rooms: [{ room_id: 'launch', name: 'Launch', members: [{ member_id: 'scout', profile: 'scout', handle: 'scout' }], latest_seq: 0 }]
    })
    const model = new GatewayModel({
      summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
      makeLink: () => link,
      http: fakeHTTP({}),
      cache,
      sharedStore: fakeSharedStore(),
      makeThread: (context, id, cached) => new TestThread(context, id, cached)
    })
    made.push(model)
    return { model, link }
  }

  it('shows the last visit’s chats before the gateway answers', async () => {
    const cache = new OfflineCache(`offline-test-${databases++}`)
    const first = gateway(cache)
    await first.model.start()
    first.link.set('online', null)
    await vi.waitFor(() => expect(first.model.rosterReads).toBe(1))
    const scout = first.model.existingThread('scout') as TestThread
    scout.attach('s1')
    scout.showDemo({ unreadCount: 3 })
    first.model.room('room:launch')?.showDemo({ preview: 'Scout: shipped', unreadCount: 1 })
    first.model.stop()
    await cache.settled()

    const second = gateway(cache)
    await second.model.start()
    expect(second.link.isOnline).toBe(false)
    expect(second.model.contacts.map((contact) => contact.id)).toEqual(['default', 'scout', 'room:launch'])
    expect(second.model.sidebarContacts.find((contact) => contact.id === 'scout')?.unreadCount).toBe(3)
    expect(second.model.sidebarContacts.find((contact) => contact.id === 'room:launch')).toMatchObject({ preview: 'Scout: shipped', unreadCount: 1 })
  })

  it('is deleted when the gateway is forgotten', async () => {
    const cache = new OfflineCache(`offline-test-${databases++}`)
    const { model, link } = gateway(cache)
    await model.start()
    link.set('online', null)
    await vi.waitFor(() => expect(model.rosterReads).toBe(1))
    model.saveNow()
    await cache.settled()
    expect(await cache.load('gw')).not.toBeNull()
    await model.forget()
    expect(await cache.load('gw')).toBeNull()
  })
})
