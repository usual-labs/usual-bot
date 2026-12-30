/** Whether a link that's up is kept: a slow gateway isn't a dead one, and a network told again hasn't moved. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from '@/lib/page'
import { lineText, onWatch } from '@/model/watch/watch'
import { type Frame, ScriptedGateway } from './gateway'

/** Holds pings back, as a gateway does behind a large reply. */
class SlowGateway extends ScriptedGateway {
  readonly pings: unknown[] = []
  override heard(frame: Frame) {
    if (frame.method === 'gateway.ping') this.pings.push(frame.id)
    else super.heard(frame)
  }
}

let gateway: SlowGateway
let network = () => {}
let visibility = () => {}

beforeEach(async () => {
  vi.spyOn(page, 'onNetwork').mockImplementation((listener) => ((network = listener), () => undefined))
  vi.spyOn(page, 'onVisibility').mockImplementation((listener) => ((visibility = listener), () => undefined))
  page.networkKind = 'WIFI'
  gateway = new SlowGateway()
  await gateway.connect()
  vi.useFakeTimers()
})
afterEach(() => {
  gateway.stop()
  page.networkKind = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a link that’s up', () => {
  it('outlasts a slow answer when you come back', async () => {
    visibility()
    expect(gateway.pings).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(11_000)
    expect(gateway.link.isOnline).toBe(true)
    gateway.reply(gateway.pings[0], {})
    await vi.advanceTimersByTimeAsync(10_000)
    expect(gateway.link.isOnline).toBe(true)
  })

  it('is dropped when nothing answers for 15 s', async () => {
    visibility()
    await vi.advanceTimersByTimeAsync(15_100)
    expect(gateway.link.isOnline).toBe(false)
  })

  it('isn’t asked when the same network is told again', () => {
    network()
    network()
    expect(gateway.pings).toHaveLength(0)
  })

  it('has 4 s to answer after a move, also while a longer wait is under way', async () => {
    visibility()
    page.networkKind = 'CELLULAR'
    network()
    expect(gateway.pings).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(4_100)
    expect(gateway.link.isOnline).toBe(false)
  })
})

it('a link that’s down tries at once when the same network is told, as a VPN may be on now', async () => {
  const reconnect = vi.spyOn(gateway.link, 'reconnect')
  gateway.drop()
  expect(gateway.link.isOnline).toBe(false)
  network()
  expect(reconnect).toHaveBeenCalledOnce()
})

it('writes down how large a large reply was, and never what was in it', async () => {
  const heard: string[] = []
  const stop = onWatch((line) => heard.push(lineText(line)))
  const [large, small] = [gateway.link.request('session.history', { session_id: 's' }), gateway.link.request('groups.list')]
  await vi.advanceTimersByTimeAsync(0)
  const id = (method: string) => gateway.sent.find((frame) => frame.method === method)!.id
  gateway.reply(id('groups.list'), { rooms: [] })
  gateway.reply(id('session.history'), { messages: [], note: 'secret'.repeat(5_000) })
  await Promise.all([large, small])
  await vi.advanceTimersByTimeAsync(10_000)
  stop()
  expect(heard).toEqual(['reply.large method=session.history kb=29', 'link.received frames=2 largest_kb=29 kb=29'])
})
