import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { Graphics } from '../src/graphics.js'
import type { DesktopSettings } from '../src/settings.js'

const minute = 60_000
let saved: DesktopSettings
let written: DesktopSettings
const settings = {
  get: () => saved,
  set: (change: Partial<DesktopSettings>) => (saved = { ...saved, ...change }),
  flush: () => (written = saved)
}
beforeEach(() => {
  saved = {}
  written = {}
})

describe('graphics that crash', () => {
  it('are left to Chromium once or twice, and off from the next launch at the third', () => {
    const graphics = new Graphics(settings, '45.8.2')
    assert.deepEqual([0, 1, 2].map((at) => graphics.crashed(at * minute)), [false, false, true])
    assert.equal(written.graphicsOffFor, '45.8.2')
    // This launch goes on as it is.
    assert.equal(graphics.isOff, false)
    assert.equal(new Graphics(settings, '45.8.2').isOff, true)
  })

  it('are forgiven one for each five minutes without another', () => {
    const graphics = new Graphics(settings, '45.8.2')
    for (const at of [0, 6, 12, 18, 24]) assert.equal(graphics.crashed(at * minute), false)
    assert.equal(written.graphicsOffFor, undefined)
  })

  it('get another try with a new Electron, and when asked', () => {
    saved = { graphicsOffFor: '45.8.2', zoom: 1.1 }
    assert.equal(new Graphics(settings, '45.9.0').isOff, false)
    new Graphics(settings, '45.8.2').turnOn()
    assert.equal(new Graphics(settings, '45.8.2').isOff, false)
    assert.equal(written.zoom, 1.1)
  })

  it('say it once', () => {
    const graphics = new Graphics(settings, '45.8.2')
    assert.deepEqual([0, 0, 0, 0, 0].map(() => graphics.crashed(1)).filter(Boolean), [true])
  })
})
