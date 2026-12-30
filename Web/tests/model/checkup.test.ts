/**
 * Settings › Gateway's checkup: reading what Hermes answers, hiding what it doesn't, and installing the
 * plugin once, linked into every other Bot.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { configFixRequest, parseConfigIssues } from '@/model/checkup/configProblems'
import { isOffered, parseUpdateCheck, readProgress } from '@/model/checkup/hermesUpdate'
import { offeredUpdates, pluginChecks, pluginFixRequest, shortVersion, updateOutcome } from '@/model/checkup/pluginUpdates'
import { installLinked } from '@/model/checkup/usualPluginInstall'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, settle, TestThread } from './fakes'

describe('the Hermes update check', () => {
  it('offers an update only when Hermes can apply it and it isn’t a step back', () => {
    expect(isOffered(parseUpdateCheck({ update_available: true, can_apply: true, current_version: '0.23.6', source_version: '0.23.7' }))).toBe(true)
    expect(isOffered(parseUpdateCheck({ update_available: true, can_apply: false }))).toBe(false)
    expect(isOffered(parseUpdateCheck({ update_available: true, can_apply: true, rollback_to: '0.23.6' }))).toBe(false)
  })

  it('counts a receipt only when it names this run', () => {
    expect(readProgress({ outcome: 'success', action_id: 'old', post_version: '0.23.5' }, 'mine', 2)).toEqual({ kind: 'waiting', count: 2 })
    expect(readProgress({ outcome: 'success', action_id: 'mine', post_version: '0.23.7' }, 'mine', null)).toEqual({ kind: 'done', version: '0.23.7' })
    expect(readProgress({ outcome: 'interrupted', action_id: 'mine' }, 'mine', null).kind).toBe('failed')
    expect(readProgress(null, 'mine', 0)).toEqual({ kind: 'updating' })
  })
})

describe('plugin updates', () => {
  const checks = pluginChecks({
    check_results: [
      { name: 'usual-bot', class: 'git', update_available: true },
      { name: 'usual-push', class: 'git', update_available: true },
      { name: 'github-review', class: 'git', current: '1.4.0', latest: '1.5.2', update_available: true },
      { name: 'quiet', class: 'git', update_available: false },
      { name: 'moved', class: 'git', update_available: null, needs_fixing: 'update_url changed' }
    ]
  })

  it('lists other plugins with an update or something to fix, never the app’s own', () => {
    expect(offeredUpdates(checks, 'forge').map((row) => row.id)).toEqual(['forge/github-review', 'forge/moved'])
  })

  it('takes an answer without check results for a Hermes that has no check', () => {
    expect(() => pluginChecks({ error: 'unknown plugins action' })).toThrow()
  })

  it('says what an update did, and that one needing consent changed nothing', () => {
    expect(updateOutcome({ ok: true, restart_required: true })).toEqual({ kind: 'done', restart: true })
    expect(updateOutcome({ consent_required: true }).kind).toBe('needsReview')
    expect(updateOutcome({ scan_blocked: true }).kind).toBe('needsReview')
    expect(updateOutcome({ ok: false, error: 'nope' })).toEqual({ kind: 'failed', message: 'nope' })
  })

  it('shortens a commit and leaves a version', () => {
    expect(shortVersion('0123456789abcdef0123456789abcdef01234567')).toBe('0123456')
    expect(shortVersion('1.5.2')).toBe('1.5.2')
  })

  it('asks Hermes with Hermes’s own reason and whose plugin it is', () => {
    const [, moved] = offeredUpdates(checks, 'forge')
    const message = pluginFixRequest(moved, 'Forge')
    expect(message).toContain('the moved plugin in Forge (Hermes profile `forge`)')
    expect(message).toContain('It says: update_url changed')
  })
})

describe('config problems', () => {
  it('reads Hermes’s issues and words the request to fix one', () => {
    const [issue] = parseConfigIssues({ issues: [{ severity: 'warning', message: 'no base_url', hint: 'Add base_url.' }] })
    const message = configFixRequest(issue, 'Ops', 'ops')
    expect(message).toContain("Ops's config.yaml (Hermes profile `ops`). It says: no base_url")
    expect(message).toContain('Its hint: Add base_url.')
  })

  it('takes a page that isn’t the route’s answer as no route', () => {
    expect(() => parseConfigIssues('<html>')).toThrow()
  })
})

describe('installing the plugin once', () => {
  function rpc(refuseLinks = false) {
    const link = new FakeLink()
    link.answers['plugins.manage'] = (params) => {
      if (params.action === 'install' && refuseLinks && params.profile !== 'default') throw new Error('plugins/usual-bot is a link to ../../plugins/usual-bot')
      return { ok: true }
    }
    return link
  }
  const calls = (link: FakeLink) => link.sent.filter((call) => call.params.action !== 'remove').map((call) => `${call.params.action} ${call.params.profile}`)

  it('installs into the main Bot, links the rest, and turns it on there', async () => {
    const link = rpc()
    await installLinked(link, ['default', 'forge', 'odd'], async () => ({ forge: 'linked', odd: 'foreign' }))
    expect(calls(link)).toEqual(['install default', 'toggle forge'])
  })

  it('copies into each Bot when the link route doesn’t answer', async () => {
    const link = rpc()
    await installLinked(link, ['default', 'forge'], async () => null)
    expect(calls(link)).toEqual(['install default', 'install forge'])
  })

  it('turns it on in a Bot Hermes says is already a link', async () => {
    const link = rpc(true)
    await installLinked(link, ['default', 'forge'], async () => null)
    expect(calls(link)).toEqual(['install default', 'install forge', 'toggle forge'])
  })
})

describe('the checkup on a gateway', () => {
  const made: GatewayModel[] = []
  let databases = 0
  afterEach(() => {
    for (const model of made.splice(0)) model.stop()
  })

  async function setUp(routes: Record<string, (body: unknown) => unknown>, answers: Record<string, (params: Record<string, unknown>) => unknown> = {}) {
    const link = new FakeLink()
    link.answers['profiles.list'] = () => ({ profiles: [profile('default'), profile('forge')] })
    link.answers['groups.list'] = () => ({ rooms: [] })
    link.answers['client.activity'] = () => ({})
    Object.assign(link.answers, answers)
    const http = fakeHTTP(routes)
    const model = new GatewayModel({
      summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
      makeLink: () => link,
      http,
      cache: new OfflineCache(`checkup-test-${databases++}`),
      sharedStore: fakeSharedStore(),
      makeThread: (context, id, cached) => new TestThread(context, id, cached)
    })
    made.push(model)
    const checkup = new GatewayCheckup(model)
    checkup.pollMs = 1
    await model.start()
    link.set('online', null)
    await vi.waitFor(() => expect(checkup.hasChecked).toBe(true))
    return { model, link, http, checkup }
  }

  it('hides what an older Hermes has no route for, and asks no other Bot', async () => {
    const { checkup, http, link } = await setUp(
      { 'GET /api/hermes/update/check': () => ({ update_available: true, can_apply: true, current_version: '0.23.5', source_version: '0.23.6' }) },
      {
        'plugins.manage': () => {
          throw new Error('unknown plugins action')
        }
      }
    )
    await vi.waitFor(() => expect(http.calls).toContain('GET /api/config/issues?profile=default'))
    await settle()
    expect(checkup.config.bots).toEqual([])
    expect(checkup.plugins.rows).toEqual([])
    expect(http.calls).not.toContain('GET /api/config/issues?profile=forge')
    // Once for whether the plugin is on, once for its update.
    expect(link.sent.filter((call) => call.method === 'plugins.manage').map((call) => call.params.profile)).toEqual(['default', 'default'])
    expect(checkup.worthDoing.map((row) => row.kind)).toContain('hermesUpdate')
  })

  it('asks no more Bots once the link drops', async () => {
    let drop = () => {}
    const { link, checkup } = await setUp(
      {},
      {
        'plugins.manage': (params) => {
          if (params.profile === 'default') return { plugins: [{ name: 'usual-bot', status: 'enabled' }] }
          drop()
          throw new Error('The connection to the gateway closed.')
        },
        'profiles.list': () => ({ profiles: [profile('default'), profile('forge'), profile('ops'), profile('scout')] })
      }
    )
    await vi.waitFor(() => expect(checkup.pluginHealth?.mainEnabled).toBe(true))
    await settle()
    link.sent.length = 0
    drop = () => link.set('reconnecting', null)
    await checkup.refresh()
    expect(link.sent.filter((call) => call.method === 'plugins.manage').map((call) => call.params.profile)).toEqual(['default', 'forge'])
    // What was known before stays.
    expect(checkup.pluginHealth?.mainEnabled).toBe(true)
  })

  it('waits until you’re back when the link comes up off screen', async () => {
    const { model, link } = await setUp({}, { 'plugins.manage': () => ({ plugins: [] }) })
    await settle()
    const page = model as unknown as { pageChanged(visible: boolean, focused: boolean): void }
    const asked = () => link.sent.filter((call) => call.method === 'plugins.manage').length
    page.pageChanged(false, false)
    link.set('reconnecting', null)
    link.sent.length = 0
    link.set('online', null)
    await settle()
    expect(asked()).toBe(0)
    page.pageChanged(true, true)
    await vi.waitFor(() => expect(asked()).toBeGreaterThan(0))
  })

  it('fails an update Hermes refused to start, with its words', async () => {
    const { checkup } = await setUp({ 'POST /api/hermes/update': () => ({ ok: false, message: 'Managed elsewhere.' }) })
    checkup.startUpdate()
    await vi.waitFor(() => expect(checkup.updateProgress).toEqual({ kind: 'failed', message: 'Managed elsewhere.' }))
  })

  it('takes a restart route that isn’t there as no restart', async () => {
    const { checkup } = await setUp({})
    await expect(checkup.restartHermes()).resolves.toBe(false)
  })
})
