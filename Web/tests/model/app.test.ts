// @vitest-environment jsdom
/** Port of HermesKitTests/GatewaySwitchingTests.swift: two gateways, one in use. */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo, GatewaySummary } from '@shared/api'
import { AppModel, type AppApi } from '@/model/AppModel'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from './fakes'

let databases = 0
const work: GatewaySummary = { id: 'work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }
const home: GatewaySummary = { id: 'home', name: 'Home', address: 'https://home.example.com', signedIn: true }

function info(gateways: GatewaySummary[]): AppInfo {
  return { build: { version: '1.0', build: 0, commit: 'test' }, demo: false, gateways, allowedGateways: [] }
}

function setUp(gateways: GatewaySummary[] = [work, home]) {
  const server = { gateways: gateways.map((gateway) => ({ ...gateway })), signedOut: [] as string[], removed: [] as string[] }
  const api: AppApi = {
    app: async () => info(server.gateways.map((gateway) => ({ ...gateway }))),
    renameGateway: async (id, name) => {
      const gateway = server.gateways.find((item) => item.id === id)!
      gateway.name = name || new URL(gateway.address).host
      return { ...gateway }
    },
    signOut: async (id) => {
      server.signedOut.push(id)
    },
    removeGateway: async (id) => {
      server.removed.push(id)
      server.gateways = server.gateways.filter((gateway) => gateway.id !== id)
    }
  }
  const links = new Map<string, FakeLink>()
  const cache = new OfflineCache(`app-test-${databases++}`)
  const shared = fakeSharedStore()
  const app = new AppModel(info(server.gateways.map((gateway) => ({ ...gateway }))), {
    api,
    cache,
    makeGateway: (summary) => {
      const link = new FakeLink(summary.id)
      link.answers['profiles.list'] = () => ({ profiles: [profile(summary.id === 'home' ? 'pantry' : 'forge')] })
      link.answers['groups.list'] = () => ({ rooms: [] })
      links.set(summary.id, link)
      return new GatewayModel({
        summary,
        makeLink: () => link,
        http: fakeHTTP({}),
        cache,
        sharedStore: shared,
        makeThread: (context, id, cached) => new TestThread(context, id, cached)
      })
    }
  })
  apps.push(app)
  return { app, server, links, cache }
}

const apps: AppModel[] = []
beforeEach(() => window.localStorage.clear())
afterEach(() => {
  for (const app of apps.splice(0)) app.stop()
})

describe('gateways', () => {
  it('opens the first signed-in gateway, or the one in use last time', async () => {
    const first = setUp()
    first.app.start()
    expect(first.app.active?.id).toBe('work')
    first.app.switchTo('home')
    first.app.stop()
    const second = setUp()
    second.app.start()
    expect(second.app.active?.id).toBe('home')
  })

  it('shows the other gateway on switching, and disconnects the one you leave', async () => {
    const { app, links } = setUp()
    app.start()
    const workModel = app.active!
    await vi.waitFor(() => expect(links.get('work')?.started).toBe(true))
    links.get('work')!.set('online', null)
    await vi.waitFor(() => expect(workModel.rosterReads).toBe(1))
    workModel.setVisibleContact('forge')

    app.switchTo('home')
    expect(app.active?.id).toBe('home')
    expect(links.get('work')!.started).toBe(false)
    expect(workModel.isStarted).toBe(false)

    // Coming back shows where you were, from the offline copy, before the link is up.
    app.switchTo('work')
    await vi.waitFor(() => expect(app.active?.contacts.map((contact) => contact.id)).toEqual(['forge']))
    expect(app.active?.lastChat).toBe('forge')
    expect(app.active).not.toBe(workModel)
  })

  it('signs out for every browser and goes on to the other gateway', async () => {
    const { app, server, cache } = setUp()
    app.start()
    await app.active!.store.restore()
    await app.signOut()
    expect(server.signedOut).toEqual(['work'])
    expect(server.removed).toEqual(['work'])
    expect(app.gateways.map((gateway) => gateway.id)).toEqual(['home'])
    expect(app.active?.id).toBe('home')
    expect(await cache.load('work')).toBeNull()
  })

  it('shows the connect screen for Add Gateway, and Cancel goes back', () => {
    const { app } = setUp([work])
    app.start()
    expect(app.canAddGateway).toBe(true)
    app.addGateway()
    expect(app.showsConnect).toBe(true)
    expect(app.active).toBeNull()
    expect(app.returnGatewayId).toBe('work')
    app.cancelAddingGateway()
    expect(app.showsConnect).toBe(false)
    expect(app.active?.id).toBe('work')
  })

  it('takes two gateways at most', () => {
    const { app } = setUp()
    app.start()
    expect(app.canAddGateway).toBe(false)
  })

  it('puts a gateway signed in on the connect screen in use', async () => {
    const { app, server } = setUp([work])
    app.start()
    app.addGateway()
    server.gateways.push({ ...home })
    await app.reload()
    expect(app.active?.id).toBe('home')
    expect(app.showsConnect).toBe(false)
  })

  it('asks to sign in again when the sign-in ended, with Cancel to the other gateway', async () => {
    const { app, links } = setUp()
    app.start()
    await vi.waitFor(() => expect(links.get('work')?.started).toBe(true))
    links.get('work')!.set('signedOut', 'Your sign-in expired. Sign in again.')
    await vi.waitFor(() => expect(app.connect).toEqual({ gatewayId: 'work', problem: 'Your sign-in expired. Sign in again.' }))
    expect(app.showsConnect).toBe(true)
    expect(app.returnGatewayId).toBe('home')
    expect(app.gateways.find((gateway) => gateway.id === 'work')?.signedIn).toBe(false)
    app.cancelAddingGateway()
    expect(app.active?.id).toBe('home')
  })

  it('goes by the name you give a gateway, and its address without one', async () => {
    const { app } = setUp()
    app.start()
    await app.rename('work', '  Office ')
    expect(app.activeGateway?.name).toBe('Office')
    await app.rename('work', '')
    expect(app.activeGateway?.name).toBe('hermes.example.com')
  })

  it('has news only for the gateway you’re not using', () => {
    const { app } = setUp()
    app.start()
    app.showNews(['work', 'home'])
    expect([...app.gatewaysWithNews]).toEqual(['home'])
    app.switchTo('home')
    expect([...app.gatewaysWithNews]).toEqual([])
  })

  it('forgets what it kept for a gateway signed out in another browser', async () => {
    const { app, server, cache } = setUp()
    app.start()
    await cache.save('home', { version: 1, contacts: [], hiddenBots: [], threads: {}, rooms: {}, pictures: {} })
    window.localStorage.setItem('usualbot.drafts.home', JSON.stringify({ texts: { pantry: 'eggs' }, quotes: {} }))
    server.gateways = server.gateways.map((gateway) => (gateway.id === 'home' ? { ...gateway, signedIn: false } : gateway))
    await app.reload()
    await vi.waitFor(async () => expect(await cache.load('home')).toBeNull())
    expect(window.localStorage.getItem('usualbot.drafts.home')).toBeNull()
    expect(app.active?.id).toBe('work')
  })
})
