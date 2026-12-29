/**
 * Settings' models: installing the plugin in every Bot, and a gateway's things going on sign-out.
 */
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { GatewayStore } from '@/model/gateway/store'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { installLinked } from '@/model/checkup/usualPluginInstall'
import { type ProfileInstall, UsualPlugin } from '@/model/plugin'
import { FakeLink } from '../model/fakes'

/** `plugins.manage` installs everywhere but `failing`; `restart` profiles say the gateway must restart. */
function manage(link: FakeLink, { failing = [] as string[], restart = [] as string[] } = {}) {
  link.answers['plugins.manage'] = (params) => {
    if (params.action === 'install' && failing.includes(String(params.profile))) throw new Error('The install scan found a problem.')
    return { ok: true, restart_required: params.action === 'install' && restart.includes(String(params.profile)) }
  }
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
    await GatewayStore.wipe('gw', new OfflineCache('settings-wipe'))
    expect(seen).toEqual(['gw'])
  })
})
