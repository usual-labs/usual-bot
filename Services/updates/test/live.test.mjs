/** What a Mac that's about to publish starts from: everything phones are offered now, checked (`live.mjs`). */
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, it } from 'node:test'
import { bringLive } from '../live.mjs'
import service from '../src/index.js'

const origin = 'https://updates.example.com'
const [ours, theirs] = [0, 1].map(() => generateKeyPairSync('rsa', { modulusLength: 2048 }))
const nameOf = (text, ext) => `${createHash('sha256').update(text).digest('hex')}.${ext}`
const signed = (manifest, { privateKey } = ours) => {
  const text = JSON.stringify(manifest)
  return { manifest: text, signature: `sig="${sign('sha256', Buffer.from(text), privateKey).toString('base64')}", keyid="main", alg="rsa-v1_5-sha256"` }
}
const screens = (runtimeVersion, createdAt, code, picture = 'a picture') => ({
  id: `${runtimeVersion}-${createdAt}`,
  createdAt,
  runtimeVersion,
  launchAsset: { url: `${origin}/files/${nameOf(code, 'js')}` },
  assets: [{ url: `${origin}/files/${nameOf(picture, 'png')}` }]
})

const real = globalThis.fetch
const made = []
afterEach(() => {
  globalThis.fetch = real
  for (const path of made.splice(0)) rmSync(path, { recursive: true, force: true })
})

/** The service with these answers and files, and another Mac's empty checkout. */
function place(answers, files = ['old code', 'new code', 'other code', 'a picture']) {
  const assets = new Map([
    ['/manifests/list.json', JSON.stringify(answers.map((_, i) => ({ platform: 'ios', runtime: `at-${i}` })))],
    ...answers.map((answer, i) => [`/manifests/ios/at-${i}.json`, JSON.stringify(answer)]),
    ...files.flatMap((text) => ['js', 'png'].map((ext) => [`/files/${nameOf(text, ext)}`, text]))
  ])
  const env = { ASSETS: { fetch: async (url) => (assets.has(url.pathname) ? new Response(assets.get(url.pathname)) : new Response(null, { status: 404 })) } }
  const asked = []
  globalThis.fetch = async (url) => {
    asked.push(new URL(url).pathname)
    return url.includes('/files/') ? env.ASSETS.fetch(new URL(url)) : service.fetch(new Request(url), env, { waitUntil() {} })
  }
  const work = mkdtempSync(join(tmpdir(), 'usual-bot-live-'))
  made.push(work)
  const folder = join(work, 'public')
  return { assets, asked, folder, bring: () => bringLive({ origin, certificate: ours.publicKey, folder }) }
}

const older = screens('aaaa', '2026-12-28T09:00:00.000Z', 'old code')
const newer = screens('aaaa', '2026-12-29T09:00:00.000Z', 'new code')
const other = screens('bbbb', '2026-12-27T09:00:00.000Z', 'other code')

it('brings every native build’s screens, the ones to go back to as well', async () => {
  const answers = [{ ...signed(newer), back: signed(older), past: [{ id: older.id, at: older.createdAt, words: 'Older' }] }, { ...signed(other), past: [] }]
  const { folder, bring } = place(answers)
  const live = await bring()
  assert.deepEqual([...live], [['aaaa', answers[0]], ['bbbb', answers[1]]])
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'manifests/ios/aaaa.json'), 'utf8')), answers[0])
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'manifests/list.json'), 'utf8')), [{ platform: 'ios', runtime: 'aaaa' }, { platform: 'ios', runtime: 'bbbb' }])
  assert.deepEqual(readdirSync(join(folder, 'files')).sort(), [nameOf('old code', 'js'), nameOf('new code', 'js'), nameOf('other code', 'js'), nameOf('a picture', 'png')].sort())
  assert.match(readFileSync(join(folder, '_headers'), 'utf8'), /immutable/)
})

it('brings a beta too, also where there’s nothing else, and refuses one that isn’t ours', async () => {
  const beta = { ...signed(newer), back: signed(older) }
  const both = { ...signed(older), beta: signed(newer), past: [] }
  const { folder, bring } = place([{ beta, past: [] }, { ...both, ...signed(other), beta: signed({ ...other, id: 'x', createdAt: newer.createdAt }) }])
  assert.deepEqual([...(await bring()).keys()], ['aaaa', 'bbbb'])
  assert.equal(readdirSync(join(folder, 'files')).length, 4)
  await assert.rejects(place([{ ...both, beta: signed(newer, theirs) }]).bring, /Nothing was changed/)
})

it('starts from what’s promoted while parts of Cloudflare still say it’s a beta', async () => {
  const { bring } = place([])
  const answers = [{ ...signed(older), beta: signed(newer), past: [] }, { ...signed(newer), past: [] }]
  let asks = 0
  const files = globalThis.fetch
  globalThis.fetch = async (url) => (url.endsWith('/published') ? Response.json([answers[asks++ % 3 === 1 ? 1 : 0]]) : files(url))
  assert.equal((await bring()).get('aaaa').beta, undefined)
})

it('downloads only what isn’t here, and keeps nothing phones aren’t offered', async () => {
  const { asked, folder, bring } = place([{ ...signed(newer), past: [] }])
  mkdirSync(join(folder, 'files'), { recursive: true })
  writeFileSync(join(folder, 'files', nameOf('a picture', 'png')), 'a picture')
  writeFileSync(join(folder, 'files', nameOf('tried here', 'js')), 'tried here')
  await bring()
  assert.deepEqual(asked.filter((path) => path.startsWith('/files/')), [`/files/${nameOf('new code', 'js')}`])
  assert.equal(existsSync(join(folder, 'files', nameOf('tried here', 'js'))), false)
})

it('changes nothing here when something isn’t ours, isn’t whole or doesn’t come', async () => {
  const refused = {
    'another key': [[{ ...signed(newer, theirs), past: [] }]],
    'another key’s way back': [[{ ...signed(newer), back: signed(older, theirs), past: [] }]],
    'words changed after signing': [[{ ...signed(newer), manifest: JSON.stringify({ ...newer, id: 'x' }), past: [] }]],
    'a file that’s gone': [[{ ...signed(newer), past: [] }], ['a picture']],
    'a build named like a place': [[{ ...signed({ ...newer, runtimeVersion: '../../x' }), past: [] }]]
  }
  for (const [why, [answers, files]] of Object.entries(refused)) {
    const { folder, bring } = place(answers, files)
    mkdirSync(folder)
    writeFileSync(join(folder, 'mine'), '')
    await assert.rejects(bring, /Nothing was changed/, why)
    assert.deepEqual(readdirSync(folder), ['mine'], why)
  }
  const { assets, folder, bring } = place([{ ...signed(newer), past: [] }])
  assets.set(`/files/${nameOf('new code', 'js')}`, 'something else')
  await assert.rejects(bring, /isn’t what it should be/)
  assert.equal(existsSync(folder), false)
})

it('is nothing before the first publish, and an error when the service can’t say', async () => {
  const { folder, bring } = place([])
  assert.equal((await bring()).size, 0)
  assert.deepEqual(readdirSync(join(folder, 'files')), [])
  globalThis.fetch = async () => new Response('Not found', { status: 404 })
  await assert.rejects(bring, /didn’t say what phones are offered now \(404\)/)
})

it('is read only', async () => {
  assert.equal((await service.fetch(new Request(`${origin}/published`, { method: 'POST' }), {}, {})).status, 405)
})
