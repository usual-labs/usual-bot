import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { snapshotPart } from '../src/snapshot.js'

describe('a picture of part of the window', () => {
  it('is where the page says at the window’s zoom', () => {
    assert.deepEqual(snapshotPart({ x: 700, y: 88.5, width: 480, height: 288, wide: 480 }, 1.25), { area: { x: 875, y: 111, width: 600, height: 360 }, wide: 480 })
  })

  it('is the whole window without one', () => {
    for (const raw of [undefined, null, {}, { x: 0, y: 0, width: 0, height: 10, wide: 480 }, { x: -1, y: 0, width: 10, height: 10, wide: 480 }, { x: 0, y: 0, width: '10', height: 10, wide: 480 }]) assert.equal(snapshotPart(raw, 1), null)
  })
})
