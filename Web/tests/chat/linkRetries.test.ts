/** How often a link tries a gateway that's down: a Hermes restart, or one that's off for long. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { GatewayLink } from '@/gateway/link'

type Listener = (event: { code?: number; reason?: string }) => void

/** A socket as the Mac's relay gives it: it opens, then closes 4502 when the gateway can't be reached. */
class RelaySocket {
  readyState = 0
  private listeners: Array<[string, Listener]> = []

  constructor(isUp: boolean, opensFirst: boolean) {
    setTimeout(() => {
      if (isUp || opensFirst) {
        this.readyState = 1
        this.emit('open', {})
      }
      if (!isUp) this.close(4502, 'gateway unreachable')
    }, 1)
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.push([type, listener])
  }

  removeEventListener(type: string, listener: Listener) {
    this.listeners = this.listeners.filter(([kind, item]) => kind !== type || item !== listener)
  }

  send() {}

  close(code = 1000, reason = '') {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', { code, reason })
  }

  private emit(type: string, event: Parameters<Listener>[0]) {
    for (const [kind, listener] of [...this.listeners]) if (kind === type) listener(event)
  }
}

let link: GatewayLink
let isUp: boolean
let dials: number[]
let socket: RelaySocket

/** `opensFirst`: through the Mac's relay. The iPhone's socket closes without opening. */
function start(opensFirst = true) {
  link = new GatewayLink('g', () => ({ name: 'Hermes', address: '100.101.102.103' }) as never, {
    url: 'ws://gateway.test/ws',
    socketFactory: () => {
      dials.push(Date.now())
      socket = new RelaySocket(isUp, opensFirst)
      return socket as unknown as WebSocket
    }
  })
  link.start()
}

/** The longest wait between tries over the next `ms`. */
async function longestWait(ms: number): Promise<number> {
  const first = dials.length
  await vi.advanceTimersByTimeAsync(ms)
  const made = dials.slice(Math.max(0, first - 1))
  return Math.max(...made.slice(1).map((at, index) => at - made[index]!))
}

beforeEach(() => {
  vi.useFakeTimers()
  // The longest each jittered wait can be.
  vi.spyOn(Math, 'random').mockReturnValue(0.999)
  isUp = false
  dials = []
})

afterEach(() => {
  link.stop()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test.each([
  ['through the Mac’s relay, which opens before it knows', true],
  ['straight from the iPhone', false]
])('a gateway that restarts is tried less often, and never more than 2 s apart, %s', async (_, opensFirst) => {
  start(opensFirst)
  const longest = await longestWait(60_000)
  expect(dials.length).toBeLessThan(40)
  expect(longest).toBeGreaterThan(1_500)
  expect(longest).toBeLessThan(2_100)

  isUp = true
  await vi.advanceTimersByTimeAsync(2_100)
  expect(link.isOnline).toBe(true)
})

test('a gateway that stays down is tried every 15 s at most after two minutes', async () => {
  start()
  await vi.advanceTimersByTimeAsync(125_000)
  expect(await longestWait(60_000)).toBeGreaterThan(14_000)
})

test('a link that held starts again with quick tries', async () => {
  start()
  await vi.advanceTimersByTimeAsync(300_000)
  isUp = true
  for (let waited = 0; !link.isOnline && waited < 16_000; waited += 100) await vi.advanceTimersByTimeAsync(100)
  await vi.advanceTimersByTimeAsync(6_000)
  expect(link.isOnline).toBe(true)

  isUp = false
  const dropped = Date.now()
  socket.close(1012, 'service restart')
  await vi.advanceTimersByTimeAsync(1_000)
  expect(dials.filter((at) => at > dropped).length).toBeGreaterThanOrEqual(2)
  expect(await longestWait(60_000)).toBeLessThan(2_100)
})

test('Try Again goes at once and tries quickly again', async () => {
  start()
  await vi.advanceTimersByTimeAsync(300_000)
  const before = dials.length
  link.reconnect()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(dials.length - before).toBeGreaterThanOrEqual(3)
  expect(await longestWait(60_000)).toBeLessThan(2_100)
})
