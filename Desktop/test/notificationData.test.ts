import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { notificationFrom } from '../src/notificationData.js'

const plain = { title: 'Forge', body: 'Done.', tag: 'gw/forge', silent: false, data: { chat: 'forge' } }
const icon = 'data:image/png;base64,iVBORw0KGgo='

describe('the page’s notification', () => {
  it('is taken with its subtitle, picture, buttons and field', () => {
    const full = { ...plain, subtitle: 'Launch', icon, actions: [{ action: 'allow', title: 'Allow Once' }], reply: 'Message' }
    assert.deepEqual(notificationFrom(full), full)
    assert.deepEqual(notificationFrom(plain), plain)
  })

  it('leaves out what isn’t one, and a picture from anywhere else', () => {
    assert.equal(notificationFrom({ title: 'Forge' }), null)
    assert.deepEqual(notificationFrom({ ...plain, subtitle: '', icon: 'https://hermes.example.com/a.png', actions: [{ action: 'allow' }, 4, null], reply: 7 }), plain)
    assert.deepEqual(notificationFrom({ ...plain, icon: `data:image/png;base64,${'A'.repeat(500_000)}` }), plain)
  })
})
