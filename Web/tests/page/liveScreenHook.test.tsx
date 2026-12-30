// @vitest-environment jsdom
/** The Bot's own browser in its chat: looked for until it's open, and its last page kept after the reply. */
import './browser'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useLivePicture, useLiveScreen } from '@/features/screen/useLiveScreen'
import type { ChatThread } from '@/model/chat/ChatThread'
import { ThreadState } from '@/model/chat/threadState'
import type { MediaHub } from '@/model/screen/mediaHub'
import { BotBrowser } from '@/model/screen/botBrowser'
import { BotScreen } from '@/model/screen/botScreen'
import { labs } from '@/model/settings/labs'
import { FakeSocket } from '../media/fakeSocket'

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 's', payload }) as never
let sockets: FakeSocket[] = []
let roots: Root[] = []

function renderHook<T>(hook: () => T) {
  const result = { current: undefined as T }
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  function Probe() {
    const now = hook()
    useEffect(() => {
      result.current = now
    })
    return null
  }
  const rerender = () => act(() => root.render(<Probe />))
  rerender()
  return { result, rerender }
}

beforeEach(() => {
  vi.useFakeTimers()
  sockets = []
  labs.setLiveScreen(true)
})
afterEach(() => {
  act(() => roots.forEach((root) => root.unmount()))
  roots = []
  labs.setLiveScreen(false)
  vi.useRealTimers()
})

function chat(status: () => object) {
  const http = vi.fn(async () => status())
  const makeSocket = (path: string) => {
    const socket = new FakeSocket(path)
    sockets.push(socket)
    return socket
  }
  const options = { gatewayId: 'gw', http: () => http as never, makeSocket, chat: () => 's1', makeImage: (bytes: Uint8Array) => `data:${bytes[1]}` }
  const browser = new BotBrowser('atlas', options)
  const glimpse = new BotBrowser('atlas', { ...options, everyMs: 2_000, keepsLast: true })
  const screen = new BotScreen('atlas', { gatewayId: 'gw', link: () => null, makeSocket })
  const hub = { screen: () => screen, browser: () => browser, glimpse: () => glimpse } as unknown as MediaHub
  const gateway = { linkState: { isOnline: true }, onlineLink: null, isDemo: false } as never
  const contact = { id: 'atlas' } as never
  const state = new ThreadState()
  state.sendLocally('Look it up')
  state.apply(event('tool.start', { tool_id: 't0', name: 'browser_exec' }))
  const thread = { state, computerAsk: null } as unknown as ChatThread
  const card = renderHook(() => useLiveScreen(hub, gateway, contact, thread))
  const picture = () => renderHook(() => useLivePicture(hub, gateway, contact, thread, 'browser', true))
  return { http, state, card, picture, glimpse }
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

it('comes once the browser is open, and its last page stays until the next message', async () => {
  let isOpen = false
  const { state, card, picture } = chat(() => ({ available: false, browser: isOpen, chats: true }))
  await pass(0)
  expect(card.result.current).toBeNull()
  isOpen = true
  await pass(2_000)
  expect(card.result.current).toBe('browser')

  const small = picture()
  await pass(0)
  expect(sockets.at(-1)!.path).toContain('chat=s1')
  act(() => sockets.at(-1)!.receive(new Uint8Array([0xff, 1])))
  act(() => sockets.at(-1)!.receive(new Uint8Array([0xff, 2])))
  expect(small.result.current).toMatchObject({ picture: 'data:1', note: null, hide: null })

  state.apply(event('message.delta', { text: 'Found.' }))
  state.apply(event('message.complete'))
  small.rerender()
  card.rerender()
  await pass(0)
  expect(sockets.at(-1)!.closedWith).toBe(1000)
  expect(card.result.current).toBe('browser')
  expect(small.result.current).toMatchObject({ picture: 'data:2', note: 'Last page', opens: false })

  state.sendLocally('Thanks')
  card.rerender()
  expect(card.result.current).toBeNull()
})

it('goes with Hide', async () => {
  const { state, card, picture, glimpse } = chat(() => ({ available: false, browser: true, chats: true }))
  await pass(0)
  const small = picture()
  await pass(0)
  act(() => sockets.at(-1)!.receive(new Uint8Array([0xff, 1])))
  state.apply(event('message.complete'))
  small.rerender()
  card.rerender()
  expect(card.result.current).toBe('browser')
  act(() => small.result.current.hide!())
  expect([card.result.current, glimpse.frame]).toEqual([null, null])
})

it('asks a plugin that can’t show it only once', async () => {
  const { http, card } = chat(() => ({ available: false, browser: false }))
  await pass(0)
  const asked = http.mock.calls.length
  await pass(10_000)
  expect(http.mock.calls.length).toBe(asked)
  expect(card.result.current).toBeNull()
})
