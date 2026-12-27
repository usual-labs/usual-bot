import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { launchFrom } from '../src/env.js'
import { notificationFrom } from '../src/notificationData.js'

describe('launchFrom', () => {
  it('reads the demo, hidden and data switches', () => {
    assert.deepEqual(launchFrom({}), { demo: false, hidden: false, painting: false, dataDir: null, page: null })
    assert.deepEqual(launchFrom({ USUALBOT_DEMO: '1', USUALBOT_DESKTOP_HIDDEN: '1', USUALBOT_DESKTOP_DATA: ' /tmp/x ' }), { demo: true, hidden: true, painting: false, dataDir: '/tmp/x', page: null })
    assert.deepEqual(launchFrom({ USUALBOT_DESKTOP_HIDDEN: 'painting' }), { demo: false, hidden: true, painting: true, dataDir: null, page: null })
    assert.equal(launchFrom({ USUALBOT_DEMO: 'true' }).demo, false)
    assert.equal(launchFrom({ USUALBOT_DESKTOP_PAGE: 'http://127.0.0.1:5173/' }).page, 'http://127.0.0.1:5173')
    assert.equal(launchFrom({ USUALBOT_DESKTOP_PAGE: 'https://hermes.example.com' }).page, null)
  })
})

describe('notificationFrom', () => {
  it('takes the page’s notification and copies its data', () => {
    const data = { gateway: 'g', chat: 'c' }
    const note = notificationFrom({ title: 'Tutor', body: 'Done', tag: 'g/c', silent: true, data })
    assert.deepEqual(note, { title: 'Tutor', body: 'Done', tag: 'g/c', silent: true, data })
    assert.notEqual(note?.data, data)
  })

  it('refuses what isn’t one', () => {
    assert.equal(notificationFrom(null), null)
    assert.equal(notificationFrom({ title: 1, body: '', tag: '' }), null)
    assert.equal(notificationFrom({ title: 'x'.repeat(500), body: '', tag: 't' })?.title.length, 200)
  })
})
