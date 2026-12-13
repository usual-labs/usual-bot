/**
 * A new gateway's name, and Hermes Cloud machines on the server: added with a pass from the Hermes
 * that lists them, and their pass renewed through it, against a stubbed gateway.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addCloudMachine, newGatewayName, passProvider } from '../../server/cloud'
import { GatewaySession } from '../../server/gateway'
import { StateStore } from '../../server/state'

let dir: string
let store: StateStore
let requests: Array<{ url: URL; init?: RequestInit }>
const sessions = new Map<string, GatewaySession>()
const session = (id: string): GatewaySession => {
  let found = sessions.get(id)
  if (!found) sessions.set(id, (found = new GatewaySession(store, id, session)))
  return found
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'usualbot-cloud-'))
  store = new StateStore(dir)
  sessions.clear()
  await store.update((state) => {
    state.gateways.push({
      id: 'home',
      name: 'Hermes',
      address: 'http://100.101.102.103:9119',
      tokens: { accessToken: 'home-access', refreshToken: 'r', expiresAt: 4_000_000_000, provider: 'basic', userId: 'me' }
    })
  })
  requests = []
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(dir, { recursive: true, force: true })
})

function gateway(answer: (url: URL, init?: RequestInit) => Response) {
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    requests.push({ url, init })
    return answer(url, init)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const machine = { machine: 'studio', account: 'acct', name: 'Studio' }
/** The home's `/api/cloud/machines`, listing Studio under the account `acct`. */
const listing = (dashboardUrl = 'https://studio.hermes.example.com') =>
  json({ accounts: [{ account: { id: 'acct' }, machines: [{ id: 'studio', name: 'Studio', status: 'RUNNING', dashboardUrl }] }] })
/** The home answering its list and passes. */
const home = (pass: () => Response, list = () => listing()) =>
  gateway((url) => (url.pathname === '/api/cloud/machines' ? list() : url.pathname === '/api/cloud/agents/studio/token' ? pass() : json({}, 404)))

describe('a new gateway’s name', () => {
  it('is Hermes, then Hermes 2, then the next free number', () => {
    expect(newGatewayName([])).toBe('Hermes')
    expect(newGatewayName([{ name: 'Hermes' }])).toBe('Hermes 2')
    expect(newGatewayName([{ name: 'Hermes' }, { name: 'Hermes 2' }])).toBe('Hermes 3')
    expect(newGatewayName([{ name: 'Work' }])).toBe('Hermes')
  })
})

describe('adding a Hermes Cloud machine', () => {
  it('asks the home for a pass and keeps it, with the machine’s link to the home', async () => {
    home(() => json({ accessToken: 'pass-1', expiresIn: 300 }))
    const added = await addCloudMachine(store, session('home'), machine)
    const pass = requests.find((request) => request.url.pathname === '/api/cloud/agents/studio/token')!
    expect(pass.url.searchParams.get('account')).toBe('acct')
    expect(pass.init?.headers).toBeInstanceOf(Headers)
    expect((pass.init?.headers as Headers).get('authorization')).toBe('Bearer home-access')
    expect(added).toMatchObject({ name: 'Studio', address: 'https://studio.hermes.example.com', cloud: { home: 'home', machine: 'studio', account: 'acct' } })
    expect(added.tokens).toMatchObject({ accessToken: 'pass-1', provider: passProvider, refreshToken: '' })
  })

  it('takes the machine’s address from the home’s list, never from the page', async () => {
    home(() => json({ accessToken: 'pass-1', expiresIn: 300 }))
    const added = await addCloudMachine(store, session('home'), { ...machine, address: 'https://elsewhere.example.com' } as typeof machine)
    expect(added.address).toBe('https://studio.hermes.example.com')
  })

  it('asks for no pass for a machine the home doesn’t list, or lists without a Webapp', async () => {
    home(() => json({ accessToken: 'pass-1', expiresIn: 300 }))
    await expect(addCloudMachine(store, session('home'), { ...machine, machine: 'night-shift' })).rejects.toMatchObject({ code: 'unknown_machine' })
    home(() => json({ accessToken: 'pass-1', expiresIn: 300 }), () => listing(''))
    await expect(addCloudMachine(store, session('home'), machine)).rejects.toMatchObject({ code: 'unknown_machine' })
    expect(requests.some((request) => request.url.pathname.endsWith('/token'))).toBe(false)
  })

  it('keeps to the deployer’s USUALBOT_ALLOWED_GATEWAYS, before asking for a pass', async () => {
    home(() => json({ accessToken: 'pass-1', expiresIn: 300 }))
    await expect(addCloudMachine(store, session('home'), machine, ['100.101.102.103:9119'])).rejects.toMatchObject({ code: 'not_allowed' })
    expect(requests.some((request) => request.url.pathname.endsWith('/token'))).toBe(false)
    expect(await addCloudMachine(store, session('home'), machine, ['studio.hermes.example.com'])).toMatchObject({ address: 'https://studio.hermes.example.com' })
  })

  it('counts against the two-gateway limit', async () => {
    await store.update((state) => {
      state.gateways.push({ id: 'other', name: 'Hermes 2', address: 'http://100.101.102.104:9119' })
    })
    home(() => json({ accessToken: 'pass-1', expiresIn: 300 }))
    await expect(addCloudMachine(store, session('home'), machine)).rejects.toMatchObject({ code: 'too_many' })
  })
})

describe('renewing a machine’s pass', () => {
  async function addExpired() {
    home(() => json({ accessToken: 'pass-1', expiresIn: 1 }))
    const added = await addCloudMachine(store, session('home'), machine)
    requests = []
    return added.id
  }

  it('asks the home again, naming the pass that ran out as rejected', async () => {
    const id = await addExpired()
    gateway(() => json({ accessToken: 'pass-2', expiresIn: 300 }))
    expect(await session(id).accessToken()).toBe('pass-2')
    expect(JSON.parse(String(requests[0].init?.body))).toEqual({ rejectedToken: 'pass-1' })
    expect(requests[0].url.pathname).toBe('/api/cloud/agents/studio/token')
  })

  it('ends the machine’s sign-in when the home says it’s signed out of Nous', async () => {
    const id = await addExpired()
    gateway(() => json({ detail: { code: 'portal_signin_required' } }, 409))
    await expect(session(id).accessToken()).rejects.toMatchObject({ code: 'sign_in_required' })
    expect((await store.read()).gateways.find((item) => item.id === id)?.tokens).toBeUndefined()
  })

  it('keeps the sign-in when the home can’t be reached, to try again', async () => {
    const id = await addExpired()
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    await expect(session(id).accessToken()).rejects.toMatchObject({ code: 'unreachable' })
    expect((await store.read()).gateways.find((item) => item.id === id)?.tokens?.accessToken).toBe('pass-1')
  })
})
