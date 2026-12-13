/** Usual Bot Desktop's guard (server/desktop.ts) and the state file's Keychain hook (server/state.ts). */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { carriesSecret, cookieValue, isDesktop } from '../../server/desktop'
import { type StateCodec, StateStore } from '../../server/state'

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
