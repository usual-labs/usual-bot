/** Settings › Storage: the Bots' on the gateway, and on this iPhone what it counts, what Clear takes and what it leaves. */
import '../src/phone/globals'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Image } from 'expo-image'
import { Alert } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import { startDemo } from '../src/brain'
import { copies } from '../src/phone/copies'
import { openSettings } from '../src/settings/Settings'

const { files } = (globalThis as unknown as { phoneKeeps: { files: Map<string, string> } }).phoneKeeps
let app: AppModel
beforeEach(() => (app = startDemo()))
afterEach(() => {
  jest.restoreAllMocks()
  app.stop()
})
const press = async (words: string) => act(async () => fireEvent.press((await screen.findAllByText(words)).at(-1)!))

it('shows what each Bot takes, and what that goes to', async () => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
  try {
    await render(<App app={app} />)
    await act(async () => openSettings(() => {}))
    await press('Storage')
    // The Bots are there before Hermes itself is measured.
    expect((await screen.findAllByText('Measuring…')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('1.5 GB').length).toBeGreaterThan(0)
    await act(async () => jest.advanceTimersByTimeAsync(3_000))
    expect(screen.queryByText('Measuring…')).toBeNull()
    expect(screen.getByText('3.2 GB')).toBeTruthy()
    await press('Forge')
    expect(await screen.findByText('Chats and memory')).toBeTruthy()
    expect(screen.getByText('820 MB')).toBeTruthy()
  } finally {
    jest.useRealTimers()
  }
})

it('clears copies the gateway has, and nothing that’s only here', async () => {
  const emptied = jest.fn(async () => true)
  ;(Image as unknown as { clearDiskCache: () => Promise<boolean> }).clearDiskCache = emptied
  files.set('caches/opened/report/Report.pdf', 'x'.repeat(2_000_000))
  files.set('caches/pictures/one', 'x'.repeat(500_000))
  const own = ['caches/pasted-1.png', 'caches/usualbot/gateway.json', 'caches/shared/2/Photo.jpg', 'documents/Kept/local.json']
  for (const path of own) files.set(path, 'mine')
  const got = new Map([['a file', 1]])
  copies.follow(got)

  await render(<App app={app} />)
  await act(async () => openSettings(() => {}))
  await press('Storage')
  expect(await screen.findByText('2.5 MB')).toBeTruthy()

  // Asked first: Cancel leaves everything.
  const asks = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.[0]?.onPress?.())
  await press('Clear')
  expect(files.has('caches/pictures/one')).toBe(true)
  asks.mockImplementation((_title, _message, buttons) => buttons?.at(-1)?.onPress?.())
  await press('Clear')
  expect(await screen.findByText('0 bytes')).toBeTruthy()
  expect([...files.keys()].filter((path) => path.startsWith('caches/opened') || path.startsWith('caches/pictures'))).toEqual([])
  for (const path of own) expect(files.has(path)).toBe(true)
  expect(emptied).toHaveBeenCalledTimes(1)
  // Asked for again, it comes from the gateway, not from where it no longer is.
  expect(got.size).toBe(0)
})
