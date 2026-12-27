import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chatOf, savedChats } from '../src/chatWindows.js'

const screens = [{ x: 0, y: 0, width: 1440, height: 900 }]
const bounds = { x: 100, y: 80, width: 620, height: 760 }

test('a chat is the same one whichever message or screen its address names', () => {
  assert.equal(chatOf('http://127.0.0.1:5000/g/one/c/forge?row=12'), '/g/one/c/forge')
  assert.equal(chatOf('http://127.0.0.1:5000/g/one/c/forge/computer'), '/g/one/c/forge')
  assert.equal(chatOf('/g/one/r/launch'), '/g/one/r/launch')
  assert.equal(chatOf('/settings/general'), null)
  assert.equal(chatOf('http://'), null)
})

test('chats in windows of their own come back where they were', () => {
  assert.deepEqual(savedChats([{ path: '/g/one/c/forge', bounds }], screens), [{ path: '/g/one/c/forge', bounds }])
  // A screen unplugged since: macOS places it.
  assert.deepEqual(savedChats([{ path: '/g/one/c/forge', bounds: { ...bounds, x: 5000 } }], screens), [{ path: '/g/one/c/forge', bounds: undefined }])
})

test('what isn’t a chat’s address, or is there twice, is left out', () => {
  const saved = [{ path: '/settings', bounds }, null, { path: '/g/one/c/forge', bounds }, { path: '/g/one/c/forge/profile', bounds }]
  assert.deepEqual(savedChats(saved, screens).map(({ path }) => path), ['/g/one/c/forge'])
  assert.deepEqual(savedChats('forge', screens), [])
  // Another site's address is only ever a chat's path on the app's own page.
  assert.deepEqual(savedChats([{ path: 'https://evil.example/g/one/c/x', bounds }], screens).map(({ path }) => path), ['/g/one/c/x'])
})
