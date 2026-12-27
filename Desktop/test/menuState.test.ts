import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { menuStateFrom, needsRebuild, quietMenu } from '../src/menuState.js'

const said = { on: ['search'], ticked: ['unreadOnly'], labels: { terminal: 'Hide Terminal' }, chats: ['Forge'], notifications: [{ id: '0', label: 'All', ticked: true }, {}, { label: 'Mute', entries: [{ id: '2.0', label: '1 Hour' }] }], zoomsPage: false }

describe('what the page says its menu can do', () => {
  it('is taken as it is when it has the shape asked for', () => {
    assert.deepEqual(menuStateFrom(said), said)
  })

  it('leaves out anything else', () => {
    assert.deepEqual(menuStateFrom('no'), quietMenu)
    assert.deepEqual(menuStateFrom({ on: [1, 'search'], labels: { terminal: 3, details: 'Hide Profile' }, chats: Array(20).fill('Bot'), notifications: [4, { id: 5, label: 'All', off: 'yes' }] }), {
      on: ['search'],
      ticked: [],
      labels: { details: 'Hide Profile' },
      chats: Array(9).fill('Bot'),
      notifications: [{ label: 'All' }],
      zoomsPage: true
    })
  })

  it('is built again only for new words: turning an item on or off changes it in place', () => {
    const state = menuStateFrom(said)
    assert.equal(needsRebuild(state, { ...state, on: [], ticked: [], zoomsPage: true }), false)
    assert.equal(needsRebuild(state, { ...state, chats: ['Atlas'] }), true)
    assert.equal(needsRebuild(state, { ...state, labels: {} }), true)
  })
})
