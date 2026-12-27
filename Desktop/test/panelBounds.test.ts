import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { panelBounds, panelSize } from '../src/mac/panelBounds.js'

const area = { x: 0, y: 30, width: 2560, height: 1410 }

describe('the panel’s window', () => {
  it('grows with the zoom, so the card isn’t cut off', () => {
    assert.deepEqual(panelSize(276, 1, 1_000), { width: 720, height: 276 })
    assert.deepEqual(panelSize(276, 1.1, 1_000), { width: 792, height: 304 })
    assert.deepEqual(panelSize(276, 0.9, 1_000), { width: 648, height: 249 })
  })

  it('stops at a tall card’s most, and at the bottom of the screen', () => {
    assert.equal(panelSize(2_000, 1, 1_000).height, 680)
    assert.equal(panelSize(2_000, 2, 1_000).height, 1_000)
    assert.equal(panelSize(0, 1, 1_000).height, 80)
  })

  it('stays centred at every zoom, a little above the middle', () => {
    for (const zoom of [0.67, 1, 1.1, 2]) {
      const { x, y, width } = panelBounds(276, zoom, area)
      assert.ok(Math.abs(x + width / 2 - 1_280) <= 1)
      assert.equal(y, 256)
    }
  })
})
