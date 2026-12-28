import assert from 'node:assert/strict'
import { test } from 'node:test'
import { graphicsCap, graphicsChoice } from '../src/graphics.js'

test('a settings file from before, or with something else in it, leaves Chromium’s own allowance', () => {
  for (const saved of [undefined, null, 'off', 256]) assert.equal(graphicsCap(graphicsChoice(saved)), null)
})

test('each choice below Normal allows less than the one before', () => {
  const [less, least] = [graphicsCap(graphicsChoice('less'))!, graphicsCap(graphicsChoice('least'))!]
  assert.ok(less > least && least > 0)
})
