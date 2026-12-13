/** Port of the still's part of BotScreenTests.swift (BotScreen+Still.swift). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BotScreen } from '@/model/screen/botScreen'
import { isImageAddress, ScreenStill } from '@/model/screen/screenStill'
import { FakeRPC } from './fakes'
import { socketFactory } from './fakeSocket'

const status = (fields: Record<string, unknown> = {}) => ({ supported: true, installed: true, running: true, geometry: '1440x900', profile_key: 'pk-atlas', lease: { holder: 'agent', epoch: 1 }, ...fields })
const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='

function makeStill() {
  const link = new FakeRPC()
  link.answers['display.status'] = () => status()
  link.answers['display.thumbnail'] = () => ({ data_url: jpeg })
  const screen = new BotScreen('atlas', { gatewayId: 'gw', link: () => link, makeSocket: socketFactory() })
  return { still: new ScreenStill(screen, () => link, 1000), screen, link }
}

const thumbnails = (link: FakeRPC) => link.sent.filter((call) => call.method === 'display.thumbnail')

afterEach(() => {
  vi.useRealTimers()
})

describe('the screen’s still', () => {
  it('asks for a still once it knows the Bot has a screen, naming the profile', async () => {
    const { still, link } = makeStill()
    await still.refreshWithStill()
    expect(still.offersStill).toBe(true)
    expect(still.still).toBe(jpeg)
    expect(still.offersHandoff).toBe(true)
    expect(thumbnails(link)[0]?.params).toEqual({ profile: 'atlas' })
  })

  it('shows nothing on a gateway without display.thumbnail', async () => {
    const { still, link } = makeStill()
    link.answers['display.thumbnail'] = () => {
      throw Object.assign(new Error('Method not found'), { code: -32601 })
    }
    await still.refreshWithStill()
    expect(still.offersStill).toBe(false)
    expect(still.offersHandoff).toBe(false)
  })

  it('keeps the last still when Hermes sends none, and says why', async () => {
    const { still, screen, link } = makeStill()
    await still.refreshWithStill()
    link.answers['display.thumbnail'] = () => ({ data_url: null, suppressed: 'human_has_control' })
    screen.apply({ type: 'display.lease', payload: { profile_key: 'pk-atlas', lease: { holder: 'human', viewer_hash: 'someone', epoch: 2 } } } as never)
    await still.refreshStill()
    expect(still.still).toBe(jpeg)
    expect(still.isCurrent).toBe(false)
    expect(still.note).toBe('Someone else is in control')
  })

  it('says the computer is off, and there’s no picture yet before the first', async () => {
    const { still, screen, link } = makeStill()
    link.answers['display.status'] = () => status({ running: false })
    link.answers['display.thumbnail'] = () => ({ data_url: null })
    await still.refreshWithStill()
    expect(still.offersStill).toBe(true)
    expect(still.note).toBe('Computer off')
    screen.apply({ type: 'display.status', payload: status({ running: true }) } as never)
    expect(still.note).toBe('No picture yet')
  })

  it('keeps one loop for every view in sight, and stops when the last goes', async () => {
    vi.useFakeTimers()
    const { still, link } = makeStill()
    await still.refreshWithStill()
    const before = thumbnails(link).length
    still.shown(true)
    still.shown(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(thumbnails(link)).toHaveLength(before + 1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(thumbnails(link)).toHaveLength(before + 2)
    still.shown(false)
    still.shown(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(thumbnails(link)).toHaveLength(before + 2)
  })

  it('takes only a picture’s data address', () => {
    expect(isImageAddress(jpeg)).toBe(true)
    expect(isImageAddress('https://hermes.example.com/x.jpg')).toBe(false)
    expect(isImageAddress('data:text/html;base64,PGI+')).toBe(false)
  })

  it('uses the demo’s drawn desktop as its still', () => {
    const screen = new BotScreen('atlas', { gatewayId: 'gw', link: () => null, makeSocket: socketFactory(), isDemo: true })
    const still = new ScreenStill(screen, () => null)
    expect(still.offersHandoff).toBe(true)
    expect(still.still).toBe(screen.demoImage)
  })
})
