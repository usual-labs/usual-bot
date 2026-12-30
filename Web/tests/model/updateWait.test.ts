// @vitest-environment jsdom
/** The update screen after the app starts again (`updateWait.ts`): when it's there, what it says, and that it always ends. */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AppModel } from '@/model/AppModel'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { PluginKeeper, whileYouWait } from '@/model/checkup/keepPlugin'
import { local } from '@/lib/storage'
import { noteUpdateUsed, type UpdateStep, updateTimes, UpdateWait } from '@/model/checkup/updateWait'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { UsualPlugin } from '@/model/plugin'
import { FakeHermes } from './fakeHermes'
import { fakeSharedStore, TestThread } from './fakes'

const [ours, ourRef, times, pace] = [UsualPlugin.version, UsualPlugin.ref, { ...updateTimes }, { ...whileYouWait }]
const stops: Array<() => void> = []
let databases = 0

beforeEach(() => {
  window.localStorage.clear()
  Object.assign(updateTimes, { doneMs: 300, patienceMs: 2_000 })
  whileYouWait.lookMs = 20
})
afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  Object.assign(UsualPlugin, { version: ours, ref: ourRef })
  Object.assign(updateTimes, times)
  Object.assign(whileYouWait, pace)
})

const isVersion = (version: string) => Object.assign(UsualPlugin, { version, ref: version.replace(/\D/g, '').padEnd(40, 'c') })

/** The app as it starts, at a pace nobody waiting would see the end of. */
async function start(hermes: FakeHermes, isReached = true) {
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => hermes.link,
    http: hermes.http,
    cache: new OfflineCache(`wait-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  gatewayCheckup(model).pollMs = 5
  await model.start()
  const keeper = new PluginKeeper(model, UsualPlugin.ref, { lookMs: 60_000, looks: 7 })
  const app = { active: model, events: { on: () => () => undefined } } as unknown as AppModel
  const wait = new UpdateWait()
  const seen: Array<UpdateStep | null> = []
  stops.push(wait.subscribe(() => seen.push(wait.step)), wait.begin(app), () => keeper.stop(), () => model.stop())
  if (isReached) {
    hermes.link.set('online', null)
    await vi.waitFor(() => expect(gatewayCheckup(model).pluginHealth).not.toBeNull())
  }
  return { app, wait, seen, model }
}

/** Taps Update in the version before, and starts the next. */
async function update(hermes: FakeHermes, to = '1.2.0', isReached = true) {
  isVersion('1.1.0')
  hermes.link.set('offline', null)
  const before = await start(hermes)
  expect(before.wait.isOpen).toBe(false)
  noteUpdateUsed(before.app)
  stops.splice(0).forEach((stop) => stop())
  hermes.link.set('offline', null)
  isVersion(to)
  return start(hermes, isReached)
}

it('knows before there’s an app whether there’s something to wait for', () => {
  const used = (plugin: string, at = Date.now()) => local.setJSON('updateUsed', { at, gatewayId: 'mini', plugin })
  isVersion('0.30.0')
  const wait = new UpdateWait()
  expect(wait.isComing).toBe(false)
  used('0.29.0')
  expect(wait.isComing).toBe(true)
  used('0.30.0')
  expect(wait.isComing).toBe(false)
  used('0.29.0', Date.now() - 60 * 60_000)
  expect(wait.isComing).toBe(false)
})

it('updates the gateway within seconds, says each part, and goes by itself', async () => {
  const hermes = new FakeHermes()
  const { wait, seen, model } = await update(hermes)
  await vi.waitFor(() => expect(wait.step).toBe('done'), 4_000)
  expect([hermes.installs.length, hermes.restarts]).toEqual([1, 1])
  await vi.waitFor(() => expect(wait.isOpen).toBe(false))
  expect(seen).toEqual(['updating', 'restarting', 'done', null])
  // Said on the screen, so not again over the chats.
  expect(model.plugin.keeping).toBeNull()
})

it('isn’t there when the new version left the plugin as it was, or nobody tapped Update', async () => {
  const same = await update(new FakeHermes(), '1.1.0')
  expect(same.seen).toEqual([])
  stops.splice(0).forEach((stop) => stop())
  isVersion('1.2.0')
  const untapped = await start(new FakeHermes())
  expect(untapped.seen).toEqual([])
})

it('isn’t there for a plugin nobody said yes to updating', async () => {
  expect((await update(new FakeHermes({ pinned: null }))).seen).toEqual([])
})

it('waits for a reply to finish, and leaves Hermes alone meanwhile', async () => {
  const hermes = new FakeHermes()
  hermes.running = 1
  const { wait } = await update(hermes)
  await vi.waitFor(() => expect(wait.step).toBe('busy'), 4_000)
  expect(hermes.installs).toEqual([])
  hermes.running = 0
  await vi.waitFor(() => expect(wait.step).toBe('done'), 4_000)
})

it('goes back to its usual pace once you go to your chats', async () => {
  const hermes = new FakeHermes()
  hermes.running = 1
  const { wait } = await update(hermes)
  await vi.waitFor(() => expect(wait.step).toBe('busy'), 4_000)
  wait.leave()
  hermes.running = 0
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect([wait.isOpen, hermes.installs.length]).toEqual([false, 0])
})

it('says why it didn’t work, and tries again when you ask', async () => {
  const hermes = new FakeHermes()
  hermes.refuses = 'Git commit could not be fetched'
  const { wait } = await update(hermes)
  await vi.waitFor(() => expect(wait.step).toBe('failed'), 4_000)
  expect(wait.problem).toBe('Git commit could not be fetched')
  hermes.refuses = null
  wait.tryAgain()
  expect([wait.step, wait.problem]).toEqual(['updating', null])
  await vi.waitFor(() => expect(wait.step).toBe('done'), 4_000)
})

it('says when Hermes doesn’t come back, and is glad when it does after all', async () => {
  const hermes = new FakeHermes()
  hermes.running = 1
  hermes.staysDown = true
  const { wait, model } = await update(hermes)
  gatewayCheckup(model).restartWaitMs = 60
  hermes.running = 0
  await vi.waitFor(() => expect(wait.step).toBe('failed'), 4_000)
  expect(wait.problem).toMatch(/^Hermes hasn’t come back yet/)
  hermes.staysDown = false
  hermes.comeBack()
  wait.tryAgain()
  await vi.waitFor(() => expect(wait.step).toBe('done'), 4_000)
})

it('gives way to your chats when the gateway can’t be reached, or can’t say what it runs', async () => {
  updateTimes.patienceMs = 80
  const away = await update(new FakeHermes(), '1.2.0', false)
  expect(away.wait.step).toBe('updating')
  await vi.waitFor(() => expect(away.wait.isOpen).toBe(false))
})
