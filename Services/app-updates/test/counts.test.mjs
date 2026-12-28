/** What the service adds up, what it turns away, and what PostHog gets. */
import assert from 'node:assert/strict'
import { afterEach, describe, it, mock } from 'node:test'
import { countFeatures, sendFeatures } from '../src/features.js'
import service from '../src/index.js'
import { versionsPage } from '../src/versions.js'
import { database } from './database.mjs'

const origin = 'https://updates.example.com'
const noon = Date.parse('2026-12-28T12:00:00Z')
const manifest = (id, at) => ({ manifest: JSON.stringify({ id, createdAt: at, extra: { made: { commit: 'b2', words: `Words of ${id}` } } }) })

function set({ isTooMany = false, key = 'phc_test' } = {}) {
  const files = {
    '/manifests/list.json': [{ platform: 'ios', runtime: 'build-1' }],
    '/manifests/ios/build-1.json': { ...manifest('new', '2026-12-28T09:00:00Z'), past: [{ id: 'old', at: '2026-12-26T09:00:00Z', words: 'Words of old' }] }
  }
  const asked = []
  const env = {
    ASSETS: { fetch: async (url) => (files[url.pathname] ? Response.json(files[url.pathname]) : new Response(null, { status: 404 })) },
    COUNTS: { limit: async ({ key: from }) => (asked.push(from), { success: !isTooMany }) },
    DB: database(),
    POSTHOG_HOST: 'https://posthog.example.com',
    POSTHOG_KEY: key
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
  const post = async (body, now = noon) => (await countFeatures(new Request(`${origin}/count`, { method: 'POST', headers: from, body: typeof body === 'string' ? body : JSON.stringify(body) }), env, now)).status
  const look = async (path = '/versions', now = noon) => (await versionsPage(new Request(origin + path), env, async () => true, now)).text()
  return { env, check, post, look, asked, counts: () => env.DB.rows('counts'), waiting: () => env.DB.rows('waiting') }
}

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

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

describe('what isn’t from an app', () => {
  it('is turned away, and nothing is kept', async () => {
    const { env, post, waiting } = set()
    const day = '2026-12-27'
    const refused = [
      'hello',
      'null',
      '[]',
      { app: 'android', days: [{ day, features: ['call'] }] },
      { app: 'iphone' },
      { app: 'iphone', days: {} },
      { app: 'iphone', days: [] },
      { app: 'iphone', days: [{ day: '2026-12-28', features: ['call'] }] },
      { app: 'iphone', days: [{ day: '2025-12-27', features: ['call'] }] },
      { app: 'iphone', days: [{ day: 'yesterday', features: [] }] },
      { app: 'iphone', days: [{ day, features: 'call' }] },
      { app: 'iphone', days: Array.from({ length: 8 }, () => ({ day, features: [] })) },
      { app: 'iphone', days: [{ day, features: [] }], more: 'x'.repeat(4000) }
    ]
    for (const body of refused) assert.equal(await post(body), 400, JSON.stringify(body).slice(0, 80))
    assert.equal((await countFeatures(new Request(`${origin}/count`), env, noon)).status, 405)
    assert.deepEqual(waiting(), [])
  })

  it('is slowed down by where it comes from, which isn’t kept', async () => {
    const { post, waiting, asked } = set({ isTooMany: true })
    assert.equal(await post({ app: 'iphone', days: [{ day: '2026-12-27', features: ['call'] }] }), 429)
    assert.deepEqual([asked, waiting()], [['100.101.102.103'], []])
  })
})

describe('features', () => {
  const days = [{ day: '2026-12-27', features: ['dictation', 'dictation', 'call', 'something else'] }]

  it('reach PostHog as totals: no app, no time, no address', async () => {
    const { env, post, waiting } = set()
    await post({ app: 'iphone', days })
    await post({ app: 'iphone', days: [{ day: '2026-12-27', features: ['call'] }] })
    assert.deepEqual(waiting().map(({ feature, apps }) => [feature, apps]), [['app', 2], ['call', 2], ['dictation', 1]])
    const sent = []
    globalThis.fetch = async (url, { body, headers }) => {
      sent.push({ url, headers, ...JSON.parse(body) })
      // One more comes in while these are on their way.
      await post({ app: 'iphone', days: [{ day: '2026-12-27', features: ['call'] }] })
      return new Response('{}')
    }
    await service.scheduled({}, env)
    const [{ url, headers, api_key, batch }] = sent
    assert.equal(url, 'https://posthog.example.com/batch/')
    assert.deepEqual(headers, { 'content-type': 'application/json' })
    assert.equal(api_key, 'phc_test')
    const told = batch.map(({ event, timestamp, properties: { distinct_id, ...properties } }) => ({ event, timestamp, properties, isRandom: /^[0-9a-f-]{36}$/.test(distinct_id) }))
    const plain = { $process_person_profile: false, $geoip_disable: true, app: 'iphone' }
    assert.deepEqual(told, [
      { event: 'app_used', timestamp: '2026-12-27T12:00:00Z', properties: { ...plain, apps: 2 }, isRandom: true },
      { event: 'feature_used', timestamp: '2026-12-27T12:00:00Z', properties: { ...plain, apps: 2, feature: 'Calling a Bot' }, isRandom: true },
      { event: 'feature_used', timestamp: '2026-12-27T12:00:00Z', properties: { ...plain, apps: 1, feature: 'Dictation' }, isRandom: true }
    ])
    assert.equal(new Set(batch.map(({ properties }) => properties.distinct_id)).size, 3)
    assert.deepEqual(waiting().map(({ feature, apps }) => [feature, apps]), [['app', 1], ['call', 1]])
  })

  it('wait while PostHog says no, or isn’t set up', async () => {
    const { env, post, waiting } = set()
    await post({ app: 'mac', days })
    globalThis.fetch = async () => new Response('', { status: 503 })
    await sendFeatures(env)
    assert.equal(waiting().length, 3)
    globalThis.fetch = () => assert.fail('no key, so nothing to send')
    await sendFeatures({ ...env, POSTHOG_KEY: undefined })
    assert.equal(waiting().length, 3)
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
