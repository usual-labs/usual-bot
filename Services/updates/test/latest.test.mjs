/** `/v1/latest`, which today's TestFlight apps and web images ask, and what's at no address at all. */
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, it } from 'node:test'
import service from '../src/index.js'

const origin = 'https://updates.example.com'
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const env = { BUNDLE_ID: 'com.example.Bot', BETA_GROUP: 'Testers', ASC_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), ASC_KEY_ID: 'KEY' }

const builds = {
  data: [
    { attributes: { version: '202612290000' }, relationships: { preReleaseVersion: { data: { id: 'v2' } }, buildBetaDetail: { data: { id: 'waiting' } } } },
    { attributes: { version: '202612280000' }, relationships: { preReleaseVersion: { data: { id: 'v1' } }, buildBetaDetail: { data: { id: 'approved' } } } }
  ],
  included: [
    { type: 'preReleaseVersions', id: 'v1', attributes: { version: '0.15.8' } },
    { type: 'preReleaseVersions', id: 'v2', attributes: { version: '0.15.9' } },
    { type: 'buildBetaDetails', id: 'waiting', attributes: { externalBuildState: 'WAITING_FOR_BETA_REVIEW' } },
    { type: 'buildBetaDetails', id: 'approved', attributes: { externalBuildState: 'BETA_APPROVED' } }
  ]
}
const answers = () => ({
  '/v1/apps': { data: [{ id: '2', attributes: { bundleId: 'com.example.Bot.Notifications' } }, { id: '1', attributes: { bundleId: 'com.example.Bot' } }] },
  '/v1/betaGroups': { data: [{ id: 'g', attributes: { name: 'Testers' } }] },
  '/v1/builds': builds,
  '/token': { token: 't' },
  '/v2/usual-labs/usual-bot-web/tags/list': { tags: ['latest', '202612270000', '202612280000'] },
  '/v2/usual-labs/usual-bot-web/manifests/202612280000': { config: { digest: 'c' } },
  '/v2/usual-labs/usual-bot-web/blobs/c': { config: { Labels: { 'org.opencontainers.image.version': '0.15.8' } } }
})

const real = { fetch: globalThis.fetch, caches: globalThis.caches, error: console.error }
let said, asked, kept
beforeEach(() => {
  said = answers()
  asked = 0
  kept = new Map()
  globalThis.fetch = async (url) => {
    asked++
    const answer = said[new URL(url).pathname]
    return answer ? Response.json(answer) : new Response(null, { status: 503 })
  }
  globalThis.caches = { default: { match: async ({ url }) => kept.get(url)?.clone(), put: async ({ url }, answer) => void kept.set(url, answer) } }
  console.error = () => {}
})
afterEach(() => {
  Object.assign(globalThis, { fetch: real.fetch, caches: real.caches })
  console.error = real.error
})

const ask = async (path, init) => {
  const waits = []
  const answer = await service.fetch(new Request(origin + path, init), env, { waitUntil: (wait) => waits.push(wait) })
  await Promise.all(waits)
  return answer
}

describe('the newest build', () => {
  const newest = { version: '0.15.8', build: '202612280000' }

  it('is the newest one approved for testers, and the newest web image', async () => {
    const answer = await ask('/v1/latest')
    assert.deepEqual([answer.status, answer.headers.get('content-type'), answer.headers.get('cache-control')], [200, 'application/json', 'public, max-age=3600'])
    assert.deepEqual(await answer.json(), { app: '1', macos: newest, ios: newest, web: newest })
  })

  it('is asked of Apple once for everyone', async () => {
    await ask('/v1/latest')
    const before = asked
    assert.deepEqual((await (await ask('/v1/latest?who=me')).json()).macos, newest)
    assert.equal(asked, before)
  })

  it('still comes for the apps when the web’s can’t be read', async () => {
    delete said['/token']
    assert.deepEqual(await (await ask('/v1/latest')).json(), { app: '1', macos: newest, ios: newest, web: null })
  })

  it('is asked again soon when Apple doesn’t answer', async () => {
    delete said['/v1/builds']
    const answer = await ask('/v1/latest')
    assert.deepEqual([answer.status, answer.headers.get('cache-control')], [502, 'public, max-age=300'])
  })

  it('is only read', async () => assert.equal((await ask('/v1/latest', { method: 'POST' })).status, 405))
})

it('has nothing anywhere else', async () => {
  for (const path of ['/', '/v1', '/v1/latest/', '/versionsx', '/manifests/list.json']) assert.equal((await ask(path)).status, 404, path)
})
