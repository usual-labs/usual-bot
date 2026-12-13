import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { restoredBounds } from '../src/bounds.js'

const laptop = { x: 0, y: 25, width: 1512, height: 920 }
const external = { x: 1512, y: 0, width: 2560, height: 1415 }

describe('restoredBounds', () => {
  it('puts the window back where it was', () => {
    assert.deepEqual(restoredBounds({ x: 100, y: 80, width: 1000, height: 700 }, [laptop]), { x: 100, y: 80, width: 1000, height: 700 })
  })

  it('forgets a place on a screen that’s gone', () => {
    assert.equal(restoredBounds({ x: 2000, y: 100, width: 1000, height: 700 }, [laptop]), undefined)
    assert.deepEqual(restoredBounds({ x: 2000, y: 100, width: 1000, height: 700 }, [laptop, external])?.x, 2000)
  })

  it('needs the top of the window on screen, to drag it by', () => {
    assert.equal(restoredBounds({ x: 100, y: -500, width: 1000, height: 700 }, [laptop]), undefined)
  })

  it('takes nothing that isn’t a place, and keeps the minimum size', () => {
    assert.equal(restoredBounds(undefined, [laptop]), undefined)
    assert.equal(restoredBounds({ x: '1', y: 2, width: 3, height: 4 }, [laptop]), undefined)
    assert.deepEqual(restoredBounds({ x: 10, y: 30, width: 100, height: 100 }, [laptop]), { x: 10, y: 30, width: 720, height: 480 })
  })
})
