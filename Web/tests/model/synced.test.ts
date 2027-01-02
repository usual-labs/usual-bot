// @vitest-environment jsdom
/** Settings that are the same on all your devices (src/model/settings/Synced.ts): two devices over one made-up gateway. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { madeUpMemory, madeUpPlace } from '@/demo/synced'
import { GatewayHTTPFailure } from '@/gateway/http'
import { local } from '@/lib/storage'
import { Synced, type SyncedPlace } from '@/model/settings/Synced'
import { scoringKeys } from '@/model/settings/scoringKeys'

const settle = () => vi.advanceTimersByTimeAsync(0)
let clock = 1_000
const now = () => ++clock
const made: Synced[] = []

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  made.splice(0).forEach((synced) => synced.stop())
  window.localStorage.clear()
  vi.useRealTimers()
})

/** This device. */
async function device(place: SyncedPlace, memory = madeUpMemory(), starts = true) {
  const synced = new Synced('gw', () => place, memory, now)
  made.push(synced)
  if (starts) synced.start()
  synced.heard(1, true)
  await settle()
  return synced
}
/** Another device sets something. */
const elsewhere = (place: SyncedPlace, id: string, value: Record<string, string | null>, at = now()) => place.change('another-device', { [id]: { value, at } }, [])
const there = async (place: SyncedPlace, id: string) => (await place.read()).settings.find((entry) => entry.id === id)?.value

describe('a setting you sync', () => {
  it('goes to the gateway only once it’s chosen, and each change after it', async () => {
    const place = madeUpPlace()
    local.set('appearance', 'dark')
    const mac = await device(place)
    expect((await place.read()).settings).toEqual([])
    mac.choose(['theme'], true)
    await settle()
    expect(await there(place, 'theme')).toEqual({ appearance: 'dark' })
    local.set('appearance', null)
    await vi.advanceTimersByTimeAsync(500)
    expect(await there(place, 'theme')).toEqual({ appearance: null })
  })

  it('is followed by a new device on its own, which takes the value there', async () => {
    const place = madeUpPlace()
    await elsewhere(place, 'theme', { appearance: 'dark' })
    local.set('appearance', 'light')
    const heard = vi.fn()
    const stop = local.onChange('appearance', heard)
    const mac = await device(place)
    expect(mac.isSynced('theme')).toBe(true)
    expect(local.get('appearance')).toBe('dark')
    expect(heard).toHaveBeenCalledTimes(1)
    expect(await there(place, 'theme')).toEqual({ appearance: 'dark' })
    stop()
  })

  it('takes a newer change from another device, and keeps a newer one made here while away', async () => {
    const place = madeUpPlace()
    const memory = madeUpMemory()
    const mac = await device(place, memory)
    mac.choose(['speed'], true)
    await settle()
    await elsewhere(place, 'speed', { callSpeed: '1.5' })
    mac.heard(50)
    await settle()
    expect(local.get('callSpeed')).toBe('1.5')
    mac.stop()
    local.set('callSpeed', '2')
    await device(place, memory)
    expect(await there(place, 'speed')).toEqual({ callSpeed: '2' })
    expect(local.get('callSpeed')).toBe('2')
  })

  it('isn’t sent back when what came has several parts', async () => {
    const place = madeUpPlace()
    const mac = await device(place)
    const change = vi.spyOn(place, 'change')
    await elsewhere(place, 'shades', { 'labs.shades': '1', 'labs.shades.service': 'openrouter', 'labs.shades.count': '2', 'labs.shades.fade': 'strong' }, 5_000_000)
    change.mockClear()
    mac.heard(60)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(local.get('labs.shades.service')).toBe('openrouter')
    expect(change.mock.calls.map(([, follow]) => follow.shades?.at)).toEqual([5_000_000])
  })

  it('clears the voice when another language comes, as a voice is for one', async () => {
    const place = madeUpPlace()
    local.set('callVoice', 'samantha')
    await elsewhere(place, 'language', { callLanguage: 'nl-NL' })
    await device(place)
    expect([local.get('callLanguage'), local.get('callVoice')]).toEqual(['nl-NL', null])
  })

  it('leaves alone what this app doesn’t have', async () => {
    const place = madeUpPlace()
    await elsewhere(place, 'fromLater', { something: '1' })
    const mac = await device(place)
    expect(mac.count).toBe(0)
  })
})

describe('a setting only this device keeps', () => {
  it('stays so after the next connection, until it’s synced anew', async () => {
    const place = madeUpPlace()
    const memory = madeUpMemory()
    await elsewhere(place, 'theme', { appearance: 'dark' })
    const mac = await device(place, memory)
    // The made-up gateway forgets a setting as soon as one device leaves; a real one waits for the last.
    const change = place.change
    place.change = (id, follow) => change(id, follow, [])
    mac.choose(['theme'], false)
    await settle()
    local.set('appearance', 'light')
    await vi.advanceTimersByTimeAsync(500)
    mac.stop()
    const again = await device(place, memory)
    expect(again.isSynced('theme')).toBe(false)
    expect(local.get('appearance')).toBe('light')
    expect(await there(place, 'theme')).toEqual({ appearance: 'dark' })
    await change('another-device', {}, ['theme'])
    await elsewhere(place, 'theme', { appearance: null })
    again.heard(99)
    await settle()
    expect(again.isSynced('theme')).toBe(true)
    expect(local.get('appearance')).toBeNull()
  })
})

describe('the keys', () => {
  it('count from the gateway as a device joins, then the newest', async () => {
    const place = madeUpPlace()
    const keys = vi.fn(async () => ({ vercel: true, openrouter: false }))
    place.keys = keys
    await elsewhere(place, 'shades', { 'labs.shades': '1' })
    await device(place)
    expect(keys.mock.calls).toEqual([[true]])
    expect(scoringKeys.saved).toEqual({ vercel: true, openrouter: false })
    scoringKeys.useDemo(true)
    await scoringKeys.remove('vercel')
    await settle()
    expect(keys.mock.calls).toEqual([[true], [false]])
    scoringKeys.useDemo(false)
  })

  it('still count from there when the first try failed', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const place = madeUpPlace()
    const keys = vi.fn(async () => ({ vercel: true, openrouter: false }))
    keys.mockRejectedValueOnce(new Error('offline'))
    place.keys = keys
    await elsewhere(place, 'shades', { 'labs.shades': '1' })
    await device(place)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(keys.mock.calls).toEqual([[true], [true]])
  })
})

it('can’t be chosen on a plugin that keeps no settings', async () => {
  const place = madeUpPlace()
  const mac = await device(place)
  expect(mac.isSupported).toBe(true)
  place.read = () => Promise.reject(new GatewayHTTPFailure(404, 'Not Found', null))
  mac.choose(['theme'], true)
  await settle()
  expect([mac.isSupported, mac.isSynced('theme')]).toEqual([false, false])
})
