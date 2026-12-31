/** A new version that's here: when it asks, what puts it off, and changing over (`src/updates.ts`, `src/UpdateScreen.tsx`). */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { AppState } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import * as brain from '../src/brain'
import { showDemoUpdate } from '@/demo/updating'
import { updateTimes, updateWait } from '@/model/checkup/updateWait'
import { navigation, openChat } from '../src/navigation'

const mockUpdates = { waiting: null as string | null, goesBack: false, reload: jest.fn(async () => {}) }
jest.mock('expo-updates', () => ({
  isEnabled: true,
  createdAt: null,
  useUpdates: () => ({ isUpdatePending: mockUpdates.waiting !== null, downloadedUpdate: mockUpdates.waiting === null ? undefined : { updateId: mockUpdates.waiting, manifest: { extra: mockUpdates.goesBack ? { returnsTo: { ids: ['before'], createdAt: '2026-12-27T09:00:00.000Z' } } : {} } } }),
  reloadAsync: () => mockUpdates.reload()
}))
let mockIdle = 60
jest.mock('../src/phone/idle', () => ({ idleSeconds: () => mockIdle, noteTouch: () => {}, watchIdle: () => {} }))

let app: AppModel
let version = 0
beforeEach(() => {
  // React Native's stand-in says nothing about it.
  AppState.currentState = 'active'
  updateTimes.caughtMs = 50
  app = brain.startDemo()
  mockIdle = 60
  mockUpdates.waiting = `version ${++version}`
  mockUpdates.goesBack = false
  mockUpdates.reload = jest.fn(async () => {})
})
afterEach(() => app.stop())

const shown = () => navigation.getCurrentRoute()?.name
/** Longer than it takes to ask. */
const aWhile = () => act(async () => new Promise((resolve) => setTimeout(resolve, 1_200)))
const goBack = () => act(async () => navigation.goBack())

it('asks over the list, and once put off waits for a newer one', async () => {
  await render(<App app={app} />)
  expect(await screen.findByText('Update Usual Bot')).toBeTruthy()
  await fireEvent.press(screen.getByText('Not Now'))
  expect(shown()).toBe('Chats')
  await aWhile()
  expect(shown()).toBe('Chats')

  // Settings keeps the way to it.
  await fireEvent.press(screen.getByLabelText('Settings'))
  await fireEvent.press(await screen.findByText('Update Usual Bot'))
  await waitFor(() => expect(shown()).toBe('Update'))
  await fireEvent.press(await screen.findByText('Not Now'))

  mockUpdates.waiting = 'a newer one'
  await act(async () => openChat('forge', 'Forge'))
  await goBack()
  expect(await screen.findByText('Update')).toBeTruthy()
})

it('waits while you’re in a chat, or have just touched the list', async () => {
  mockIdle = 0
  await render(<App app={app} />)
  await screen.findByLabelText('Settings')
  await aWhile()
  expect(shown()).toBe('Chats')
  await act(async () => openChat('forge', 'Forge'))
  mockIdle = 60
  await aWhile()
  expect(shown()).toBe('Chat')
  await goBack()
  await waitFor(() => expect(shown()).toBe('Update'))
})

it('starts again on the new version, and says when it can’t', async () => {
  mockUpdates.reload = jest.fn(async () => Promise.reject(new Error('no')))
  await render(<App app={app} />)
  await fireEvent.press(await screen.findByText('Update'))
  expect(await screen.findByText(/^That didn’t work\./)).toBeTruthy()
  expect(mockUpdates.reload).toHaveBeenCalledTimes(1)

  mockUpdates.reload = jest.fn(async () => {})
  await fireEvent.press(screen.getByText('Update'))
  // Until the app goes, there's nothing to tap.
  expect(screen.getByText('Updating…')).toBeTruthy()
  expect(screen.queryByText('Not Now')).toBeNull()
  await waitFor(() => expect(mockUpdates.reload).toHaveBeenCalledTimes(1))
  expect(shown()).toBe('Update')
})

it('goes back from a stopped version without asking, once nobody is using it', async () => {
  mockUpdates.goesBack = true
  mockIdle = 0
  await render(<App app={app} />)
  await screen.findByLabelText('Settings')
  await aWhile()
  expect(mockUpdates.reload).not.toHaveBeenCalled()
  mockIdle = 60
  await waitFor(() => expect(mockUpdates.reload).toHaveBeenCalledTimes(1))
  expect(shown()).toBe('Chats')
})

describe('started again, with the gateway still to update', () => {
  beforeEach(() => {
    mockUpdates.waiting = null
  })
  afterEach(() => updateWait.leave())

  it('is there from the first frame, says each part, and goes when it’s over', async () => {
    updateWait.showDemo('updating')
    await render(<App app={app} />)
    expect(shown()).toBe('Update')
    expect(screen.getByText('Updating your gateway')).toBeTruthy()
    await act(async () => updateWait.showDemo('restarting'))
    expect(screen.getByText('Hermes is restarting')).toBeTruthy()
    await act(async () => updateWait.showDemo('done'))
    expect(screen.getByText('Hermes is back')).toBeTruthy()
    // Also there: nobody has to wait for it to go.
    expect(screen.getByText('Go to Chats')).toBeTruthy()
    await act(async () => updateWait.leave())
    expect(shown()).toBe('Chats')
  })

  it('keeps her there while the app opens, only after an update that has more to do', async () => {
    const opening = jest.spyOn(brain, 'runningApp').mockReturnValue(new Promise(() => {}))
    const isComing = jest.spyOn(updateWait, 'isComing', 'get').mockReturnValue(true)
    const { unmount } = await render(<App />)
    expect(screen.getByTestId('her-meanwhile', { includeHiddenElements: true })).toBeTruthy()
    await act(async () => unmount())
    isComing.mockReturnValue(false)
    await render(<App />)
    expect(screen.queryByTestId('her-meanwhile', { includeHiddenElements: true })).toBeNull()
    isComing.mockRestore()
    opening.mockRestore()
  })

  it('says the rest over your chats once you leave it', async () => {
    showDemoUpdate(app.active!, 'updating')
    await render(<App app={app} />)
    await fireEvent.press(await screen.findByText('Go to Chats'))
    expect(await screen.findByLabelText('Updating gateway…')).toBeTruthy()
  })

  it('never keeps you from your chats', async () => {
    updateWait.showDemo('busy')
    await render(<App app={app} />)
    await fireEvent.press(await screen.findByText('Go to Chats'))
    expect([shown(), updateWait.isOpen]).toEqual(['Chats', false])
  })

  it('gives way to a chat a notification opens', async () => {
    updateWait.showDemo('restarting')
    await render(<App app={app} />)
    await act(async () => openChat('forge', 'Forge'))
    await waitFor(() => expect([shown(), updateWait.isOpen]).toEqual(['Chat', false]))
  })
})
