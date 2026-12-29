/** What the update service answers, stopping a version, and who may (`src/`). */
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, it } from 'node:test'
import { wayBack } from '../../../Mobile/scripts/back.mjs'
import { isLetIn } from '../src/access.js'
import service from '../src/index.js'
import { versionsPage } from '../src/versions.js'
import { database } from './database.mjs'

const origin = 'https://updates.example.com'
const older = { id: 'aaaa', createdAt: '2026-12-27T09:00:00.000Z', extra: { made: { commit: 'a1', words: 'Older' } } }
const newer = { id: 'bbbb', createdAt: '2026-12-28T09:00:00.000Z', extra: { made: { commit: 'b2', words: 'Newer <b>' } } }
const back = wayBack(older, newer)
const write = (manifest) => ({ manifest: JSON.stringify(manifest), signature: `signed ${manifest.id}` })

/** The service with one install published. */
function set({ published = { ...write(newer), back: write(back), past: [{ id: 'aaaa', at: older.createdAt, words: 'Older' }] } } = {}) {
  const files = { '/manifests/ios/build-1.json': published, '/manifests/list.json': [{ platform: 'ios', runtime: 'build-1' }] }
  const DB = database()
  const env = { ASSETS: { fetch: async (url) => (files[url.pathname] ? Response.json(files[url.pathname]) : new Response(null, { status: 404 })) }, DB }
  const phone = async (current, installed) => {
    const answer = await service.fetch(new Request(`${origin}/manifest`, { headers: { 'expo-platform': 'ios', 'expo-runtime-version': 'build-1', ...(current && { 'expo-current-update-id': current }), ...(installed && { 'expo-embedded-update-id': installed }) } }), env, { waitUntil() {} })
    return answer.status === 204 ? null : { id: JSON.parse(await answer.text()).id, signature: answer.headers.get('expo-signature') }
  }
  const press = (id, from = origin) => versionsPage(new Request(`${origin}/versions/stop`, { method: 'POST', headers: { origin: from }, body: new URLSearchParams({ id }) }), env, async () => true)
  const look = async (path = '/versions') => (await versionsPage(new Request(origin + path), env, async () => true)).text()
  return { env, phone, press, look }
}

describe('what a phone gets', () => {
  it('is the newest, unless it has it', async () => {
    const { phone } = set()
    assert.deepEqual(await phone('AAAA'), { id: 'bbbb', signature: 'signed bbbb' })
    assert.equal(await phone('BBBB'), null)
  })

  it('is the version before once the newest is stopped, but not on a phone that never left it', async () => {
    const { phone, press } = set()
    assert.equal((await press('bbbb')).status, 303)
    assert.deepEqual(await phone('bbbb'), { id: back.id, signature: `signed ${back.id}` })
    assert.equal(await phone('aaaa'), null)
    assert.equal(await phone(back.id), null)
  })

  it('is what the app came with when the first update after an install is stopped, but not on a phone that still has it', async () => {
    const first = wayBack({ ...older, id: 'installed' }, newer)
    const { phone, press } = set({ published: { ...write(newer), back: write(first) } })
    assert.deepEqual(await phone('EEEE', 'eeee'), { id: 'bbbb', signature: 'signed bbbb' })
    await press('bbbb')
    assert.deepEqual(await phone('bbbb', 'eeee'), { id: first.id, signature: `signed ${first.id}` })
    assert.equal(await phone('EEEE', 'eeee'), null)
    assert.equal(await phone(first.id, 'eeee'), null)
    // Counted as it was before the update (Mobile/src/versionCount.ts).
    assert.equal(first.extra.returnsTo.ids[0], 'installed')
  })

  it('is nothing when there’s no version to go back to', async () => {
    const { phone, press } = set({ published: write(newer) })
    await press('bbbb')
    assert.equal(await phone('bbbb'), null)
    assert.equal(await phone(), null)
  })
})

describe('the way back', () => {
  it('is newer than what it replaces, so the app takes it', () => {
    assert.ok(Date.parse(back.createdAt) > Date.parse(newer.createdAt))
    assert.deepEqual(back.extra.returnsTo, { ids: ['aaaa'], createdAt: older.createdAt })
  })

  it('still leads to the good version after two stops in a row', () => {
    const next = { id: 'cccc', createdAt: '2026-12-28T10:00:00.000Z', extra: {} }
    const again = wayBack(back, next)
    assert.deepEqual(again.extra.returnsTo, { ids: ['aaaa', back.id], createdAt: older.createdAt })
    assert.equal(again.extra.made.words, 'Older')
  })
})

describe('the page', () => {
  it('asks before it stops, then says it did', async () => {
    const { look, press } = set()
    const before = await look()
    // The form is in the question, which is shut until the button opens it.
    assert.match(before, /<button type="button" class="stop" popovertarget="stop-bbbb">/)
    assert.match(before, /<div popover id="stop-bbbb".*<form method="post".*value="bbbb"/s)
    await press('bbbb')
    const after = await look()
    assert.match(after, /Stopped \d/)
    assert.doesNotMatch(after, /<form|popover/)
  })

  it('writes words as words', async () => {
    assert.match(await set().look(), /Newer &#60;b&#62;/)
  })

  it('stops nothing for another site, an old version or a stranger', async () => {
    const { env, press } = set()
    assert.equal((await press('bbbb', 'https://other.example.com')).status, 403)
    assert.equal((await press('aaaa')).status, 409)
    const stranger = await service.fetch(new Request(`${origin}/versions/stop`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ id: 'bbbb' }) }), env)
    assert.equal(stranger.status, 404)
    assert.equal((await service.fetch(new Request(`${origin}/versions`), env)).status, 404)
    assert.deepEqual(env.DB.rows('stops'), [])
  })
})

describe('who’s let in', () => {
  const env = { ACCESS_TEAM: 'team.example.com', ACCESS_AUD: 'this-page' }
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const keys = async () => [{ kid: 'one', ...publicKey.export({ format: 'jwk' }) }]
  const soon = Date.now() / 1000 + 600
  const good = { iss: 'https://team.example.com', aud: ['this-page'], exp: soon, email: 'someone@example.com' }
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = (body, head = { alg: 'RS256', kid: 'one' }, key = privateKey) => {
    const said = `${part(head)}.${part(body)}`
    return `${said}.${sign('sha256', Buffer.from(said), key).toString('base64url')}`
  }
  const check = (jwt, with_ = env) => isLetIn(new Request(origin, { headers: jwt ? { 'cf-access-jwt-assertion': jwt } : {} }), with_, keys)

  it('is someone Access signed in for this page', async () => assert.equal(await check(token(good)), true))

  it('is nobody else', async () => {
    const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    const refused = {
      'no token': null,
      'not a token': 'a.b',
      'for another page': token({ ...good, aud: ['other'] }),
      'from another team': token({ ...good, iss: 'https://other.example.com' }),
      'out of date': token({ ...good, exp: soon - 1200 }),
      'without an end': token({ ...good, exp: undefined }),
      'from the future': token({ ...good, nbf: soon }),
      'no person': token({ ...good, email: '' }),
      'signed by someone else': token(good, undefined, stranger),
      'an unknown key': token(good, { alg: 'RS256', kid: 'two' }),
      'unsigned': `${part({ alg: 'none', kid: 'one' })}.${part(good)}.`,
      'changed after signing': token(good).replace(/\.[^.]+\./, `.${part({ ...good, email: 'other@example.com' })}.`)
    }
    for (const [why, jwt] of Object.entries(refused)) assert.equal(await check(jwt), false, why)
  })

  it('is nobody until the page is set up', async () => {
    assert.equal(await check(token(good), { ACCESS_TEAM: '', ACCESS_AUD: '' }), false)
    assert.equal(await check(token(good), { ...env, ACCESS_AUD: undefined }), false)
  })
})
