// @vitest-environment jsdom
/** What makes a gateway's artifacts move: a turn, a routine, the link (src/model/artifacts/Artifacts.ts). */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { closeArtifact, panesOf } from '@/model/pane/panes'
import { artifactTab, tabKey } from '@/model/pane/tabs'
import { FakeLink, fakeHTTP, fakeSharedStore, profile } from '../model/fakes'

const path = '/api/plugins/usual-bot/artifacts'
const stops: Array<() => void> = []
let databases = 0
beforeEach(() => window.localStorage.clear())
afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  vi.useRealTimers()
})

/** Two Bots, and Scout's chat with a turn of yours running. */
async function gateway() {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: [profile('scout'), profile('forge')] })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  const reads = { scout: 0, forge: 0 }
  const list = (bot: keyof typeof reads) => () => {
    reads[bot] += 1
    return { artifacts: [{ id: 'launch-board', name: 'Launch board', icon: 'board', made_at: 1000, updated_at: 1000, page_revision: 1, data_revision: 'd', sites: [], runs: [] }], deleted: [], tabs: [], can_wake: true }
  }
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http: fakeHTTP({ [`GET ${path}?bot=scout`]: list('scout'), [`GET ${path}?bot=forge`]: list('forge') }),
    cache: new OfflineCache(`artifacts-follow-test-${databases++}`),
    sharedStore: fakeSharedStore()
  })
  stops.push(() => model.stop())
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  const thread = model.thread('scout')
  thread.sessionId = 'live'
  thread.state.sendLocally('Make me a board')
  const artifacts = artifactsOf(model)
  const [scout, forge] = [artifacts.of('scout'), artifacts.of('forge')]
  await Promise.all([scout.refresh(), forge.refresh()])
  Object.assign(reads, { scout: 0, forge: 0 })
  const emit = (type: string, payload: object = {}, session = 'live') => link.emit({ type, session_id: session, payload } as never)
  return { model, link, scout, forge, reads, emit }
}
const call = { tool_id: 'c1', name: 'make_artifact', args: { id: 'reading-list', name: 'Reading list' } }

it('knows what a Bot’s turn is making, and reads its list again once it’s made', async () => {
  const { scout, forge, reads, emit } = await gateway()
  emit('tool.start', call)
  expect([scout.isBeingMade('reading-list'), forge.isBeingMade('reading-list'), reads]).toEqual([true, false, { scout: 0, forge: 0 }])
  emit('tool.complete', { ...call, result: '{"ok": true}' })
  await vi.waitFor(() => expect(reads).toEqual({ scout: 1, forge: 0 }))
  expect(scout.isBeingMade('reading-list')).toBe(false)
  emit('message.complete', { text: 'Here it is.', status: 'complete' })
  await vi.waitFor(() => expect(reads.scout).toBe(2))
})

it('passes over other tools and chats it doesn’t have', async () => {
  const { reads, emit } = await gateway()
  emit('tool.start', { ...call, name: 'terminal' })
  emit('tool.complete', { ...call, name: 'terminal' })
  emit('tool.complete', call, 'someone-else')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(reads).toEqual({ scout: 0, forge: 0 })
})

it('reads them again once after a routine, which says so several times', async () => {
  const { reads, emit } = await gateway()
  vi.useFakeTimers()
  for (let times = 0; times < 3; times++) emit('cron.changed')
  await vi.advanceTimersByTimeAsync(1_400)
  expect(reads).toEqual({ scout: 0, forge: 0 })
  await vi.advanceTimersByTimeAsync(200)
  expect(reads).toEqual({ scout: 1, forge: 1 })
})

it('goes offline and comes back with the link', async () => {
  const { link, scout } = await gateway()
  link.set('offline', null)
  expect(scout.isOnline).toBe(false)
  link.set('online', null)
  await vi.waitFor(() => expect(scout.isOnline).toBe(true))
})

it('closes a deleted one’s tab in its Bot’s pane and in the rooms’, and not another Bot’s by the same ID', async () => {
  const { model } = await gateway()
  const panes = panesOf(model)
  panes.open('scout', artifactTab('launch-board'))
  panes.open('forge', artifactTab('launch-board'))
  panes.open('crew', artifactTab('launch-board', 'scout'))
  panes.open('crew', artifactTab('launch-board', 'forge'))
  closeArtifact(model, 'scout', 'launch-board')
  expect(['scout', 'forge', 'crew'].map((id) => panes.of(id).tabs.map(tabKey))).toEqual([[], ['artifact::launch-board'], ['artifact:forge:launch-board']])
})
