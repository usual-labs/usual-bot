/** One phone is one in a day's total for its version (`src/versionCount.ts`). */
import '../src/phone/globals'
import { counting, noteDidNotStart, versionNow } from '../src/versionCount'

const mockNow = { updateId: 'old' as string | null, isEmbeddedLaunch: false, manifest: undefined as object | undefined }
const mockSaid: Record<string, string> = {}
const mockSet = async (name: string, value: string | null) => {
  if (value === null) delete mockSaid[name]
  else mockSaid[name] = value
}
jest.mock('expo-updates', () => new Proxy({}, { get: (_, key) => (key === '__esModule' ? true : key === 'setExtraParamAsync' ? mockSet : mockNow[key as keyof typeof mockNow]) }))

/** What our server is told by a check for updates. */
const check = () => counting(async () => ({ ...mockSaid }))

beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 11, 28, 10), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] })
  Object.assign(mockNow, { updateId: 'old', isEmbeddedLaunch: false, manifest: undefined })
  localStorage.removeItem('usual-bot.version-counted')
  localStorage.removeItem('usual-bot.version-failed')
})
afterEach(() => jest.useRealTimers())

it('counts with the first check of a day, and not with the others', async () => {
  expect(await check()).toEqual({ count: 'old' })
  expect(await check()).toEqual({})
  jest.setSystemTime(Date.UTC(2026, 11, 29, 0, 1))
  expect(await check()).toEqual({ count: 'old' })
  expect(mockSaid).toEqual({})
})

it('moves over when the version changes during the day', async () => {
  await check()
  mockNow.updateId = 'new'
  expect(await check()).toEqual({ count: 'new', was: 'old' })
  expect(await check()).toEqual({})
})

it('says once that a new version didn’t start', async () => {
  await check()
  noteDidNotStart('new')
  expect(await check()).toEqual({ failed: 'new' })
  expect(await check()).toEqual({})
})

it('counts with the next check when one didn’t get through', async () => {
  noteDidNotStart('new')
  await expect(counting(async () => Promise.reject(new Error('no network')))).rejects.toThrow('no network')
  expect(mockSaid).toEqual({})
  expect(await check()).toEqual({ count: 'old', failed: 'new' })
})

it('counts a way back as the version it brings back', () => {
  expect(versionNow()).toBe('old')
  Object.assign(mockNow, { updateId: 'back', manifest: { extra: { returnsTo: { ids: ['old', 'back before'] } } } })
  expect(versionNow()).toBe('old')
  mockNow.isEmbeddedLaunch = true
  expect(versionNow()).toBe('installed')
})
