// @vitest-environment jsdom
/** Tabs a Bot opens: in view, behind with a dot, or kept for later (src/model/pane/openedTabs.ts). */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { followOpenedTabs, type PaneHost } from '@/model/pane/openedTabs'
import { panesOf } from '@/model/pane/panes'
import { tabKey } from '@/model/pane/tabs'
import { FakeLink, fakeHTTP, fakeSharedStore, profile } from '../model/fakes'

const path = '/api/plugins/usual-bot/artifacts'
const stops: Array<() => void> = []
let databases = 0
beforeEach(() => window.localStorage.clear())
afterEach(() => stops.splice(0).forEach((stop) => stop()))

const listed = (id: string) => ({ id, name: 'Launch board', icon: 'board', made_at: 1000, updated_at: 1000, page_revision: 1, data_revision: 'd', sites: [], runs: [] })

/** Scout's chat on screen, with a turn you just started. */
async function chat(host: Partial<Extract<PaneHost, { kind: 'pane' }>> | { kind: 'phone' } = {}, list: { artifacts?: unknown[]; tabs?: unknown[] } = {}) {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: [profile('scout')] })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  const answered: unknown[] = []
  const http = fakeHTTP({
    [`GET ${path}?bot=scout`]: () => ({ artifacts: list.artifacts ?? [], deleted: [], tabs: list.tabs ?? [], can_wake: true }),
    [`POST ${path}/opened?bot=scout`]: (body) => {
      answered.push(body)
      return { ok: true }
    }
  })
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`opened-tabs-test-${databases++}`),
    sharedStore: fakeSharedStore()
  })
  stops.push(() => model.stop())
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  model.setVisibleContact('scout')
  const thread = model.thread('scout')
  thread.sessionId = 'live'
  thread.state.sendLocally('Make me a board')
  stops.push(followOpenedTabs(model, 'kind' in host && host.kind === 'phone' ? { kind: 'phone' } : { kind: 'pane', hasRoom: () => true, isInUse: () => false, ...host }))
  const call = (name: string, args: object, session = 'live') => link.emit({ type: 'tool.start', session_id: session, payload: { tool_id: 'c1', name, args } } as never)
  const pane = () => {
    const { isOpen, chosen, tabs, unseen } = panesOf(model).of('scout')
    return { isOpen, chosen, tabs: tabs.map(tabKey), unseen }
  }
  return { model, thread, call, pane, answered }
}

const board = 'artifact::launch-board'

describe('a tab a Bot opens', () => {
  it('comes into view when you just asked for it, and the Bot hears so', async () => {
    const { call, pane, answered } = await chat()
    call('make_artifact', { id: 'launch-board', page: '<p>', open: true })
    await vi.waitFor(() => expect(answered).toEqual([{ kind: 'artifact', target: 'launch-board', outcome: 'open' }]))
    expect(pane()).toEqual({ isOpen: true, chosen: board, tabs: [board], unseen: undefined })
  })

  it.each([
    ['you’re in another chat', (model: GatewayModel) => model.setVisibleContact(null), {}],
    ['there’s no room for it', () => {}, { hasRoom: () => false }],
    ['you’re working in the pane', () => {}, { isInUse: () => true }],
    ['you didn’t ask for this turn', (model: GatewayModel) => void model.thread('scout').state.beginTurn(), {}]
  ])('waits behind with a dot when %s', async (_, before, host) => {
    const { model, call, pane, answered } = await chat(host)
    // A turn after the Bot's own words is one a widget or a routine started.
    if (_.startsWith('you didn’t')) model.thread('scout').state.apply({ type: 'message.complete', session_id: 'live', payload: { text: 'Here.', status: 'complete' } } as never)
    before(model)
    call('open_in_side_pane', { what: 'file', target: '/work/spec.md' })
    await vi.waitFor(() => expect(answered).toEqual([{ kind: 'file', target: '/work/spec.md', outcome: 'quiet' }]))
    expect(pane()).toEqual({ isOpen: false, chosen: 'space', tabs: ['file::/work/spec.md'], unseen: ['file::/work/spec.md'] })
  })

  it('opens an artifact when the call says so, one that’s new and one that’s changed alike', async () => {
    const { call, pane } = await chat({}, { artifacts: [listed('known')] })
    for (const id of ['new-one', 'known']) {
      call('make_artifact', { id, open: false })
      call('make_artifact', { id })
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(pane().tabs).toEqual([])
    call('make_artifact', { id: 'new-one', open: true })
    // As some models write it: Hermes puts it right for its tool, after it said the tool starts.
    call('make_artifact', { id: 'known', open: 'True' })
    expect(pane().tabs.toSorted()).toEqual(['artifact::known', 'artifact::new-one'])
  })

  it('passes over other sessions, other tools and what isn’t a tab', async () => {
    const { call, pane } = await chat()
    call('make_artifact', { id: 'launch-board', open: true }, 'someone-else')
    call('terminal', { command: 'ls' })
    call('make_artifact', { id: 'Not An ID', open: true })
    call('open_in_side_pane', { what: 'poster' })
    call('open_in_side_pane', { what: 'file' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(pane().tabs).toEqual([])
  })

  it('is a card on the iPhone, which says so only with that chat on screen', async () => {
    const { model, call, pane, answered } = await chat({ kind: 'phone' })
    call('open_in_side_pane', { what: 'browser' })
    await vi.waitFor(() => expect(answered).toEqual([{ kind: 'browser', target: '', outcome: 'phone' }]))
    model.setVisibleContact(null)
    call('open_in_side_pane', { what: 'computer' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect([answered.length, pane().tabs]).toEqual([1, []])
  })

  it('that waited is there with a dot once, and stays closed when you close it', async () => {
    const { model, pane, answered } = await chat({}, { tabs: [{ kind: 'artifact', target: 'launch-board', at: 5 }] })
    const { artifactsOf } = await import('@/model/artifacts/Artifacts')
    const bot = artifactsOf(model).of('scout')
    await bot.refresh()
    expect(pane()).toEqual({ isOpen: false, chosen: 'space', tabs: [board], unseen: [board] })
    await vi.waitFor(() => expect(answered).toEqual([{ kind: 'artifact', target: 'launch-board', outcome: 'quiet' }]))
    panesOf(model).close('scout', board)
    await bot.refresh()
    expect(pane().tabs).toEqual([])
  })
})
