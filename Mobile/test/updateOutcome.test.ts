/** Noticing that the new version which came isn't the one that started (`src/updateOutcome.ts`). */
import '../src/phone/globals'
import { onWatch } from '@/model/watch/watch'
import { hasFailedUpdate, noteStarted, noteWaiting, returnedTo } from '../src/updateOutcome'
import { usage, versionNow } from '../src/usage'

const mockNow = { updateId: 'aaaaaaaa-old', createdAt: new Date('2026-12-27T09:00:00Z'), runtimeVersion: 'build-1', isEmbeddedLaunch: false, isEmergencyLaunch: false, emergencyLaunchReason: null as string | null, launchDuration: 210, manifest: undefined as object | undefined }
const mockLog = async () => [{ level: 'error', code: 'UpdateFailedToLoad', message: 'Unhandled JS exception at https://updates.example.com/x', timestamp: 0 }]
// Read as each start would: they differ from one to the next. Nothing yet while the imports load.
jest.mock('expo-updates', () => new Proxy({}, { get: (_, key) => (key === '__esModule' ? true : key === 'readLogEntriesAsync' ? mockLog : mockNow?.[key as keyof typeof mockNow]) }))

const newer = ['bbbbbbbb-new', '2026-12-28T12:45:00.000Z'] as const
let said: string[] = []
let stop: () => void
beforeEach(() => {
  said = []
  stop = onWatch(({ event, fields }) => said.push(`${event} ${Object.values(fields).filter((value) => value !== null).join(' ')}`))
  Object.assign(mockNow, { updateId: 'aaaaaaaa-old', createdAt: new Date('2026-12-27T09:00:00Z'), runtimeVersion: 'build-1', manifest: undefined })
  localStorage.removeItem('usual-bot.update-waiting')
  localStorage.removeItem('usual-bot.update-failed')
})
afterEach(() => stop())
const start = async () => {
  noteStarted()
  await new Promise<void>((resolve) => setTimeout(resolve, 5))
}

it('says a version that came and didn’t start, once, and why', async () => {
  noteWaiting(...newer)
  await start()
  expect(said).toContain('problem.update_failed bbbbbbbb aaaaaaaa')
  expect(said.find((line) => line.startsWith('problem.update_why'))).toBe('problem.update_why UpdateFailedToLoad Unhandled JS exception at <address>')
  expect(hasFailedUpdate()).toBe(true)

  said = []
  await start()
  expect(said).toEqual(['update.start aaaaaaaa 210'])
  expect(hasFailedUpdate()).toBe(true)
})

it('is over once a newer one works', async () => {
  noteWaiting(...newer)
  await start()
  noteWaiting('cccccccc-fix', '2026-12-28T13:00:00.000Z')
  Object.assign(mockNow, { updateId: 'cccccccc-fix', createdAt: new Date('2026-12-28T13:00:00Z') })
  await start()
  expect(said).toContain('update.worked cccccccc')
  expect(hasFailedUpdate()).toBe(false)
})

it('isn’t a failure when the app was installed again meanwhile', async () => {
  noteWaiting(...newer)
  mockNow.runtimeVersion = 'build-2'
  await start()
  expect(said.some((line) => line.startsWith('problem.'))).toBe(false)
  expect(hasFailedUpdate()).toBe(false)
})

it('knows the version from before, back in place of a stopped one', async () => {
  Object.assign(mockNow, { manifest: { extra: { returnsTo: { ids: ['x'], createdAt: '2026-12-27T09:00:00.000Z' } } } })
  await start()
  expect(said).toEqual(['update.start aaaaaaaa 210 true'])
  expect(returnedTo({ extra: { returnsTo: { createdAt: '2026-12-27T09:00:00.000Z' } } })).toEqual(new Date('2026-12-27T09:00:00Z'))
  expect(returnedTo({ extra: {} })).toBeNull()
  expect(returnedTo(undefined)).toBeNull()
})

it('counts a way back as the version it brings back, and tells that the new one didn’t start', async () => {
  expect(versionNow()).toBe('aaaaaaaa-old')
  Object.assign(mockNow, { updateId: 'dddddddd-back', manifest: { extra: { returnsTo: { ids: ['aaaaaaaa-old', 'cccccccc-back'], createdAt: '2026-12-27T09:00:00.000Z' } } } })
  expect(versionNow()).toBe('aaaaaaaa-old')
  Object.assign(mockNow, { updateId: 'aaaaaaaa-old', isEmbeddedLaunch: true })
  expect(versionNow()).toBe('installed')
  mockNow.isEmbeddedLaunch = false

  const failed = jest.spyOn(usage, 'didNotStart')
  noteWaiting(...newer)
  await start()
  expect(failed).toHaveBeenCalledWith('bbbbbbbb-new')
})
