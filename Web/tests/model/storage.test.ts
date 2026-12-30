/** Storage by Bot, as the plugin measures it (src/model/storage/GatewayStorage.ts). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import type { Contact } from '@/model/contact'
import { GatewayStorage, type StorageReading } from '@/model/storage/GatewayStorage'

const reading = (more: Partial<StorageReading> = {}): StorageReading => ({
  measuring: false,
  measured_at: 100,
  free: 50,
  hermes: 10,
  bots: [
    { bot: 'ops', bytes: 6, chats: 2, files: 0, skills: 3, temporary: 0, other: 1 },
    { bot: 'gone', bytes: 9, chats: 1, other: 8 }
  ],
  ...more
})
const ops = { id: 'ops', name: 'Ops', kind: 'agent' } as Contact

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('names the Bots, most first, and adds them up with Hermes itself', async () => {
  const storage = new GatewayStorage(() => [ops], async () => reading())
  await storage.refresh()
  expect(storage.bots.map(({ name, bytes }) => [name, bytes])).toEqual([['gone', 9], ['Ops', 6]])
  // Most first, nothing empty, and everything else last.
  expect(storage.bots[0]!.parts.map(({ kind }) => kind)).toEqual(['chats', 'other'])
  expect(storage.bots[1]!.parts.map(({ kind }) => kind)).toEqual(['skills', 'chats', 'other'])
  expect([storage.botBytes, storage.total, storage.free, storage.measuredAt]).toEqual([15, 25, 50, 100_000])
})

it('asks again while it’s measured, only while a page shows it, and has no total until it’s whole', async () => {
  const answers = [reading({ measuring: true, measured_at: null, hermes: null }), reading({ measuring: true, measured_at: null, hermes: null })]
  const fetch = vi.fn(async () => answers.shift() ?? reading())
  const storage = new GatewayStorage(() => [ops], fetch)
  const stop = storage.follow()
  await vi.advanceTimersByTimeAsync(0)
  expect([storage.phase, storage.total, storage.botBytes]).toEqual(['ready', null, 15])
  stop()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(fetch).toHaveBeenCalledTimes(1)
  storage.follow()
  await vi.advanceTimersByTimeAsync(3_000)
  expect([fetch.mock.calls.length, storage.total]).toEqual([3, 25])
  await vi.advanceTimersByTimeAsync(20_000)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('keeps asking after a miss while a measurement runs, and keeps the numbers', async () => {
  let isDown = false
  const storage = new GatewayStorage(() => [ops], async () => {
    if (isDown) throw new Error('Timed out')
    return reading({ measuring: true })
  })
  storage.follow()
  await vi.advanceTimersByTimeAsync(0)
  isDown = true
  await vi.advanceTimersByTimeAsync(3_000)
  expect([storage.phase, storage.total]).toEqual(['ready', 25])
  isDown = false
  await vi.advanceTimersByTimeAsync(3_000)
  expect(storage.isMeasuring).toBe(true)
})

it('says when the plugin can’t, or couldn’t', async () => {
  const old = new GatewayStorage(() => [], async () => {
    throw new GatewayHTTPFailure(404, 'Not Found', null)
  })
  await old.refresh()
  expect(old.phase).toBe('unsupported')
  const broken = new GatewayStorage(() => [], async () => reading({ measured_at: null, bots: [], hermes: null }))
  await broken.refresh()
  expect([broken.phase, broken.failure]).toEqual(['failed', 'Hermes’s log says why.'])
})
