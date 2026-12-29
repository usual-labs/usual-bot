import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { destinationOf, isOwn, navigationOf, permits } from '../src/policy.js'

const origin = 'http://127.0.0.1:49152'

describe('where windows go', () => {
  it('keeps the app’s own page, and files it made, in the app', () => {
    assert.equal(isOwn(`${origin}/g/demo-work/c/tutor`, origin), true)
    assert.equal(isOwn(`blob:${origin}/0f1e2d3c`, origin), true)
    assert.equal(destinationOf(`${origin}/g/demo-work/c/tutor`, origin), 'appWindow')
    assert.equal(navigationOf(`${origin}/settings`, origin), 'stay')
  })

  it('never takes another port, host or scheme for its own', () => {
    assert.equal(isOwn('http://127.0.0.1:8080/', origin), false)
    assert.equal(isOwn('http://localhost:49152/', origin), false)
    assert.equal(isOwn('https://127.0.0.1:49152/', origin), false)
    assert.equal(isOwn('blob:http://127.0.0.1:8080/0f1e', origin), false)
    assert.equal(isOwn('not a url', origin), false)
  })

  it('sends other sites to the browser, and refuses the rest', () => {
    assert.equal(destinationOf('https://hermes.example.com/settings', origin), 'external')
    assert.equal(destinationOf('mailto:someone@example.com', origin), 'external')
    assert.equal(navigationOf('https://hermes.example.com/', origin), 'external')
    assert.equal(destinationOf('about:blank', origin), 'refuse')
    assert.equal(destinationOf('', origin), 'refuse')
    assert.equal(destinationOf('file:///etc/passwd', origin), 'refuse')
    assert.equal(destinationOf('javascript:alert(1)', origin), 'refuse')
    assert.equal(navigationOf('file:///Users/', origin), 'refuse')
  })
})

describe('what the page may use', () => {
  it('grants the microphone, notifications and the screen to its own page only', () => {
    assert.equal(permits('media', `${origin}/`, origin), true)
    assert.equal(permits('notifications', `${origin}/g/x`, origin), true)
    assert.equal(permits('display-capture', `${origin}/`, origin), true)
    assert.equal(permits('media', 'https://hermes.example.com/', origin), false)
    assert.equal(permits('geolocation', `${origin}/`, origin), false)
    assert.equal(permits('openExternal', `${origin}/`, origin), false)
  })
})
