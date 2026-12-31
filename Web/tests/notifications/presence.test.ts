/** When this browser tells the plugin you're reading a chat or using it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { awayAfterSeconds, type PresenceBody, type PresenceInputs, PresenceReporter, presenceOf } from '@/model/notifications/presence'

function setUp(device: string | null = 'device-1') {
  const inputs: PresenceInputs = { visible: 'forge', focused: true, idleSeconds: 0, atMac: false, names: { forge: 'Forge' } }
  const sent: Array<{ body: PresenceBody; keepalive: boolean }> = []
  const sender = {
    fails: false,
    async send(body: PresenceBody, keepalive: boolean) {
      if (sender.fails) throw new Error('offline')
      sent.push({ body, keepalive })
    }
  }
  const reporter = new PresenceReporter(() => device, () => inputs, sender, 5_000)
  return { inputs, sent, sender, reporter }
}

/** Lets the timers and the reports they start run. */
async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('presenceOf', () => {
  it('names the chat only while the tab is in front, and active only while you use it', () => {
    expect(presenceOf({ visible: 'forge', focused: true, idleSeconds: 5, atMac: false })).toEqual({ chat: 'forge', active: true })
    expect(presenceOf({ visible: 'forge', focused: false, idleSeconds: 5, atMac: false })).toEqual({ chat: null, active: false })
    expect(presenceOf({ visible: null, focused: true, idleSeconds: awayAfterSeconds, atMac: false })).toEqual({ chat: null, active: false })
    expect(presenceOf({ visible: 'room:abc', focused: true, idleSeconds: awayAfterSeconds - 1, atMac: false })).toEqual({ chat: 'room:abc', active: true })
  })

  it('is active at the Mac in another app, but reads nothing there', () => {
    expect(presenceOf({ visible: 'forge', focused: false, idleSeconds: 900, atMac: true })).toEqual({ chat: null, active: true })
  })
})

describe('PresenceReporter', () => {
  it('repeats every few seconds while a chat is on screen, with the names only when they change', async () => {
    const { sent, reporter } = setUp()
    reporter.start()
    await wait(0)
    expect(sent).toEqual([{ body: { device: 'device-1', chat: 'forge', active: true, shows: ['artifacts'], names: { forge: 'Forge' } }, keepalive: false }])
    await wait(5_000)
    await wait(5_000)
    expect(sent).toHaveLength(3)
    expect(sent[2].body).toEqual({ device: 'device-1', chat: 'forge', active: true, shows: ['artifacts'] })
    reporter.stop()
  })

  it('says "none" once when you stop, then nothing until you come back', async () => {
    const { inputs, sent, reporter } = setUp()
    reporter.start()
    await wait(0)
    inputs.focused = false
    await wait(5_000)
    expect(sent.at(-1)?.body).toEqual({ device: 'device-1', chat: null, active: false, shows: ['artifacts'] })
    const count = sent.length
    await wait(20_000)
    expect(sent).toHaveLength(count)
    inputs.focused = true
    await wait(5_000)
    expect(sent.at(-1)?.body).toMatchObject({ chat: 'forge', active: true })
    reporter.stop()
  })

  it('keeps saying you use this browser with no chat open, until you leave it alone', async () => {
    const { inputs, sent, reporter } = setUp()
    inputs.visible = null
    reporter.start()
    await wait(5_000)
    expect(sent.map((call) => call.body.active)).toEqual([true, true])
    inputs.idleSeconds = awayAfterSeconds
    await wait(5_000)
    await wait(5_000)
    expect(sent.map((call) => call.body.active)).toEqual([true, true, false])
    reporter.stop()
  })

  it('sends new names when a Bot is added or renamed', async () => {
    const { inputs, sent, reporter } = setUp()
    inputs.focused = false
    reporter.start()
    await wait(0)
    expect(sent).toHaveLength(1)
    inputs.names = { forge: 'Forge', scribe: 'Scribe' }
    await wait(5_000)
    expect(sent.at(-1)?.body.names).toEqual({ forge: 'Forge', scribe: 'Scribe' })
    reporter.stop()
  })

  it('says "none" when it stops, and as the page goes away with a request that outlives it', async () => {
    const stopped = setUp()
    stopped.reporter.start()
    await wait(0)
    stopped.reporter.stop()
    await wait(0)
    expect(stopped.sent.at(-1)).toEqual({ body: { device: 'device-1', chat: null, active: false, shows: ['artifacts'] }, keepalive: false })

    const leaving = setUp()
    leaving.reporter.start()
    await wait(0)
    leaving.reporter.leave()
    await wait(0)
    expect(leaving.sent.at(-1)).toEqual({ body: { device: 'device-1', chat: null, active: false, shows: ['artifacts'] }, keepalive: true })
    leaving.reporter.stop()
  })

  it('sends nothing on stop when the last report said nothing', async () => {
    const { inputs, sent, reporter } = setUp()
    inputs.focused = false
    inputs.names = {}
    reporter.start()
    await wait(0)
    const count = sent.length
    reporter.stop()
    await wait(0)
    expect(sent).toHaveLength(count)
  })

  it('tries again on the next tick when the gateway didn’t take it', async () => {
    const { sent, sender, reporter } = setUp()
    sender.fails = true
    reporter.start()
    await wait(0)
    sender.fails = false
    await wait(5_000)
    expect(sent[0].body.names).toEqual({ forge: 'Forge' })
    reporter.stop()
  })

  it('reports nothing without a device ID (no plugin yet)', async () => {
    const { sent, reporter } = setUp(null)
    reporter.start()
    await wait(10_000)
    reporter.stop()
    expect(sent).toEqual([])
  })
})
