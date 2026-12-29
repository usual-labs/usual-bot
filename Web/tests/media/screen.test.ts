import { describe, expect, it, vi } from 'vitest'
import { BotScreen, parseDisplayStatus, viewerHash } from '@/model/screen/botScreen'
import { BotBrowser, isFeedText, pictureQuery } from '@/model/screen/botBrowser'
import { isUnencrypted } from '@/model/gateway/unencrypted'
import { relayPath } from '@/model/screen/socket'
import { otherPages } from '@/model/gateway/otherPages'
import { FakeRPC, fakeHTTP } from './fakes'
import { socketFactory } from './fakeSocket'

const status = (fields: Record<string, unknown> = {}) => ({ supported: true, installed: true, running: true, geometry: '1440x900', profile_key: 'pk-atlas', lease: { holder: 'agent', epoch: 1 }, ...fields })

/**
 * Waits for the screen's `count`th picture socket. `connect` hashes the viewer ID with Web Crypto,
 * which answers from another thread, so a fixed number of ticks isn't always enough.
 */
const opened = (sockets: ReturnType<typeof socketFactory>, count = 1) => vi.waitFor(() => expect(sockets.sockets).toHaveLength(count), { timeout: 2_000, interval: 1 })

function makeScreen() {
  const link = new FakeRPC()
  const sockets = socketFactory()
  let viewers = 0
  link.answers['display.status'] = () => status()
  link.answers['display.observe'] = () => ({ ...status(), ticket: `ticket-${++viewers}`, viewer_id: `viewer-${viewers}`, path: '/api/display/ws' })
  const screen = new BotScreen('atlas', { gatewayId: 'gw', link: () => link, makeSocket: sockets })
  return { screen, link, sockets }
}

describe('relay paths', () => {
  it('names the gateway path, how to sign in, and the query', () => {
    expect(relayPath('gw 1', { path: '/api/display/ws', auth: 'none', query: { display_ticket: 'abc', empty: '', missing: null } })).toBe('/api/gateways/gw%201/socket?path=%2Fapi%2Fdisplay%2Fws&auth=none&display_ticket=abc')
  })

  it('says plain http off this machine and outside a tunnel is unencrypted', () => {
    expect(isUnencrypted('http://hermes.example.com:9119')).toBe(true)
    expect(isUnencrypted('https://hermes.example.com')).toBe(false)
    expect(isUnencrypted('http://localhost:9119')).toBe(false)
    expect(isUnencrypted('http://hermes-throwaway.localhost:9311')).toBe(false)
    expect(isUnencrypted('http://100.101.102.103:9119')).toBe(false)
    expect(isUnencrypted('http://box.tail1234.ts.net')).toBe(false)
  })
})

describe('BotScreen', () => {
  it('reads display.status, and a Hermes without display.* has no screen', async () => {
    const { screen, link } = makeScreen()
    await screen.refresh()
    expect(screen.status?.running).toBe(true)
    expect(screen.hasScreen).toBe(true)
    link.answers['display.status'] = () => {
      throw Object.assign(new Error('Method not found'), { code: -32601 })
    }
    const other = new BotScreen('atlas', { gatewayId: 'gw', link: () => link, makeSocket: socketFactory() })
    await other.refresh()
    expect(other.status?.supported).toBe(false)
    expect(other.hasScreen).toBe(false)
    expect(parseDisplayStatus({ running: true })).toBeNull()
  })

  it('observes for a display ticket and opens the picture through the relay with it', async () => {
    const { screen, link, sockets } = makeScreen()
    await screen.refresh()
    screen.connect()
    expect(screen.connection.kind).toBe('connecting')
    await opened(sockets)
    expect(link.sent.find((call) => call.method === 'display.observe')?.params).toEqual({ profile: 'atlas' })
    const socket = sockets.last
    expect(socket.query.get('path')).toBe('/api/display/ws')
    expect(socket.query.get('auth')).toBe('none')
    expect(socket.query.get('display_ticket')).toBe('ticket-1')
    expect(screen.socket).toBe(socket)
    screen.streamStarted()
    expect(screen.connection.kind).toBe('live')
  })

  it('takes over with its viewer, and knows the lease is its own by the hash', async () => {
    const { screen, link, sockets } = makeScreen()
    await screen.refresh()
    screen.connect()
    await opened(sockets)
    const hash = await viewerHash('viewer-1')
    expect(hash).toMatch(/^[0-9a-f]{12}$/)
    link.answers['display.lease.acquire'] = (params) => ({ lease: { holder: 'human', viewer_hash: params.viewer_id === 'viewer-1' ? hash : 'other', epoch: 2 } })
    await screen.takeOver()
    expect(screen.control).toBe('you')
    // An older lease that arrives late doesn't undo it.
    screen.apply({ type: 'display.lease', payload: { profile_key: 'pk-atlas', lease: { holder: 'agent', epoch: 1 } } } as never)
    expect(screen.control).toBe('you')
    screen.apply({ type: 'display.lease', payload: { profile_key: 'pk-atlas', lease: { holder: 'human', viewer_hash: 'someone', epoch: 3 } } } as never)
    expect(screen.control).toBe('someoneElse')
  })

  it('hands back by force when its viewer is from an earlier socket', async () => {
    const { screen, link, sockets } = makeScreen()
    await screen.refresh()
    screen.connect()
    await opened(sockets)
    const hash = await viewerHash('viewer-1')
    link.answers['display.lease.acquire'] = () => ({ lease: { holder: 'human', viewer_hash: hash, epoch: 2 } })
    await screen.takeOver()
    const releases: Array<Record<string, unknown>> = []
    link.answers['display.lease.release'] = (params) => {
      releases.push(params)
      if (!params.force) throw new Error('unknown viewer')
      return { lease: { holder: 'agent', epoch: 3 } }
    }
    await screen.handBack()
    expect(releases).toHaveLength(2)
    expect(releases[1]).toMatchObject({ force: true, profile: 'atlas' })
    expect(screen.control).toBe('agent')
    expect(screen.problem).toBeNull()
  })

  it('hands back what another window of yours has, and nobody else’s', async () => {
    let hear: (message: unknown) => void = () => undefined
    otherPages.start(false, { say: () => undefined, onHeard: (handler) => (hear = handler), close: () => undefined })
    hear({ from: 'the computer’s window', is: 'here', isOwn: true, isFront: true, reading: null, usedAt: Date.now(), viewers: ['mine'] })
    const { screen, link } = makeScreen()
    await screen.refresh()
    const held = (viewer_hash: string, epoch: number) => screen.apply({ type: 'display.lease', payload: { profile_key: 'pk-atlas', lease: { holder: 'human', viewer_hash, epoch } } } as never)
    link.answers['display.lease.release'] = (params) => {
      if (!params.force) throw new Error('unknown viewer')
      return { lease: { holder: 'agent', epoch: 9 } }
    }
    held('someone', 2)
    expect(screen.isYours).toBe(false)
    await screen.handBack()
    expect(screen.control).toBe('someoneElse')
    held('mine', 3)
    // Yours, but this page’s own keys don’t go to it.
    expect([screen.isYours, screen.control]).toEqual([true, 'someoneElse'])
    await screen.handBack()
    expect(screen.control).toBe('agent')
    otherPages.stop()
  })

  it('watches again when someone else takes control, and says so', async () => {
    const { screen, sockets } = makeScreen()
    await screen.refresh()
    screen.connect()
    await opened(sockets)
    sockets.last.closeFromServer(4000)
    expect(screen.notice).toBe('Someone else took control. You’re watching.')
    await opened(sockets, 2)
    expect(sockets.last.query.get('display_ticket')).toBe('ticket-2')
  })

  it('carries control over to a new viewer when the picture reconnects', async () => {
    const { screen, link, sockets } = makeScreen()
    await screen.refresh()
    screen.connect()
    await opened(sockets)
    const first = await viewerHash('viewer-1')
    const second = await viewerHash('viewer-2')
    link.answers['display.lease.acquire'] = (params) => ({ lease: { holder: 'human', viewer_hash: params.viewer_id === 'viewer-2' ? second : first, epoch: params.viewer_id === 'viewer-2' ? 3 : 2 } })
    await screen.takeOver()
    screen.linkChanged()
    await vi.waitFor(
      () => {
        expect(link.sent.filter((call) => call.method === 'display.lease.acquire')).toHaveLength(2)
        expect(sockets.sockets).toHaveLength(2)
        expect(screen.control).toBe('you')
      },
      { timeout: 2_000, interval: 1 }
    )
    expect(link.sent.filter((call) => call.method === 'display.lease.acquire').map((call) => call.params.viewer_id)).toEqual(['viewer-1', 'viewer-2'])
    expect(screen.control).toBe('you')
    expect(sockets.sockets).toHaveLength(2)
  })

  it('tries a refused ticket twice more, then says the gateway refused it', async () => {
    const { screen, sockets } = makeScreen()
    await screen.refresh()
    screen.connect()
    for (let attempt = 0; attempt < 3; attempt++) {
      await opened(sockets, attempt + 1)
      sockets.last.closeFromServer(4401)
    }
    expect(sockets.sockets).toHaveLength(3)
    expect(screen.connection).toEqual({ kind: 'failed', message: 'The gateway refused the screen’s connection.' })
  })

  it('goes back to idle when the screen stops', async () => {
    const { screen, sockets } = makeScreen()
    await screen.refresh()
    screen.connect()
    await opened(sockets)
    sockets.last.closeFromServer(4001)
    expect(screen.connection.kind).toBe('idle')
  })

  it('keeps the demo’s drawn picture when a view closes and opens again', () => {
    const screen = new BotScreen('atlas', { gatewayId: 'demo', link: () => null, makeSocket: socketFactory(), isDemo: true })
    screen.disconnect()
    screen.connect()
    expect(screen.connection.kind).toBe('live')
  })
})

describe('BotBrowser', () => {
  it('asks for the picture chosen in Settings', () => {
    expect(pictureQuery({ quality: 'standard', density: 1 })).toEqual({})
    expect(pictureQuery({ quality: 'dataSaver', density: 2 })).toEqual({ quality: '60', density: '2' })
    expect(pictureQuery({ quality: 'best', density: 1 })).toEqual({ format: 'png' })
  })

  it('tells the feed’s JSON from its pictures', () => {
    expect(isFeedText(new TextEncoder().encode('{"type":"state"}'))).toBe(true)
    expect(isFeedText(new Uint8Array([0xff, 0xd8, 0xff]))).toBe(false)
  })

  it('opens the feed through the relay and reads the tab and pictures', () => {
    const sockets = socketFactory()
    const made: string[] = []
    const browser = new BotBrowser('scribe', {
      gatewayId: 'gw',
      http: () => fakeHTTP({}),
      makeSocket: sockets,
      picture: () => ({ quality: 'dataSaver', density: 1 }),
      makeImage: (bytes) => {
        made.push(String(bytes.length))
        return `blob:${made.length}`
      },
      freeImage: () => undefined
    })
    browser.connect()
    const socket = sockets.last
    expect(socket.query.get('path')).toBe('/api/plugins/usual-bot/feed')
    expect(socket.query.get('auth')).toBe('ticket')
    expect(socket.query.get('bot')).toBe('scribe')
    expect(socket.query.get('quality')).toBe('60')
    socket.open()
    socket.receive(JSON.stringify({ type: 'state', state: 'live' }))
    socket.receive(JSON.stringify({ type: 'tab', title: 'Flights to Lisbon', url: 'https://example.com/flights' }))
    socket.receive(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))
    expect(browser.page).toMatchObject({ title: 'Flights to Lisbon', url: 'https://example.com/flights' })
    expect(browser.frame).toBe('blob:1')
  })
})
