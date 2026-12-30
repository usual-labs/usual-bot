/** What the update service answers, stopping a version, and who may (`src/`). */
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, it } from 'node:test'
import { asBeta, forEveryone, isMadeFrom, promoted } from '../../../Mobile/scripts/offers.mjs'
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
  const phone = async (current, installed, params) => {
    const answer = await service.fetch(new Request(`${origin}/manifest`, { headers: { 'expo-platform': 'ios', 'expo-runtime-version': 'build-1', ...(current && { 'expo-current-update-id': current }), ...(installed && { 'expo-embedded-update-id': installed }), ...(params && { 'expo-extra-params': params }) } }), env, { waitUntil() {} })
    return answer.status === 204 ? null : { id: JSON.parse(await answer.text()).id, signature: answer.headers.get('expo-signature') }
  }
  const press = (id, from = origin) => versionsPage(new Request(`${origin}/versions/stop`, { method: 'POST', headers: { origin: from }, body: new URLSearchParams({ id }) }), env, async () => true)
  const look = async (path = '/versions') => (await versionsPage(new Request(origin + path), env, async () => true)).text()
  const beta = (current) => phone(current, null, 'count="x", channel="beta"')
  return { env, phone, beta, press, look }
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

describe('a beta', () => {
  const next = { id: 'cccc', createdAt: '2026-12-29T09:00:00.000Z', extra: { made: { commit: 'c3c3c3c', words: 'Tried first' } } }
  const nextBack = wayBack(newer, next)
  const everyones = { ...write(newer), back: write(back), past: [] }
  const offer = asBeta(everyones, { ...write(next), back: write(nextBack) })
  const idOf = (answer) => answer?.id ?? null

  it('goes only to a phone that asks for one', async () => {
    const { phone, beta } = set({ published: offer })
    assert.equal(idOf(await beta('bbbb')), 'cccc')
    assert.equal(await beta('cccc'), null)
    assert.equal(await phone('bbbb'), null)
    assert.equal(idOf(await phone('aaaa')), 'bbbb')
    assert.equal(idOf(await phone('aaaa', null, 'channel="other"')), 'bbbb')
  })

  it('stays on a phone that stopped asking, until it’s stopped', async () => {
    const { phone, beta, press } = set({ published: offer })
    assert.equal(await phone('cccc'), null)
    assert.equal((await press('cccc')).status, 303)
    assert.equal(idOf(await phone('cccc')), nextBack.id)
    assert.equal(idOf(await beta('cccc')), nextBack.id)
    // What everyone has goes on as it was.
    assert.equal(await beta('bbbb'), null)
    assert.equal(idOf(await phone('aaaa')), 'bbbb')
  })

  it('is everyone’s once promoted, with its way back, and then no beta', async () => {
    const published = promoted(offer)
    assert.deepEqual([published.manifest, published.beta, published.past.map(({ id }) => id)], [offer.beta.manifest, undefined, ['bbbb']])
    const { phone, press } = set({ published })
    assert.equal(idOf(await phone('bbbb')), 'cccc')
    await press('cccc')
    assert.equal(idOf(await phone('cccc')), nextBack.id)
  })

  it('can be all there is for a build, and gives way to a version for everyone', async () => {
    const only = asBeta(null, write(next))
    const { phone, beta, look } = set({ published: only })
    assert.equal(await phone('aaaa'), null)
    assert.equal(idOf(await beta('aaaa')), 'cccc')
    assert.match(await look(), /Beta<\/p><h2>Tried first/)
    const after = forEveryone(only, write({ ...newer, id: 'dddd' }))
    assert.equal(after.beta, undefined)
    assert.deepEqual(after.past.map(({ id, beta: isBeta }) => [id, isBeta]), [['cccc', true]])
  })

  it('is on the page beside what everyone gets, each with its own Stop', async () => {
    const page = await set({ published: offer }).look()
    assert.match(page, /Beta<\/p><h2>Tried first[\s\S]*Live<\/p><h2>Newer/)
    for (const id of ['bbbb', 'cccc']) assert.match(page, new RegExp(`popovertarget="stop-${id}"`))
    assert.match(page, /<p class="tag ">Beta<\/p>/)
  })

  it('is found by the commit it was made from', () => {
    assert.equal(isMadeFrom(write(next), 'c3c3c3c000'), true)
    for (const commit of ['c3c3c3c with changes', 'c3', undefined]) assert.equal(isMadeFrom(write({ ...next, extra: { made: { commit } } }), 'c3c3c3c000'), false)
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
