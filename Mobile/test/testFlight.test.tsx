/** A version only TestFlight can install: when the app asks about it, and what Not Now and going there do (`src/testFlight.ts`). */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { AppState, Linking } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import * as brain from '../src/brain'
import { navigation } from '../src/navigation'
import { testFlight } from '../src/testFlight'

const mockPhone = { build: '202701010900' as string | null, waiting: null as string | null }
jest.mock('expo-constants', () => ({ __esModule: true, default: { platform: { ios: { get buildNumber() { return mockPhone.build } } } } }))
jest.mock('expo-updates', () => ({
  isEnabled: true,
  createdAt: null,
  useUpdates: () => ({ isUpdatePending: mockPhone.waiting !== null, downloadedUpdate: mockPhone.waiting === null ? undefined : { updateId: mockPhone.waiting, manifest: {} } }),
  reloadAsync: async () => {}
}))
jest.mock('../src/phone/idle', () => ({ idleSeconds: () => 60, noteTouch: () => {}, watchIdle: () => {} }))

let app: AppModel
const ask = jest.fn()
const open = jest.spyOn(Linking, 'openURL')
const realFetch = globalThis.fetch
const answers = (build: unknown, status = 200) => ask.mockResolvedValue({ ok: status === 200, status, json: async () => ({ app: '123', macos: null, ios: build === null ? null : { version: '0.31.0', build } }) })
const newer = '202701020900'

beforeEach(() => {
  AppState.currentState = 'active'
  localStorage.removeItem('usualbot.testflight.put-off')
  app = brain.startDemo()
  mockPhone.build = '202701010900'
  mockPhone.waiting = null
  testFlight.show(null)
  ask.mockReset()
  open.mockReset().mockResolvedValue(undefined as never)
  globalThis.fetch = ask as never
})
afterEach(() => {
  app.stop()
  globalThis.fetch = realFetch
  jest.restoreAllMocks()
})

const shown = () => navigation.getCurrentRoute()?.name
/** Longer than it takes to ask. */
const aWhile = () => act(async () => new Promise((resolve) => setTimeout(resolve, 1_200)))

it('knows a newer build from its own, an older one and none', async () => {
  const found = async (build: unknown, status?: number) => {
    answers(build, status)
    await testFlight.look()
    return testFlight.newer?.build ?? null
  }
  expect(await found('202701010900')).toBeNull()
  expect(await found('202612300122')).toBeNull()
  expect(await found(newer)).toBe(newer)
  // Our server can't reach Apple: what was known stays.
  expect(await found(null, 502)).toBe(newer)
  // It was stopped in App Store Connect.
  expect(await found(null)).toBeNull()
  expect(await found('something else')).toBeNull()
})

it('asks nothing for an app built on a Mac', async () => {
  mockPhone.build = '1'
  answers(newer)
  await testFlight.look()
  expect(ask).not.toHaveBeenCalled()
  expect(testFlight.newer).toBeNull()
})

it('asks over the list, keeps quiet for a week after Not Now, and stays in Settings', async () => {
  testFlight.show({ build: newer, app: '123' })
  await render(<App app={app} />)
  expect(await screen.findByText('Open TestFlight')).toBeTruthy()
  await fireEvent.press(screen.getByText('Not Now'))
  await aWhile()
  expect(shown()).toBe('Chats')

  await fireEvent.press(screen.getByLabelText('Settings'))
  expect(await screen.findByText('A new version is in TestFlight')).toBeTruthy()
  await fireEvent.press(screen.getByText('Update Usual Bot'))
  expect(await screen.findByText('Open TestFlight')).toBeTruthy()

  const now = Date.now()
  const clock = jest.spyOn(Date, 'now')
  clock.mockReturnValue(now + 6 * 86_400_000)
  expect(testFlight.isPutOff).toBe(true)
  clock.mockReturnValue(now + 8 * 86_400_000)
  expect(testFlight.isPutOff).toBe(false)
  clock.mockReturnValue(now)
  await act(async () => testFlight.show({ build: '202701030900', app: '123' }))
  expect(testFlight.isPutOff).toBe(false)
})

it('opens its page in TestFlight and leaves you at your chats, or says when it can’t', async () => {
  testFlight.show({ build: newer, app: '123' })
  open.mockRejectedValueOnce(new Error('no'))
  await render(<App app={app} />)
  await fireEvent.press(await screen.findByText('Open TestFlight'))
  expect(await screen.findByText(/^TestFlight didn’t open\./)).toBeTruthy()
  await fireEvent.press(screen.getByText('Try Again'))
  await waitFor(() => expect(shown()).toBe('Chats'))
  expect(open).toHaveBeenLastCalledWith('itms-beta://beta.itunes.apple.com/v1/app/123')
  await aWhile()
  expect(shown()).toBe('Chats')
})

it('lets new screens go first', async () => {
  mockPhone.waiting = 'new screens'
  testFlight.show({ build: newer, app: '123' })
  await render(<App app={app} />)
  expect(await screen.findByText('Update')).toBeTruthy()
  expect(screen.queryByText('Open TestFlight')).toBeNull()
})
