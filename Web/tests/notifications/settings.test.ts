/**
 * Settings' models: installing the plugin in every Bot (HermesKitTests/PluginInstallTests.swift),
 * a gateway's things going on sign-out, and starting with the server out of reach.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { ApiFailure } from '@/api'
import { loadAppInfo, rememberAppInfo, rememberedAppInfo } from '@/features/notifications/pwa'
import { pluginInstaller } from '@/features/settings/pluginInstall'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { installLinked } from '@/model/checkup/usualPluginInstall'
import { type ProfileInstall, UsualPlugin } from '@/model/plugin'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from '../model/fakes'

const made: GatewayModel[] = []
let databases = 0

afterEach(() => {
  for (const model of made.splice(0)) model.stop()
  vi.unstubAllGlobals()
})

/** `plugins.manage` installs everywhere but `failing`; `restart` profiles say the gateway must restart. */
function manage(link: FakeLink, { failing = [] as string[], restart = [] as string[] } = {}) {
  link.answers['plugins.manage'] = (params) => {
    if (params.action === 'install' && failing.includes(String(params.profile))) throw new Error('The install scan found a problem.')
    return { ok: true, restart_required: params.action === 'install' && restart.includes(String(params.profile)) }
  }
}

async function onlineModel(profiles = ['default', 'scout']) {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: profiles.map((name) => profile(name)) })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  let version = '0.16.0'
  const http = fakeHTTP({ [`GET ${UsualPlugin.path}/settings`]: () => ({ devices: [], version }) })
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`settings-test-${databases++}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new TestThread(context, id, cached)
  })
  made.push(model)
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  return { model, link, http, update: (next: string) => (version = next) }
}

describe('installLinked', () => {
  it('installs in each profile, says how each went, and takes out the plugins it replaces', async () => {
    const link = new FakeLink()
    manage(link, { restart: ['scout'] })
    const results: ProfileInstall[] = []
    const outcome = await installLinked(link, ['default', 'scout'], async () => null, (result) => results.push(result))
    expect(outcome).toEqual({ restart: true, copies: true })
    expect(results).toEqual([
      { profile: 'default', ok: true, restart: false },
      { profile: 'scout', ok: true, restart: true }
    ])
    const install = link.sent.find((call) => call.params.action === 'install')
    expect(install?.params).toEqual({ action: 'install', identifier: UsualPlugin.source, force: true, enable: true, profile: 'default' })
    expect(link.sent.filter((call) => call.params.action === 'remove').map((call) => `${call.params.profile}/${call.params.name}`)).toEqual([
      'default/usual-push',
      'default/usual-browser',
      'scout/usual-push',
      'scout/usual-browser'
    ])
  })

  it('stops at the first profile that fails, and says so for it', async () => {
    const link = new FakeLink()
    manage(link, { failing: ['scout'] })
    const results: ProfileInstall[] = []
    await expect(installLinked(link, ['default', 'scout', 'writer'], async () => null, (result) => results.push(result))).rejects.toThrow()
    expect(results.map((result) => `${result.profile}:${result.ok}`)).toEqual(['default:true', 'scout:false'])
    expect(link.sent.some((call) => call.params.profile === 'writer')).toBe(false)
  })
})

describe('PluginInstaller', () => {
  it('installs in every Bot, hidden ones too, then reads the plugin again', async () => {
    const { model, link, update } = await onlineModel(['default', 'scout'])
    manage(link, { restart: ['default'] })
    await model.plugin.refresh(model.http!)
    expect(model.plugin.needsUpdate).toBe(true)
    update(UsualPlugin.version)
    const installer = pluginInstaller(model)
    expect(pluginInstaller(model)).toBe(installer)
    await installer.install()
    expect(installer.phase).toBe('finished')
    expect(installer.profiles).toEqual(['default', 'scout'])
    expect(installer.resultFor('default')).toEqual({ profile: 'default', ok: true, restart: true })
    // Whatever Hermes said, the row then asks for a restart.
    expect(model.plugin.restartOwed).toBe(true)
    expect(model.plugin.needsUpdate).toBe(false)
    expect(link.sent.find((call) => call.method === 'profiles.list' && call.params.include_sessions === false)).toBeTruthy()
  })

  it('says what went wrong, and which Bots weren’t tried', async () => {
    const { model, link } = await onlineModel(['default', 'scout', 'writer'])
    manage(link, { failing: ['scout'] })
    const installer = pluginInstaller(model)
    await installer.install()
    expect(installer.phase).toBe('failed')
    expect(installer.problem).toBeTruthy()
    expect(installer.resultFor('scout')?.ok).toBe(false)
    expect(installer.resultFor('writer')).toBeNull()
  })
})

describe('GatewayStore.wipe', () => {
  it('runs every feature’s cleanup for the gateway, even when one fails', async () => {
    const seen: string[] = []
    const failing = () => {
      throw new Error('gone')
    }
    const hook = async (id: string) => void seen.push(id)
    GatewayStore.onWipe(failing)
    GatewayStore.onWipe(hook)
    GatewayStore.onWipe(hook)
    await GatewayStore.wipe('gw', new OfflineCache(`settings-wipe-${databases++}`))
    expect(seen).toEqual(['gw'])
  })
})

describe('starting without the server', () => {
  const info: AppInfo = {
    build: { version: '1.0', build: 3, commit: 'abc' },
    demo: false,
    gateways: [{ id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true }],
    allowedGateways: []
  }

  function stubStorage() {
    const values = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
        removeItem: (key: string) => void values.delete(key)
      }
    })
    return values
  }

  it('uses the gateways the server last gave when it can’t be reached', async () => {
    stubStorage()
    await loadAppInfo(async () => info)
    expect(rememberedAppInfo()?.gateways.map((gateway) => gateway.id)).toEqual(['gw'])
    const offline = await loadAppInfo(async () => {
      throw new ApiFailure(0, 'unreachable', 'The server can’t be reached.')
    })
    expect(offline.gateways).toEqual(info.gateways)
  })

  it('doesn’t hide a refusal from the server', async () => {
    stubStorage()
    rememberAppInfo(info)
    await expect(
      loadAppInfo(async () => {
        throw new ApiFailure(500, 'broken', 'Broken')
      })
    ).rejects.toBeInstanceOf(ApiFailure)
  })

  it('forgets a gateway signed out of', async () => {
    stubStorage()
    rememberAppInfo(info)
    await GatewayStore.wipe('gw', new OfflineCache(`settings-wipe-${databases++}`))
    expect(rememberedAppInfo()?.gateways).toEqual([])
  })
})
