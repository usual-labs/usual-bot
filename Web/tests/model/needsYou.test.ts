/**
 * What the sidebar's Needs You lists and says, the plugin asked for in every Bot, and the restart it's
 * owed.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { GatewayHTTPFailure } from '@/gateway/http'
import { GatewayCheckup, gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { andList, browserIsOff, isSetUp, needsYouItems, needsYouMessage, needsYouSpeech, needsYouTitle, pluginRequest } from '@/model/checkup/needsYou'
import { restartConfirmWords, restartOwedWords } from '@/model/checkup/restartWords'
import { pluginPresence, readPluginHealth } from '@/model/checkup/usualPluginList'
import { pluginRestartOwed } from '@/model/checkup/worthDoing'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { PluginStatus, UsualPlugin } from '@/model/plugin'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from './fakes'

const restart = 'You can’t restart Hermes yourself: when you’ve finished, ask me to send /restart here.'
const folder = 'It’s the Integrations/usual-bot folder of usual-labs/usual-bot on GitHub.'
const replacing =
  'Install it without `--force` first, so Hermes’s security scan decides. If Hermes then only says the plugin already exists, the scan passed: run it again with `--force`, which replaces the old copy. If the scan stops it, don’t force it, and tell me what it found.'
const links = 'Every other Bot gets a link to the main Bot’s copy in its own plugins folder, not a copy of its own. Turn it on in each, and check that it loaded.'
const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [] }
function demo(flags = '') {
  const app = createDemoApp(info, new URLSearchParams(flags))
  app.start()
  return gatewayCheckup(app.active!)
}

describe('Needs You in the demo', () => {
  it('lists what’s worth doing in its order, and counts it', () => {
    const checkup = demo()
    expect(needsYouItems(checkup, false)).toEqual([
      { kind: 'pluginMissing', profiles: ['atlas', 'ops'] },
      { kind: 'hermesUpdate', version: '0.23.7', current: '0.23.6' },
      { kind: 'configProblems', count: 1 },
      { kind: 'pluginUpdates', count: 1 }
    ])
    expect(checkup.worthDoingCount).toBe(4)
  })

  it('puts the quiet plugin update and what to set up last, uncounted', () => {
    const checkup = demo()
    checkup.showDemoPlugin('update')
    const items = needsYouItems(checkup, true)
    expect(items.filter(isSetUp)).toEqual([{ kind: 'usualPluginUpdate', version: UsualPlugin.version }, { kind: 'browser' }])
    expect(items.findIndex(isSetUp)).toBe(items.length - 2)
    expect(checkup.worthDoingCount).toBe(3)
  })

  it('shows one plugin row at a time', () => {
    expect(demo('demo-plugin=broken').worthDoing[0]).toEqual({ kind: 'pluginBroken', profiles: ['default'] })
    const checkup = demo()
    checkup.showDemoPlugin('broken')
    expect(checkup.worthDoing[0]).toEqual({ kind: 'pluginBroken', profiles: ['default'] })
    checkup.showDemoPlugin('restart')
    expect(checkup.worthDoing[0]).toEqual({ kind: 'pluginRestart', notificationsAway: false })
  })

  it('offers the browser only when a Bot has the plugin and none browses', () => {
    expect(browserIsOff([true, null], [false, false])).toBe(true)
    expect(browserIsOff([true, true], [false, true])).toBe(false)
    expect(browserIsOff([null, null], [false, false])).toBe(false)
    expect(browserIsOff([false], [false])).toBe(false)
  })

  it('asks for a restart after the demo’s install, and its restart ends it', async () => {
    const checkup = demo()
    checkup.pollMs = 0
    await checkup.installThePlugin()
    expect(pluginRestartOwed(checkup)).toBe(true)
    expect(await checkup.restartToFinish()).toBe(true)
    expect(pluginRestartOwed(checkup)).toBe(false)
  })
})

describe('Needs You’s words', () => {
  const names: Record<string, string> = { atlas: 'Atlas', ops: 'Ops', forge: 'Forge' }
  const bot = (id: string) => names[id] ?? id

  it('titles each row, and names every Bot for a screen reader', () => {
    expect(needsYouTitle({ kind: 'pluginMissing', profiles: ['ops'] }, bot)).toBe('No plugin in Ops')
    expect(needsYouTitle({ kind: 'pluginMissing', profiles: ['atlas', 'ops'] }, bot)).toBe('No plugin in 2 Bots')
    expect(needsYouTitle({ kind: 'pluginMissing', profiles: ['default', 'ops'] }, bot)).toBe('No Usual Bot plugin')
    expect(needsYouTitle({ kind: 'pluginRestart', notificationsAway: true }, bot)).toBe('Notifications think you’re away')
    expect(needsYouTitle({ kind: 'pluginRestart', notificationsAway: false }, bot)).toBe('Restart to finish')
    expect(needsYouSpeech({ kind: 'pluginMissing', profiles: ['atlas', 'ops'] }, bot)).toBe('No plugin in 2 Bots: Atlas and Ops')
    expect(andList(['Atlas', 'Ops', 'Forge'])).toBe('Atlas, Ops and Forge')
  })

  it('writes the main Bot’s message for each, and none for a restart', () => {
    const checkup = demo()
    expect(needsYouMessage({ kind: 'hermesUpdate', version: '0.23.7', current: '0.23.6' }, checkup, true)).toBe(
      'Update Hermes to the newest version, 0.23.7. Before you restart it, tell me what will stop and for how long, and wait for my OK. After the restart, check which version is running and tell me.'
    )
    expect(needsYouMessage({ kind: 'pluginMissing', profiles: ['atlas', 'ops'] }, checkup, true)).toBe(
      `Install the Usual Bot plugin on the main Bot (Hermes profile \`default\`), which the other Bots share, and on Atlas (Hermes profile \`atlas\`) and Ops (Hermes profile \`ops\`), which don’t have it. ${links} ${folder} ${restart}`
    )
    expect(needsYouMessage({ kind: 'usualPluginUpdate', version: UsualPlugin.version }, checkup, true)).toBe(
      `Update the Usual Bot plugin on the main Bot (Hermes profile \`default\`), which the other Bots share. ${folder} ${replacing} ${restart}`
    )
    // Not there yet: nothing to replace, so nothing to force.
    expect(needsYouMessage({ kind: 'pluginMissing', profiles: ['default'] }, checkup, true)).not.toContain('--force')
    expect(needsYouMessage({ kind: 'pluginBroken', profiles: ['default'] }, checkup, true)).toContain(`${folder} ${replacing}`)
    expect(needsYouMessage({ kind: 'pluginRestart', notificationsAway: true }, checkup, true)).toBeNull()
  })

  it('asks the same from Settings › Plugins, with what stopped an update and the plugins it replaces', () => {
    const checkup = demo()
    const { plugin } = checkup.model
    expect(pluginRequest(checkup, false)).toBe(`Install the Usual Bot plugin on the main Bot (Hermes profile \`default\`), which the other Bots share. ${links} ${folder} ${restart}`)
    expect(pluginRequest(checkup, false, true)).toContain('replaces the older plugins `usual-push` and `usual-browser`')
    expect(pluginRequest(checkup, true)).toBe(needsYouMessage({ kind: 'usualPluginUpdate', version: UsualPlugin.version }, checkup, true))
    plugin.keep({ kind: 'failed', message: 'GitHub didn’t answer.' })
    expect(pluginRequest(checkup, true)).toContain('Usual Bot tried it by itself, and Hermes said: GitHub didn’t answer. It’s the')
  })

  it('says how many replies a restart stops', () => {
    expect(restartConfirmWords(2)).toContain('2')
    expect(restartConfirmWords(null)).not.toMatch(/\d/)
    const words = [true, false].map((canRestart) => restartOwedWords({ away: false, updateWaits: true, fresh: false, canRestart }))
    expect(words[0]).not.toBe(words[1])
  })
})

describe('asking every Bot for the plugin', () => {
  const list = (...plugins: object[]) => ({ plugins, user_count: 1 })
  const on = { name: 'usual-bot', status: 'enabled' }

  it('reads a row by name or key, on or off', () => {
    expect(pluginPresence(list({ name: 'other', key: 'usual-bot', status: 'enabled' }))).toBe('enabled')
    expect(pluginPresence(list({ name: 'usual-bot', status: 'disabled' }))).toBe('off')
    expect(pluginPresence(list())).toBe('missing')
  })

  it('names the Bots that lack it in order, leaving out one that fails, and only reads', async () => {
    const pinned = 'a'.repeat(40)
    const link = new FakeLink()
    link.answers['plugins.manage'] = (params) => {
      if (params.profile === 'forge') throw new Error('no')
      return params.profile === 'default' ? list({ ...on, pinned_sha: pinned }) : list()
    }
    expect(await readPluginHealth(link, ['default', 'atlas', 'forge', 'ops'])).toEqual({ missing: ['atlas', 'ops'], mainEnabled: true, pinned })
    expect(link.sent.map((call) => call.params.action)).toEqual(['list', 'list', 'list', 'list'])
  })

  it('asks no one else when the main Bot can’t say', async () => {
    const link = new FakeLink()
    link.answers['plugins.manage'] = () => {
      throw new Error('unknown plugins action: list')
    }
    expect(await readPluginHealth(link, ['default', 'atlas'])).toBeNull()
    expect(link.sent).toHaveLength(1)
  })
})

describe('the restart an install is owed', () => {
  const settings = (more: object = {}) => ({ version: '0.22.0', devices: [], ...more })
  const read = async (plugin: PluginStatus, answer: object) => plugin.refresh(fakeHTTP({ [`GET ${UsualPlugin.path}/settings`]: () => answer }))

  it('lasts until another process answers, whatever Hermes said', async () => {
    const plugin = new PluginStatus()
    await read(plugin, settings({ restart_owed: false, process: 'p1' }))
    plugin.installed(false)
    await read(plugin, settings({ restart_owed: false, process: 'p1' }))
    expect(plugin.restartOwed).toBe(true)
    await read(plugin, settings({ restart_owed: false, process: 'p2' }))
    expect(plugin.restartOwed).toBe(false)
  })

  it('is what the plugin says after an update made another way', async () => {
    const plugin = new PluginStatus()
    await read(plugin, settings({ restart_owed: true, process: 'p1' }))
    expect(plugin.restartOwed).toBe(true)
  })

  it('says notifications think you’re away while reports are refused, until one goes through', () => {
    const plugin = new PluginStatus()
    plugin.reported(409)
    expect([plugin.reportsFailing, plugin.reportsRefused]).toEqual([true, true])
    plugin.reported(null)
    expect(plugin.reportsFailing).toBe(false)
    // One bad moment isn't a run.
    plugin.reported(502)
    plugin.reported(502)
    plugin.reported(null)
    plugin.reported(502)
    plugin.reported(502)
    expect(plugin.reportsFailing).toBe(false)
    plugin.reported(502)
    expect([plugin.reportsFailing, plugin.reportsRefused]).toEqual([true, false])
  })
})

describe('Restart', () => {
  const made: GatewayModel[] = []
  let databases = 0
  afterEach(() => made.splice(0).forEach((model) => model.stop()))

  /** A gateway whose plugin answers as `before`, then as `after` once a restart was asked for. `quiet`: how many `/api/status` calls fail after it. */
  async function gateway({ before, after = before, quiet = 0, restartStatus = 200 }: { before: object; after?: object; quiet?: number; restartStatus?: number }) {
    let asked = 0
    let left = quiet
    const link = new FakeLink()
    link.answers['profiles.list'] = () => ({ profiles: [profile('default')] })
    link.answers['groups.list'] = () => ({ rooms: [] })
    link.answers['client.activity'] = () => ({})
    link.answers['plugins.manage'] = () => ({ plugins: [{ name: 'usual-bot', status: 'enabled' }] })
    const http = fakeHTTP({
      [`GET ${UsualPlugin.path}/settings`]: () => ({ version: UsualPlugin.version, devices: [], ...(asked > 0 ? after : before) }),
      'POST /api/gateway/restart': () => {
        if (restartStatus !== 200) throw new GatewayHTTPFailure(restartStatus, 'no', null)
        asked += 1
        return {}
      },
      'GET /api/status': () => {
        if (asked > 0 && left-- > 0) throw new GatewayHTTPFailure(502, 'down', null)
        return { gateway_running: true }
      },
      'GET /api/hermes/update/active-work': () => ({ count: 2 })
    })
    const model = new GatewayModel({
      summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
      makeLink: () => link,
      http,
      cache: new OfflineCache(`restart-test-${databases++}`),
      sharedStore: fakeSharedStore(),
      makeThread: (context, id, cached) => new TestThread(context, id, cached)
    })
    made.push(model)
    const checkup = new GatewayCheckup(model)
    checkup.pollMs = 1
    await model.start()
    link.set('online', null)
    await vi.waitFor(() => expect(checkup.hasChecked).toBe(true))
    await model.plugin.refresh(http)
    model.plugin.installed(false)
    return { model, checkup, asked: () => asked }
  }

  it('counts only when another process answers', async () => {
    const same = await gateway({ before: { process: 'p1' } })
    expect(await same.checkup.restartToFinish()).toBe(false)
    expect(same.checkup.restartProblem).toMatch(/^Hermes didn’t restart\./)
    expect(pluginRestartOwed(same.checkup)).toBe(true)
    const other = await gateway({ before: { process: 'p1' }, after: { process: 'p2' } })
    expect(await other.checkup.restartToFinish()).toBe(true)
    expect(other.checkup.restartProblem).toBeNull()
    expect(pluginRestartOwed(other.checkup)).toBe(false)
  })

  it('is the gateway going quiet and coming back with an older plugin', async () => {
    const { model, checkup } = await gateway({ before: {}, quiet: 2 })
    expect(await checkup.restartToFinish()).toBe(true)
    expect(model.plugin.restartOwed).toBe(false)
  })

  it('leaves the plugin’s row when a separate dashboard serves it', async () => {
    const { model, checkup } = await gateway({ before: { process: 'p1' }, quiet: 2 })
    expect(await checkup.restartToFinish()).toBe(true)
    expect(model.plugin.restartOwed).toBe(true)
  })

  it('runs once at a time, and says where a Hermes without the route restarts', async () => {
    const { checkup, asked } = await gateway({ before: { process: 'p1' }, after: { process: 'p2' }, quiet: 2 })
    expect(await checkup.restarter.runningWork()).toBe(2)
    const first = checkup.restartToFinish()
    expect(await checkup.restarter.restart()).toEqual({ kind: 'alreadyRestarting' })
    await first
    expect(asked()).toBe(1)
    const old = await gateway({ before: {}, restartStatus: 404 })
    expect(await old.checkup.restarter.restart()).toEqual({ kind: 'cantFromHere' })
    expect(old.checkup.canRestart).toBe(false)
  })
})
