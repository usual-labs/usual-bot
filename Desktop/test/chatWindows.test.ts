import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ownWindowOf, ownWindowSizes, placedBeside, savedChats } from '../src/chatWindows.js'

const screens = [{ x: 0, y: 0, width: 1440, height: 900 }]
const bounds = { x: 100, y: 80, width: 620, height: 760 }

test('a chat is the same one whichever message its address names', () => {
  assert.deepEqual(ownWindowOf('http://127.0.0.1:5000/g/one/c/forge?row=12'), { kind: 'chat', path: '/g/one/c/forge' })
  assert.deepEqual(ownWindowOf('/g/one/c/forge/profile/allowed'), { kind: 'chat', path: '/g/one/c/forge' })
  assert.deepEqual(ownWindowOf('/g/one/r/launch'), { kind: 'chat', path: '/g/one/r/launch' })
  assert.equal(ownWindowOf('/settings/general'), null)
  assert.equal(ownWindowOf('http://'), null)
})

test('a Bot’s computer and its browser have windows of their own beside its chat’s', () => {
  assert.deepEqual(ownWindowOf('http://127.0.0.1:5000/g/one/c/forge/computer'), { kind: 'computer', path: '/g/one/c/forge/computer' })
  assert.deepEqual(ownWindowOf('/g/one/c/forge/browser'), { kind: 'browser', path: '/g/one/c/forge/browser' })
  // A path in it stays one part of the address.
  assert.deepEqual(ownWindowOf('http://127.0.0.1:5000/g/one/c/forge/tab/file%3A%3A%2Fwork%2Fa%20b.md'), { kind: 'tab', path: '/g/one/c/forge/tab/file%3A%3A%2Fwork%2Fa%20b.md' })
  assert.deepEqual(ownWindowOf('/g/one/r/launch/tab/space'), { kind: 'tab', path: '/g/one/r/launch/tab/space' })
  // A Bot may be called that.
  assert.deepEqual(ownWindowOf('/g/one/c/computer'), { kind: 'chat', path: '/g/one/c/computer' })
})

test('a window opens beside the one it came from, and all of it on that screen', () => {
  const { opens } = ownWindowSizes.computer
  const area = { x: 0, y: 25, width: 1440, height: 875 }
  assert.deepEqual(placedBeside({ x: 100, y: 80, width: 900, height: 700 }, opens, area), { x: 160, y: 140, width: 1000, height: 680 })
  // From a window that fills the screen, and a window bigger than it.
  assert.deepEqual(placedBeside({ x: 600, y: 400, width: 840, height: 500 }, opens, area), { x: 440, y: 220, width: 1000, height: 680 })
  assert.deepEqual(placedBeside({ ...area }, ownWindowSizes.browser.opens, area), { x: 0, y: 25, width: 1440, height: 875 })
  // On the screen to the left.
  assert.equal(placedBeside({ x: -1900, y: 25, width: 800, height: 600 }, opens, { x: -1920, y: 25, width: 1920, height: 1055 }).x, -1840)
})

test('chats in windows of their own come back where they were', () => {
  assert.deepEqual(savedChats([{ path: '/g/one/c/forge', bounds }], screens), [{ kind: 'chat', path: '/g/one/c/forge', bounds }])
  assert.deepEqual(savedChats([{ path: '/g/one/c/forge/computer', bounds }], screens), [{ kind: 'computer', path: '/g/one/c/forge/computer', bounds }])
  // A screen unplugged since: macOS places it.
  assert.deepEqual(savedChats([{ path: '/g/one/c/forge', bounds: { ...bounds, x: 5000 } }], screens), [{ kind: 'chat', path: '/g/one/c/forge', bounds: undefined }])
})

test('what isn’t a chat’s address, or is there twice, is left out', () => {
  const saved = [{ path: '/settings', bounds }, null, { path: '/g/one/c/forge', bounds }, { path: '/g/one/c/forge/profile', bounds }]
  assert.deepEqual(savedChats(saved, screens).map(({ path }) => path), ['/g/one/c/forge'])
  assert.deepEqual(savedChats('forge', screens), [])
  // Another site's address is only ever a chat's path on the app's own page.
  assert.deepEqual(savedChats([{ path: 'https://evil.example/g/one/c/x', bounds }], screens).map(({ path }) => path), ['/g/one/c/x'])
})
