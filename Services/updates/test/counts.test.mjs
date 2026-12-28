/** What the service adds up, and the page that shows it. */
import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import service from '../src/index.js'
import { versionsPage } from '../src/versions.js'
import { database } from './database.mjs'

const origin = 'https://updates.example.com'
const noon = Date.parse('2026-12-28T12:00:00Z')
const manifest = (id, at) => ({ manifest: JSON.stringify({ id, createdAt: at, extra: { made: { commit: 'b2', words: `Words of ${id}` } } }) })

function set({ isTooMany = false } = {}) {
  const files = {
    '/manifests/list.json': [{ platform: 'ios', runtime: 'build-1' }],
    '/manifests/ios/build-1.json': { ...manifest('new', '2026-12-28T09:00:00Z'), past: [{ id: 'old', at: '2026-12-26T09:00:00Z', words: 'Words of old' }] }
  }
  const asked = []
  const env = {
    ASSETS: { fetch: async (url) => (files[url.pathname] ? Response.json(files[url.pathname]) : new Response(null, { status: 404 })) },
    COUNTS: { limit: async ({ key: from }) => (asked.push(from), { success: !isTooMany }) },
    DB: database()
  }
  const from = { 'cf-connecting-ip': '100.101.102.103' }
  /** A phone looking for updates. `says` is what it adds to be counted. */
  const check = async (says, now = noon, headers = {}) => {
    const later = []
    mock.timers.enable({ apis: ['Date'], now })
    const answer = await service.fetch(new Request(`${origin}/manifest`, { headers: { ...from, 'expo-platform': 'ios', 'expo-runtime-version': 'build-1', ...(says && { 'expo-extra-params': says }), ...headers } }), env, { waitUntil: (work) => later.push(work) })
    await Promise.all(later)
    mock.timers.reset()
    return answer.status
  }
  const look = async (path = '/versions', now = noon) => (await versionsPage(new Request(origin + path), env, async () => true, now)).text()
  return { env, check, look, asked, counts: () => env.DB.rows('counts') }
}

describe('versions', () => {
  it('are one number for each day and version, from the first check a phone makes that day', async () => {
    const { check, counts } = set()
    for (const says of ['count="new"', 'count="new"', 'count="installed"', undefined, '']) assert.equal(await check(says), 200)
    await check('count="new"', noon + 86_400_000)
    assert.deepEqual(counts(), [
      { day: '2026-12-28', app: 'iphone', version: 'installed', apps: 1, failed: 0 },
      { day: '2026-12-28', app: 'iphone', version: 'new', apps: 2, failed: 0 },
      { day: '2026-12-29', app: 'iphone', version: 'new', apps: 1, failed: 0 }
    ])
  })

  it('count a phone once when it changes over during the day', async () => {
    const { check, counts } = set()
    await check('count="old"')
    await check('count="old"')
    await check('count="new", was="old"')
    assert.deepEqual(counts().map(({ version, apps }) => [version, apps]), [['new', 1], ['old', 1]])
    // More taken away than was ever there.
    await check('was="installed",count="new"')
    assert.deepEqual(counts().map(({ version, apps }) => [version, apps]), [['installed', 0], ['new', 2], ['old', 1]])
  })

  it('that didn’t start are counted apart', async () => {
    const { check, counts } = set()
    await check('count="old", failed="new"')
    await check('failed="new"')
    assert.deepEqual(counts().map(({ version, apps, failed }) => [version, apps, failed]), [['new', 0, 2], ['old', 1, 0]])
  })

  it('nobody published are “other”: no words of a stranger’s are kept', async () => {
    const { check, counts } = set()
    for (const says of ['count="somebody"', 'count="<b>hello</b>"', 'account="new"', 'was="new"', `count="${'x'.repeat(65)}"`]) await check(says)
    assert.deepEqual(counts().map(({ version, apps }) => [version, apps]), [['other', 1]])
  })

  it('never keep a phone from its update', async () => {
    const { env, check, counts, asked } = set({ isTooMany: true })
    assert.equal(await check('count="new"'), 200)
    assert.deepEqual([asked, counts()], [['100.101.102.103'], []])
    const warned = mock.method(console, 'warn', () => {})
    env.COUNTS.limit = async () => Promise.reject(new Error('out of order'))
    assert.equal(await check('count="new"'), 200)
    assert.equal(warned.mock.callCount(), 1)
    warned.mock.restore()
  })
})

describe('the charts', () => {
  it('show who’s on what, by day', async () => {
    const { check, look } = set()
    for (const says of ['count="old"', 'count="new"', 'count="new"', 'count="new", failed="new"']) await check(says)
    const page = await look()
    assert.match(page, /<dd class="">4<small>iPhones<\/small>/)
    assert.match(page, /<dd class="">75%<small>3 iPhones<\/small>/)
    assert.match(page, /<dd class="bad">1<small>iPhone so far<\/small>/)
    assert.match(page, /aria-label="28 Dec: 4 iPhones\. 28 Dec, 09:00: 75%, 26 Dec, 09:00: 25%"/)
    assert.match(page, /aria-label="27 Dec: nothing counted"/)
    assert.equal((await look('/versions?days=30')).match(/<li tabindex="0"/g).length, 30)
  })

  it('say so before anyone is counted', async () => {
    assert.match(await set().look(), /Nothing counted yet/)
  })
})
