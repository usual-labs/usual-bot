/** Which version the Mac app gets, when it says so, and going back from one that was stopped (src/updates.ts). */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { DesktopUpdate } from '../../Web/shared/desktopMac.js'
import type { DesktopSettings } from '../src/settings.js'
import { type Installer, Updates } from '../src/updates.js'

const feed = 'https://hermes.example.com/mac'
type Found = { name: string; notes: string } | null | Error

/** The app on `version`, with a service that answers `found` and an updater that gets whatever it's asked for. */
function mac(version: string, found: Found = null) {
  const heard: Record<string, (error?: Error) => void> = {}
  const got: string[] = []
  const asked: string[] = []
  const told: DesktopUpdate[] = []
  let settings: DesktopSettings = {}
  const service = { found, downloads: true as boolean | Error }
  let address = ''
  const installer: Installer = {
    setFeedURL: ({ url }) => (address = url),
    checkForUpdates() {
      got.push(address)
      const result = service.downloads
      if (result === true) heard['update-downloaded']()
      else if (result === false) heard['update-not-available']()
      else heard.error(result)
    },
    quitAndInstall: () => void got.push('restarted'),
    on: (event: string, listener: (error: Error) => void) => (heard[event] = listener as (error?: Error) => void)
  }
  const ask = (async (url: URL) => {
    asked.push(url.search)
    if (service.found instanceof Error) throw service.found
    return service.found ? Response.json({ url: 'https://hermes.example.com/app.zip', ...service.found }) : new Response(null, { status: 204 })
  }) as typeof fetch
  const updates = new Updates({ version, feed, installer, settings: { get: () => settings, set: (change) => (settings = { ...settings, ...change }) }, tell: (update) => told.push(update), quitting: () => got.push('quitting'), ask })
  return { updates, service, got, asked, told: () => told.splice(0).map(({ state }) => state), settings: () => settings, change: (change: DesktopSettings) => (settings = { ...settings, ...change }) }
}

describe('looking for an update', () => {
  it('gets the version the service names, and has it ready', async () => {
    const { updates, got, told } = mac('0.24.0', { name: '0.24.1', notes: 'Faster chat list' })
    assert.deepEqual(await updates.look(), { state: 'ready', version: '0.24.1', words: 'Faster chat list', isBack: false })
    assert.deepEqual(told(), ['checking', 'downloading', 'ready'])
    assert.deepEqual(got, [`${feed}/0.24.1`])
    // The next hour, it's ready already.
    await updates.look()
    assert.deepEqual([told(), got.length], [[], 1])
    updates.install()
    assert.deepEqual(got.slice(1), ['quitting', 'restarted'])
  })

  it('goes back when this version was stopped', async () => {
    const { updates } = mac('0.10.0', { name: '0.9.2', notes: 'Rooms' })
    assert.deepEqual(await updates.look(), { state: 'ready', version: '0.9.2', words: 'Rooms', isBack: true })
  })

  it('replaces one that’s waiting when another comes, or when it’s stopped', async () => {
    const { updates, service, got, told } = mac('0.24.0', { name: '0.24.1', notes: '' })
    await updates.look()
    service.found = { name: '0.24.2', notes: '' }
    assert.equal((await updates.look()).state, 'ready')
    service.found = null
    told()
    assert.deepEqual(await updates.look(), { state: 'none' })
    // Squirrel can't be told to forget it, so this version goes in over itself.
    assert.deepEqual(got, [`${feed}/0.24.1`, `${feed}/0.24.2`, `${feed}/0.24.0`])
    assert.deepEqual(told(), ['none'])
  })

  it('keeps what’s ready when the service doesn’t answer', async () => {
    const { updates, service, told } = mac('0.24.0', { name: '0.24.1', notes: '' })
    await updates.look()
    told()
    service.found = new Error('offline')
    assert.equal((await updates.look()).state, 'ready')
    assert.deepEqual(told(), [])
  })

  it('fails in words, and tries again', async () => {
    const { updates, service } = mac('0.24.0', { name: '0.24.1', notes: '' })
    for (const wrong of [new Error('not signed by the same team'), false]) {
      service.downloads = wrong
      assert.equal((await updates.look()).state, 'failed')
    }
    service.downloads = true
    assert.equal((await updates.look()).state, 'ready')
    service.found = { name: '../0.24.3', notes: '' }
    assert.equal((await mac('0.24.0', service.found).updates.look()).state, 'failed')
  })

  it('counts this Mac once a day, and moves it over after an update', async () => {
    const first = mac('0.24.0')
    await first.updates.look()
    await first.updates.look()
    assert.deepEqual(first.asked, ['?version=0.24.0&count=1', '?version=0.24.0'])
    const next = mac('0.24.1')
    Object.assign(next.settings(), first.settings())
    await next.updates.look()
    assert.deepEqual(next.asked, ['?version=0.24.1&count=1&was=0.24.0'])
  })

  it('asks for betas once that’s turned on, and takes one back that’s waiting when it’s turned off', async () => {
    const { updates, service, asked, got, change } = mac('0.24.0', { name: '0.24.1', notes: '' })
    change({ betas: true })
    const [, second] = await Promise.all([updates.look(), updates.lookAgain()])
    assert.equal(second.state, 'ready')
    assert.deepEqual(asked, ['?version=0.24.0&channel=beta&count=1', '?version=0.24.0&channel=beta'])
    change({ betas: false })
    service.found = null
    assert.deepEqual(await updates.lookAgain(), { state: 'none' })
    assert.deepEqual([asked.at(-1), got.at(-1)], ['?version=0.24.0', `${feed}/0.24.0`])
  })

  it('is off in a build that has nowhere to look', async () => {
    const off = new Updates({ version: '0.0.0', feed: { off: 'noFeed' }, installer: { on: () => assert.fail() } as unknown as Installer, settings: { get: () => ({}), set() {} }, tell: () => assert.fail(), quitting() {} })
    assert.deepEqual(await off.look(), { state: 'off', why: 'noFeed' })
  })
})

describe('putting an update in while you’re away', () => {
  const away = { idleMs: 20 * 60_000, inFront: false, busy: false }

  it('waits for 15 minutes away, no window in front and no call on', async () => {
    const { updates, got } = mac('0.24.0', { name: '0.24.1', notes: '' })
    assert.equal(updates.installWhileAway(away), false)
    await updates.look()
    for (const not of [{ idleMs: 60_000 }, { inFront: true }, { busy: true }]) assert.equal(updates.installWhileAway({ ...away, ...not }), false)
    assert.equal(got.includes('restarted'), false)
    assert.equal(updates.installWhileAway(away), true)
    assert.deepEqual(got.slice(-2), ['quitting', 'restarted'])
  })

  it('waits for you to quit when Update automatically is off', async () => {
    const { updates, got, change } = mac('0.24.0', { name: '0.24.1', notes: '' })
    await updates.look()
    change({ autoUpdate: false })
    assert.equal(updates.installWhileAway(away), false)
    assert.equal(got.includes('restarted'), false)
  })
})
