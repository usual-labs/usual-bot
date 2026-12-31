import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThreadState } from '@/model/chat/threadState'
import { BotBrowser } from '@/model/screen/botBrowser'
import { BotScreen } from '@/model/screen/botScreen'
import { isOfNewestReply, liveScreenOf, screenInUse } from '@/model/screen/liveScreen'
import { ScreenStill } from '@/model/screen/screenStill'
import { FakeRPC } from './fakes'
import { socketFactory } from './fakeSocket'

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 's', payload }) as never
const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='

afterEach(() => vi.useRealTimers())

describe('the screen a reply uses', () => {
  function working(...tools: string[]) {
    const state = new ThreadState()
    state.sendLocally('Book the tickets')
    state.apply(event('message.start'))
    tools.forEach((name, at) => {
      state.apply(event('tool.start', { tool_id: `t${at}`, name }))
      state.apply(event('tool.complete', { tool_id: `t${at}` }))
    })
    return state
  }

  it('is the last one, and stays through other tools and what you add', () => {
    expect(screenInUse(working('terminal'))).toBeNull()
    expect(screenInUse(working('browser_exec', 'computer_use', 'terminal'))?.machine).toBe('computer')
    const state = working('computer_use', 'browser_exec')
    state.steerLocally('Two seats')
    expect(screenInUse(state)?.machine).toBe('browser')
  })

  it('ends with the reply, and the next reply starts without', () => {
    const state = working('computer_use')
    state.apply(event('message.delta', { text: 'Booked.' }))
    state.apply(event('message.complete'))
    expect(screenInUse(state)).toBeNull()
    state.sendLocally('Thanks')
    expect(screenInUse(state)).toBeNull()
  })

  it('is found in a chat attached again mid-reply', () => {
    const history = [{ role: 'user', text: 'Book it', reactions: [] }, { role: 'tool', name: 'computer_use', reactions: [] }]
    expect(screenInUse(ThreadState.fromHistory(history, true))?.machine).toBe('computer')
  })
})

function machines() {
  const link = new FakeRPC()
  link.answers['display.status'] = () => ({ supported: true, installed: true, running: true, profile_key: 'k', lease: { holder: 'agent', epoch: 1 } })
  link.answers['display.thumbnail'] = () => ({ data_url: jpeg })
  const screen = new BotScreen('atlas', { gatewayId: 'gw', link: () => link, makeSocket: socketFactory() })
  const still = new ScreenStill(screen, () => link, 15_000)
  const browser = new BotBrowser('atlas', { gatewayId: 'gw', http: () => null, makeSocket: socketFactory() })
  return { link, screen, still, browser }
}

describe('whose picture shows', () => {
  it('is the real-profile browser for browsing, else the computer when it’s there', async () => {
    const { still, browser } = machines()
    const shown = (used: 'computer' | 'browser' | null, ask = false) => liveScreenOf({ ask: ask ? { id: '1', why: 'Sign in' } : null, used, still, browser, glimpse: browser, isWatched: false })
    expect(shown('computer')).toBeNull()
    expect(shown('browser')).toBeNull()
    await still.refreshWithStill()
    expect(shown('computer')).toBe('computer')
    expect(shown('browser')).toBe('computer')
    expect(shown(null)).toBeNull()
    browser.isAvailable = true
    expect(shown('browser')).toBe('browser')
    expect(shown(null, true)).toBe('computer')
  })
})

describe('a browser Hermes opened for the chat', () => {
  function glimpse() {
    const made = socketFactory()
    const browser = new BotBrowser('atlas', { gatewayId: 'gw', http: () => null, makeSocket: made, makeImage: (bytes) => `data:${bytes[1]}`, everyMs: 2_000, keepsLast: true, chat: () => 's1' })
    const say = (json: object) => browser.receive(new TextEncoder().encode(JSON.stringify(json)))
    return { browser, say }
  }

  it('shows while the reply uses it, and its last page after, but the computer comes first', async () => {
    const { still, browser } = machines()
    const { browser: small } = glimpse()
    const shown = (used: 'computer' | 'browser' | null, isWatched = true) => liveScreenOf({ ask: null, used, still, browser, glimpse: small, isWatched })
    expect(shown('browser', false)).toBeNull()
    expect(shown('browser')).toBe('browser')
    expect(shown('computer')).toBeNull()
    expect(shown(null)).toBeNull()
    small.receive(new Uint8Array([0xff, 1]))
    expect(shown(null)).toBe('browser')
    expect(shown(null, false)).toBeNull()
    await still.refreshWithStill()
    expect(shown('browser')).toBe('computer')
  })

  it('keeps the newest picture when it closes, until it’s let go', () => {
    vi.useFakeTimers()
    const { browser, say } = glimpse()
    browser.watchFor('t1', false)
    browser.connect()
    say({ type: 'tab', url: 'https://example.com', title: 'Example' })
    browser.receive(new Uint8Array([0xff, 1]))
    browser.receive(new Uint8Array([0xff, 2]))
    say({ type: 'tab', url: null, title: null })
    say({ type: 'state', state: 'waiting' })
    expect([browser.connection.kind, browser.frame, browser.page?.title]).toEqual(['waiting', 'data:2', 'Example'])
    browser.receive(new Uint8Array([0xff, 3]))
    browser.receive(new Uint8Array([0xff, 4]))
    browser.disconnect()
    expect(browser.frame).toBe('data:4')
    browser.watchFor('t2', true)
    expect(browser.frame).toBe('data:4')
    browser.watchFor('t3', false)
    expect([browser.frame, browser.page]).toEqual([null, null])
  })

  it('never shows a blank tab: the page before stays, and with none there’s no card after the reply', () => {
    vi.useFakeTimers()
    const { still, browser: real } = machines()
    const { browser, say } = glimpse()
    const after = () => liveScreenOf({ ask: null, used: null, still, browser: real, glimpse: browser, isWatched: true })
    browser.connect()
    say({ type: 'tab', url: 'about:blank', title: 'about:blank' })
    browser.receive(new Uint8Array([0xff, 1]))
    expect([browser.frame, browser.page, after()]).toEqual([null, null, null])
    say({ type: 'tab', url: 'https://example.com', title: 'Example' })
    browser.receive(new Uint8Array([0xff, 2]))
    browser.receive(new Uint8Array([0xff, 3]))
    say({ type: 'tab', url: 'about:blank', title: 'about:blank' })
    browser.receive(new Uint8Array([0xff, 4]))
    browser.disconnect()
    expect([browser.frame, browser.page?.title, after()]).toEqual(['data:3', 'Example', 'browser'])
  })

  it('is asked for by its chat', async () => {
    const asked: string[] = []
    const http = (async (path: string) => {
      asked.push(path)
      return { available: false, browser: true, chats: true }
    }) as never
    const browser = new BotBrowser('atlas', { gatewayId: 'gw', http: () => http, makeSocket: socketFactory(), chat: () => 's 1' })
    await browser.refresh()
    expect(asked[0]).toMatch(/status\?bot=atlas&chat=s%201$/)
    expect([browser.isAvailable, browser.isOpen, browser.showsChats]).toEqual([false, true, true])
  })
})

it('knows a picture’s reply from the one before', () => {
  const state = new ThreadState()
  state.sendLocally('Look it up')
  state.apply(event('message.start'))
  state.apply(event('tool.start', { tool_id: 't0', name: 'browser_exec' }))
  state.apply(event('tool.complete', { tool_id: 't0' }))
  const id = screenInUse(state)!.step
  state.steerLocally('In English')
  expect(isOfNewestReply(state, id)).toBe(true)
  expect(isOfNewestReply(state, null)).toBe(false)
  const done = new ThreadState()
  done.sendLocally('Look it up')
  done.apply(event('tool.start', { tool_id: 't0', name: 'browser_exec' }))
  done.apply(event('message.delta', { text: 'Found.' }))
  done.apply(event('message.complete'))
  expect(isOfNewestReply(done, id)).toBe(true)
  done.sendLocally('Thanks')
  expect(isOfNewestReply(done, id)).toBe(false)
})

it('asks for stills as often as the view that wants them most', async () => {
  vi.useFakeTimers()
  const { still, link } = machines()
  await still.refreshWithStill()
  const asked = () => link.sent.filter(({ method }) => method === 'display.thumbnail').length
  still.shown(true)
  await vi.advanceTimersByTimeAsync(0)
  const before = asked()
  still.shown(true, 2_000)
  await vi.advanceTimersByTimeAsync(0)
  expect(asked()).toBe(before + 1)
  await vi.advanceTimersByTimeAsync(4_000)
  expect(asked()).toBe(before + 3)
  still.shown(false, 2_000)
  await vi.advanceTimersByTimeAsync(2_000)
  const slow = asked()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(asked()).toBe(slow)
  still.shown(false)
})

it('draws a chat’s browser picture at most every so often, and the newest', async () => {
  vi.useFakeTimers()
  const drawn: number[] = []
  const makeImage = (bytes: Uint8Array) => {
    drawn.push(bytes[1])
    return `data:${bytes[1]}`
  }
  const browser = new BotBrowser('atlas', { gatewayId: 'gw', http: () => null, makeSocket: socketFactory(), makeImage, everyMs: 2_000 })
  browser.connect()
  for (const frame of [1, 2, 3]) browser.receive(new Uint8Array([0xff, frame]))
  expect(drawn).toEqual([1])
  await vi.advanceTimersByTimeAsync(2_000)
  expect(drawn).toEqual([1, 3])
  browser.receive(new Uint8Array([0xff, 4]))
  browser.disconnect()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(drawn).toEqual([1, 3])
})

it('takes over once the picture is live, unless it was closed before', async () => {
  const { screen, link } = machines()
  link.answers['display.observe'] = () => ({ ticket: 't', viewer_id: 'me', ...(link.answers['display.status']!({}) as object) })
  link.answers['display.lease.acquire'] = () => ({ lease: { holder: 'human', viewer_hash: 'x', epoch: 2 } })
  const taken = () => link.sent.filter(({ method }) => method === 'display.lease.acquire').length
  const open = async () => {
    screen.connect()
    await vi.waitFor(() => expect(screen.socket).not.toBeNull())
    screen.streamStarted()
  }
  screen.takeOverOnceLive()
  screen.disconnect()
  await open()
  expect(taken()).toBe(0)
  screen.disconnect()
  screen.takeOverOnceLive()
  await open()
  await vi.waitFor(() => expect(taken()).toBe(1))
})
