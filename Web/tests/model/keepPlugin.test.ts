// @vitest-environment jsdom
/**
 * Keeping the gateway's plugin at the one the app was made with (`keepPlugin.ts`): only once
 * someone said yes, only when nothing is running, never backwards, and never in a loop.
 */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { worthDoing } from '@/model/checkup/worthDoing'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { PluginKeeper } from '@/model/checkup/keepPlugin'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { UsualPlugin } from '@/model/plugin'
import { readAloudModel } from '@/model/voice/readAloud'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from './fakes'

const mine = 'c'.repeat(40)
const [ours, ourRef] = [UsualPlugin.version, UsualPlugin.ref]
let databases = 0
const stops: Array<() => void> = []

beforeEach(() => {
  window.localStorage.clear()
  Object.assign(UsualPlugin, { version: '1.2.0', ref: mine })
})
afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  Object.assign(UsualPlugin, { version: ours, ref: ourRef })
})

/** A Hermes with the plugin at `version`, which an app that keeps it up to date put there unless `pinned` is null. */
class FakeHermes {
  version: string
  /** What's on disk, which runs from the next restart. */
  installed: string
  pinned: string | null
  running: number | null = 0
  process = 1
  isDown = false
  installs: Array<Record<string, unknown>> = []
  restarts = 0
  refuses: string | null = null
  link = new FakeLink()
  onInstall = () => {}

  constructor({ version = '1.1.0', pinned = 'a'.repeat(40) }: { version?: string; pinned?: string | null } = {}) {
    this.version = this.installed = version
    this.pinned = pinned
    this.link.answers = {
      'profiles.list': () => ({ profiles: [profile('default')] }),
      'plugins.manage': (params) => {
        if (params.action === 'list') return { plugins: [{ name: 'usual-bot', status: 'enabled', version: this.installed, ...(this.pinned && { pinned_sha: this.pinned }) }] }
        if (params.action !== 'install') return { ok: true }
        if (this.refuses) throw new Error(this.refuses)
        this.installs.push(params)
        this.installed = '1.2.0'
        this.pinned = String(params.ref)
        this.onInstall()
        return { ok: true, restart_required: false }
      }
    }
  }

  http = fakeHTTP({
    'GET /api/plugins/usual-bot/settings': () => ({ version: this.version, devices: [], process: `p${this.process}` }),
    'GET /api/hermes/update/active-work': () => {
      if (this.running === null) throw new Error('No such route')
      return { count: this.running }
    },
    'POST /api/gateway/restart': () => {
      this.restarts++
      this.isDown = true
      return { ok: true }
    },
    'GET /api/status': () => {
      if (!this.isDown) return { gateway_running: true }
      this.isDown = false
      this.process++
      this.version = this.installed
      return { gateway_running: false }
    }
  })
}

async function keep(hermes: FakeHermes, times = {}) {
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => hermes.link,
    http: hermes.http,
    cache: new OfflineCache(`keep-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  gatewayCheckup(model).pollMs = 1
  await model.start()
  hermes.link.set('online', null)
  await vi.waitFor(() => expect(gatewayCheckup(model).pluginHealth).not.toBeNull())
  const keeper = new PluginKeeper(model, UsualPlugin.ref, { lookMs: 2, looks: 3, doneMs: 300, ...times })
  stops.push(() => keeper.stop(), () => model.stop())
  return { model, keeper, checkup: gatewayCheckup(model) }
}
const looksOnce = (hermes: FakeHermes, more = 6) => {
  const before = hermes.http.calls.filter((call) => call.includes('active-work')).length
  return vi.waitFor(() => expect(hermes.http.calls.filter((call) => call.includes('active-work')).length).toBeGreaterThan(before + more))
}
const aWhile = () => new Promise((resolve) => setTimeout(resolve, 60))

describe('keeping the plugin up to date', () => {
  it('installs this app’s exact plugin once nothing runs, restarts Hermes and says so', async () => {
    const hermes = new FakeHermes()
    hermes.running = 1
    const { model, checkup } = await keep(hermes)
    await vi.waitFor(() => expect(model.plugin.keeping).toEqual({ kind: 'waiting' }))
    await looksOnce(hermes)
    expect(hermes.installs).toEqual([])
    // Nothing for you to do, so no row asks.
    expect(worthDoing(checkup).map((row) => row.kind)).not.toContain('usualPluginUpdate')

    hermes.running = 0
    await vi.waitFor(() => expect(model.plugin.keeping).toEqual({ kind: 'done' }))
    expect(hermes.installs).toEqual([{ action: 'install', identifier: UsualPlugin.source, ref: mine, force: true, enable: true, profile: 'default' }])
    expect([hermes.restarts, model.plugin.pluginVersion, model.plugin.restartOwed]).toEqual([1, '1.2.0', false])
    await vi.waitFor(() => expect(model.plugin.keeping).toBeNull())
    await aWhile()
    expect([hermes.installs.length, hermes.restarts]).toEqual([1, 1])
  })

  it('starts over when something runs between two looks', async () => {
    const hermes = new FakeHermes()
    const { model } = await keep(hermes, { looks: 1000 })
    await looksOnce(hermes)
    hermes.running = 2
    await looksOnce(hermes, 1)
    hermes.running = 0
    await looksOnce(hermes)
    expect(model.plugin.keeping).toEqual({ kind: 'waiting' })
    expect(hermes.installs).toEqual([])
  })

  it('leaves a plugin nobody said yes to with its Update button', async () => {
    const hermes = new FakeHermes({ pinned: null })
    const { model, checkup } = await keep(hermes)
    await aWhile()
    expect([hermes.installs, hermes.restarts, model.plugin.keeping]).toEqual([[], 0, null])
    expect(worthDoing(checkup)).toContainEqual({ kind: 'usualPluginUpdate', version: '1.2.0' })
  })

  it('never puts an older plugin over a newer one, or the same one again', async () => {
    for (const version of ['1.2.0', '1.3.0', '2.0.0']) {
      const hermes = new FakeHermes({ version })
      const { model } = await keep(hermes)
      await aWhile()
      expect([hermes.installs, hermes.restarts, model.plugin.isNewer]).toEqual([[], 0, version !== '1.2.0'])
    }
  })

  it('does nothing in a build that isn’t a release', async () => {
    UsualPlugin.ref = null
    const hermes = new FakeHermes()
    await keep(hermes)
    await aWhile()
    expect([hermes.installs, hermes.restarts]).toEqual([[], 0])
  })

  it('stops asking a Hermes that can’t say what it runs, and keeps the Update button', async () => {
    const hermes = new FakeHermes()
    hermes.running = null
    const { checkup } = await keep(hermes)
    const asked = () => hermes.http.calls.filter((call) => call.includes('active-work'))
    // On a busy computer the three take longer than a while.
    await vi.waitFor(() => expect(asked()).toHaveLength(3))
    await aWhile()
    expect(asked()).toHaveLength(3)
    expect(hermes.installs).toEqual([])
    expect(worthDoing(checkup).map((row) => row.kind)).toContain('usualPluginUpdate')
  })

  it('waits for a call to end', async () => {
    const hermes = new FakeHermes()
    readAloudModel.callStarted()
    await keep(hermes)
    await looksOnce(hermes)
    expect(hermes.installs).toEqual([])
    readAloudModel.callEnded()
    await vi.waitFor(() => expect(hermes.restarts).toBe(1))
  })

  it('doesn’t restart over a reply that began while it installed', async () => {
    const hermes = new FakeHermes()
    hermes.onInstall = () => (hermes.running = 1)
    const { model } = await keep(hermes)
    await vi.waitFor(() => expect(hermes.installs).toHaveLength(1))
    await looksOnce(hermes)
    expect(hermes.restarts).toBe(0)
    hermes.running = 0
    await vi.waitFor(() => expect(model.plugin.keeping).toEqual({ kind: 'done' }))
    expect([hermes.installs.length, hermes.restarts]).toEqual([1, 1])
  })

  it('leaves it to the device that was first', async () => {
    const hermes = new FakeHermes()
    hermes.running = 1
    const { model } = await keep(hermes)
    await looksOnce(hermes)
    // The other one is done; this one hasn't heard.
    hermes.version = hermes.installed = '1.2.0'
    hermes.running = 0
    await vi.waitFor(() => expect(model.plugin.pluginVersion).toBe('1.2.0'))
    await aWhile()
    expect([hermes.installs, hermes.restarts, model.plugin.keeping]).toEqual([[], 0, null])
  })

  it('tries a refused update once, says why, and not again at the next start', async () => {
    const hermes = new FakeHermes()
    hermes.refuses = 'Git commit could not be fetched'
    const { model, keeper, checkup } = await keep(hermes)
    await vi.waitFor(() => expect(model.plugin.keeping).toEqual({ kind: 'failed', message: 'Git commit could not be fetched' }))
    expect(worthDoing(checkup).map((row) => row.kind)).toContain('usualPluginUpdate')
    hermes.refuses = null
    keeper.stop()
    await keep(hermes)
    await aWhile()
    expect([hermes.installs, hermes.restarts]).toEqual([[], 0])
    // A later release is another plugin.
    UsualPlugin.ref = 'd'.repeat(40)
    await keep(hermes)
    await vi.waitFor(() => expect(hermes.installs).toHaveLength(1))
  })
})
