import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { nearestStep, zoomedIn, zoomedOut, zoomSteps } from '../src/zoom.js'

describe('zoom', () => {
  it('steps in and out, and stops at the ends', () => {
    assert.equal(zoomedIn(1), 1.1)
    assert.equal(zoomedOut(1), 0.9)
    assert.equal(zoomedIn(zoomSteps.at(-1)!), zoomSteps.at(-1))
    assert.equal(zoomedOut(zoomSteps[0]), zoomSteps[0])
  })

  it('lands a saved level on a step', () => {
    assert.equal(nearestStep(1.12), 1.1)
    assert.equal(nearestStep(9), 2)
    assert.equal(nearestStep(Number.NaN), 1)
    assert.equal(zoomedIn(1.04), 1.1)
  })
})
