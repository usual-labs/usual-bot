import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { lightsPosition, titleBarRoom } from '../src/titleBar.js'
import { zoomSteps } from '../src/zoom.js'

describe('the traffic lights', () => {
  it('sit where they always have at 100%', () => {
    assert.deepEqual(lightsPosition(1), { x: 20, y: 20 })
    assert.deepEqual(titleBarRoom(1), { left: 90, top: 38 })
  })

  it('stay on the top row’s centre at every step', () => {
    for (const zoom of zoomSteps) {
      const centre = lightsPosition(zoom).y + 7
      assert.ok(Math.abs(centre - 27 * zoom) <= 0.5, `${zoom}: lights at ${centre}, row at ${27 * zoom}`)
    }
  })

  it('tell the page the room they take, in its pixels', () => {
    assert.deepEqual(lightsPosition(0.67), { x: 20, y: 11 })
    assert.deepEqual(titleBarRoom(0.67), { left: 135, top: 44 })
    assert.deepEqual(lightsPosition(2), { x: 20, y: 47 })
    assert.deepEqual(titleBarRoom(2), { left: 45, top: 33 })
  })
})
