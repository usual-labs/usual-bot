import '../src/phone/globals'
import { act, renderHook } from '@testing-library/react-native'
import { AppState } from 'react-native'
import type { LinkState } from '@/gateway/linkStatus'

let hear: (state: string) => void = () => {}
const listeners: Array<(state: string) => void> = []
jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, listener: (state: string) => void) => {
  listeners.push(listener)
  return { remove: () => {} }
}) as never)
hear = (state) => listeners.forEach((listener) => listener(state))
// After the listener above: it's heard as the file loads.
const { useUnreachable } = require('../src/composer/bars/useUnreachable') as typeof import('../src/composer/bars/useUnreachable')

it('says the gateway is out of reach only after ten seconds you were here for', async () => {
  jest.useFakeTimers()
  const offline = { applies: true, isOnline: false, offlineSince: Date.now(), hasNetwork: true, problem: null } as unknown as LinkState
  const { result } = await renderHook(() => useUnreachable(offline))
  const later = (ms: number) => act(async () => jest.advanceTimersByTime(ms))
  await later(9_000)
  expect(result.current).toBe(false)
  await later(1_500)
  expect(result.current).toBe(true)
  // Away for an hour, and back: it's been gone all along, but there's a moment to get it back.
  await act(async () => hear('background'))
  await later(3_600_000)
  expect(result.current).toBe(false)
  await act(async () => hear('active'))
  await later(5_000)
  expect(result.current).toBe(false)
  await later(5_500)
  expect(result.current).toBe(true)
  jest.useRealTimers()
})
