/** Usual Bot Desktop's guard (server/desktop.ts) and the state file's Keychain hook (server/state.ts). */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { carriesSecret, cookieValue, isDesktop } from '../../server/desktop'
import { createApp } from '../../server/app'
import { CodecError, type StateCodec, StateLocked, StateStore } from '../../server/state'

describe('carriesSecret', () => {
  const secret = 'a'.repeat(64)

  it('takes only this launch’s secret, in its cookie', () => {
    expect(carriesSecret(`usualbot_desktop=${secret}`, secret)).toBe(true)
    expect(carriesSecret(`theme=dark; usualbot_desktop=${secret}; other=1`, secret)).toBe(true)
    expect(carriesSecret(`usualbot_desktop=${'b'.repeat(64)}`, secret)).toBe(false)
    expect(carriesSecret(`usualbot_desktop=${secret}x`, secret)).toBe(false)
    expect(carriesSecret(`not_usualbot_desktop=${secret}`, secret)).toBe(false)
    expect(carriesSecret(undefined, secret)).toBe(false)
    expect(carriesSecret('', secret)).toBe(false)
  })

  it('refuses everything until the app has given a secret', () => {
    expect(carriesSecret('usualbot_desktop=', null)).toBe(false)
    expect(carriesSecret(`usualbot_desktop=${secret}`, null)).toBe(false)
    expect(carriesSecret(`usualbot_desktop=${secret}`)).toBe(false)
  })

  it('is off outside the app', () => {
    // Tests, like the Docker image, have no Electron parent.
    expect(isDesktop).toBe(false)
  })

  it('reads one cookie out of a header', () => {
    expect(cookieValue('a=1; b=2', 'b')).toBe('2')
    expect(cookieValue('a=1', 'b')).toBeNull()
  })
})

describe('StateStore with a codec', () => {
  let dir: string
  // Stands in for the Keychain: reversible, and plainly not the JSON.
  const codec: StateCodec = {
    seal: async (text) => Buffer.from(text).toString('base64'),
    open: async (text) => Buffer.from(text, 'base64').toString('utf8')
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'usualbot-codec-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('keeps sign-ins sealed on disk and reads them back', async () => {
    const store = new StateStore(dir, codec)
    await store.update((state) => {
      state.gateways.push({ id: 'gw', name: 'Home', address: 'http://100.101.102.103:9119', tokens: { accessToken: 'secret-token', refreshToken: 'r', expiresAt: 1, provider: 'basic', userId: 'me' } })
    })
    const raw = await readFile(join(dir, 'state.json'), 'utf8')
    expect(raw).not.toContain('secret-token')
    expect(JSON.parse(raw)).toHaveProperty('sealed')
    const again = await new StateStore(dir, codec).read()
    expect(again.gateways[0]?.tokens?.accessToken).toBe('secret-token')
  })

  it('reads a plain file from before, and seals it on the next save', async () => {
    await writeFile(join(dir, 'state.json'), JSON.stringify({ version: 1, gateways: [{ id: 'gw', name: 'Home', address: 'http://100.101.102.103:9119' }] }))
    const store = new StateStore(dir, codec)
    expect((await store.read()).gateways).toHaveLength(1)
    await store.update(() => undefined)
    expect(JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'))).toHaveProperty('sealed')
  })

  it('never takes a sealed file for an empty one without the codec', async () => {
    await writeFile(join(dir, 'state.json'), JSON.stringify({ sealed: 'abc' }))
    await expect(new StateStore(dir).read()).rejects.toThrow(/encrypted/)
  })
})

describe('saved sign-ins the Keychain can’t open', () => {
  let dir: string
  const seal = async (text: string) => Buffer.from(text).toString('base64')
  const working: StateCodec = { seal, open: async (text) => Buffer.from(text, 'base64').toString('utf8') }
  const saved = { version: 1, gateways: [{ id: 'gw', name: 'Home', address: 'http://100.101.102.103:9119', tokens: { accessToken: 'secret-token', refreshToken: 'r', expiresAt: 1, provider: 'basic', userId: 'me' } }] }
  const onDisk = () => readFile(join(dir, 'state.json'), 'utf8')
  const request = (store: StateStore, path: string, init: RequestInit = {}) =>
    createApp(store).app.request(path, { ...init, headers: { host: '127.0.0.1:8788', 'sec-fetch-site': 'same-origin' } })

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'usualbot-locked-'))
    await writeFile(join(dir, 'state.json'), JSON.stringify({ sealed: await seal(JSON.stringify(saved)) }))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('waits on an open that macOS is still asking about, and asks only once for every request', async () => {
    let answer: (text: string) => void = () => undefined
    let asked = 0
    const store = new StateStore(dir, {
      seal,
      open: (text) => {
        asked += 1
        return new Promise((resolve) => (answer = () => resolve(Buffer.from(text, 'base64').toString('utf8'))))
      }
    })
    let done = 0
    const reads = [store.read(), store.locked(), store.read()].map((read) => read.then(() => (done += 1)))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(done).toBe(0)
    expect(asked).toBe(1)
    answer('')
    await Promise.all(reads)
    expect((await store.read()).gateways[0]?.tokens?.accessToken).toBe('secret-token')
    expect(asked).toBe(1)
  })

  it('after Deny, says so, writes nothing, never asks again, and a later Allow still opens it', async () => {
    const before = await onDisk()
    let asked = 0
    const store = new StateStore(dir, {
      seal: () => Promise.reject(new CodecError('denied', 'no key')),
      open: () => {
        asked += 1
        return Promise.reject(new CodecError('denied', 'no key'))
      }
    })
    expect(await store.locked()).toBe('denied')
    await expect(store.read()).rejects.toBeInstanceOf(StateLocked)
    await expect(store.update((state) => state.gateways.splice(0))).rejects.toBeInstanceOf(StateLocked)
    const app = await (await request(store, '/api/app')).json()
    expect(app).toMatchObject({ locked: 'denied', gateways: [] })
    expect((await request(store, '/api/gateways/gw/shared')).status).toBe(423)
    expect(asked).toBe(1)
    expect(await onDisk()).toBe(before)

    // Sign In Without Saving: works for this launch, and the file stays as it was.
    expect((await request(store, '/api/saved-sign-ins/start-over', { method: 'POST' })).status).toBe(200)
    await store.update((state) => {
      state.gateways.push({ id: 'new', name: 'New', address: 'http://100.101.102.103:9120' })
    })
    expect((await store.read()).gateways.map((gateway) => gateway.id)).toEqual(['new'])
    expect(await onDisk()).toBe(before)
    expect(await readdir(dir)).toEqual(['state.json'])

    // The next launch, where the person chooses Allow.
    expect((await new StateStore(dir, working).read()).gateways[0]?.tokens?.accessToken).toBe('secret-token')
  })

  it('a value that doesn’t open is kept aside when the person signs in again', async () => {
    const before = await onDisk()
    const store = new StateStore(dir, { seal, open: () => Promise.reject(new CodecError('unreadable', 'bad value')) })
    expect(await store.locked()).toBe('unreadable')
    expect(await onDisk()).toBe(before)
    await store.startOver()
    await store.update((state) => {
      state.gateways.push({ id: 'new', name: 'New', address: 'http://100.101.102.103:9120' })
    })
    const files = await readdir(dir)
    const kept = files.find((name) => name.startsWith('state.unreadable-'))
    expect(kept).toBeDefined()
    expect(await readFile(join(dir, kept!), 'utf8')).toBe(before)
    expect((await new StateStore(dir, working).read()).gateways.map((gateway) => gateway.id)).toEqual(['new'])
  })

  it('takes a value that opens to something that isn’t the file, or a damaged file, as unreadable', async () => {
    expect(await new StateStore(dir, { seal, open: async () => 'not json' }).locked()).toBe('unreadable')
    await writeFile(join(dir, 'state.json'), '{"sealed": "abc')
    expect(await new StateStore(dir, working).locked()).toBe('unreadable')
  })

  it('refuses a fresh start while the sign-ins are open', async () => {
    const store = new StateStore(dir, working)
    expect((await request(store, '/api/saved-sign-ins/start-over', { method: 'POST' })).status).toBe(409)
    expect((await store.read()).gateways).toHaveLength(1)
  })
})
