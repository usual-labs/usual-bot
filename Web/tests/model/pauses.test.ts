/**
 * Port of BotPauseTests.swift, on a fake link: pausing a Bot turns off the routines that were on
 * and keeps a copy on the gateway; resuming turns back on those and no others; another device's
 * pause shows here, and one it resumed goes.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { pauseFromCopy } from '@/model/bots/pauseCopy'
import { BotPauses, keepUncopiedPauses, type PauseStore, pausesOf } from '@/model/bots/pauses'
import { adoptGatewayPauses, pauseBot, resumeBot } from '@/model/bots/pausing'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from './fakes'

const made: GatewayModel[] = []
let databases = 0

function job(id: string, enabled: boolean) {
  return { id, name: id, prompt: 'x', schedule: { kind: 'cron', expr: '0 8 * * *' }, schedule_display: 'daily', enabled, state: enabled ? 'scheduled' : 'paused' }
}

function setUp() {
  const link = new FakeLink()
  // `ui_meta['usual-bot']` as the gateway keeps it, with its revision.
  let copy: Record<string, unknown> | null = null
  let revision = 0
  link.answers['profiles.list'] = () => ({
    profiles: [profile('forge', { ui_meta: copy ? { 'usual-bot': copy } : {}, ui_meta_revisions: { 'usual-bot': revision } }), profile('scribe')]
  })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  link.answers['profiles.configure'] = (params) => {
    const meta = (params.ui_meta as Record<string, unknown>)['usual-bot']
    copy = (meta as Record<string, unknown> | null) ?? null
    revision++
    return { applied: { ui_meta: true } }
  }
  link.answers['session.interrupt'] = () => ({})
  const jobs = [job('brief', true), job('cleanup', false)]
  const http = fakeHTTP({
    'GET /api/cron/jobs?profile=forge': () => jobs,
    'POST /api/cron/jobs/brief/pause?profile=forge': () => {
      jobs[0] = job('brief', false)
      return jobs[0]
    },
    'POST /api/cron/jobs/brief/resume?profile=forge': () => {
      jobs[0] = job('brief', true)
      return jobs[0]
    }
  })
  const model = new GatewayModel({
    summary: { id: `gw-pause-${databases}`, name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`pause-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  return { model, link, http, jobs, copy: () => copy }
}

async function online(model: GatewayModel, link: FakeLink) {
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
}

afterEach(() => {
  for (const model of made.splice(0)) model.stop()

})

describe('pausing a Bot', () => {
  it('turns off the routines that were on, keeps a copy on the gateway, and resume turns back on those only', async () => {
    const { model, link, http, jobs, copy } = setUp()
    await online(model, link)
    const forge = model.contact('forge')!
    await pauseBot(model, forge)
    const pause = pausesOf(model).pause('forge')
    expect(pause?.heldRoutines).toEqual(['brief'])
    expect(pause?.isSettled).toBe(true)
    expect(pause?.isOnGateway).toBe(true)
    expect(jobs.map((item) => item.enabled)).toEqual([false, false])
    expect(copy()).toEqual({ pause: { since: pause!.since / 1000, routines: ['brief'] } })
    expect(model.sidebarContacts.find((contact) => contact.id === 'forge')?.pausedSince).toBe(pause!.since)
    // What it was doing on a chat not open here stops by its ID.
    expect(link.sent.some((call) => call.method === 'session.interrupt' && call.params.session_id === 'chat-forge')).toBe(true)

    await resumeBot(model, forge)
    expect(pausesOf(model).isPaused('forge')).toBe(false)
    expect(copy()).toBeNull()
    // The routine you'd turned off yourself stays off.
    expect(jobs.map((item) => item.enabled)).toEqual([true, false])
    expect(http.calls.filter((call) => call.startsWith('POST'))).toEqual(['POST /api/cron/jobs/brief/pause?profile=forge', 'POST /api/cron/jobs/brief/resume?profile=forge'])
  })

  it('says why it can’t while the gateway is away', async () => {
    const { model } = setUp()
    await pauseBot(model, model.contact('forge') ?? { id: 'forge', name: 'Forge', kind: 'agent', memberIds: [], unreadCount: 0, activity: 'idle', isPinned: false })
    expect(pausesOf(model).problem('forge')).toBe('Connect to your gateway to pause or resume.')
  })
})

describe('pauses on other devices', () => {
  it('shows another device’s pause, and lets one go once it resumed', () => {
    const pauses = new BotPauses({ load: () => null, save: () => undefined })
    adoptGatewayPauses(pauses, [{ name: 'forge', pause: { since: 100, routines: ['brief'] } }])
    expect(pauses.pause('forge')).toEqual(pauseFromCopy({ since: 100, routines: ['brief'] }))
    adoptGatewayPauses(pauses, [{ name: 'forge' }])
    expect(pauses.isPaused('forge')).toBe(false)
  })

  it('keeps a pause the gateway never took, and a change made after the read was sent', () => {
    const pauses = new BotPauses({ load: () => null, save: () => undefined })
    pauses.set('forge', { since: 1, heldRoutines: [] }, 50)
    adoptGatewayPauses(pauses, [{ name: 'forge' }])
    expect(pauses.isPaused('forge')).toBe(true)
    pauses.set('scribe', { since: 1, heldRoutines: [], isOnGateway: true }, 50)
    adoptGatewayPauses(pauses, [{ name: 'scribe' }], 40)
    expect(pauses.isPaused('scribe')).toBe(true)
  })

  it('signing out keeps only the pauses the gateway has no copy of', () => {
    const kept = new Map<string, unknown>()
    const store: PauseStore = { load: (id) => (kept.get(id) as ReturnType<PauseStore['load']>) ?? null, save: (id, stored) => (stored ? kept.set(id, stored) : kept.delete(id)) }
    store.save('gw', { paused: { forge: { since: 1, heldRoutines: ['a'], isOnGateway: true }, scribe: { since: 2, heldRoutines: ['b'] } } })
    keepUncopiedPauses(store, 'gw')
    expect(Object.keys(store.load('gw')?.paused ?? {})).toEqual(['scribe'])
  })
})
