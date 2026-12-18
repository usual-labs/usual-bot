/**
 * The server's sign-in to a gateway, against a stubbed gateway: the password flow without a browser,
 * and a browser sign-in finished by pasting where it ended.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GatewaySession } from '../../server/gateway'
import { StateStore } from '../../server/state'

const tokens = { access_token: 'access', refresh_token: 'refresh', expires_at: 4_000_000_000, provider: 'basic', user_id: 'me' }

let dir: string
let store: StateStore
let requests: Array<{ url: URL; init?: RequestInit }>

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'usualbot-signin-'))
  store = new StateStore(dir)
  await store.update((state) => {
    state.gateways.push({ id: 'gw', name: 'Home', address: 'http://100.101.102.103:9119' })
  })
  requests = []
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(dir, { recursive: true, force: true })
})

/** A gateway that answers each path with `answer`, keeping what it was asked. */
function gateway(answer: (url: URL, init?: RequestInit) => Response) {
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    requests.push({ url, init })
    return answer(url, init)
  })
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const savedTokens = async () => (await store.read()).gateways[0].tokens

describe('signing in with a password', () => {
  it('asks the gateway not to send the start to its public host, and keeps the tokens', async () => {
    let state = ''
    gateway((url) => {
      if (url.pathname === '/auth/native/authorize') {
        state = url.searchParams.get('state') ?? ''
        return new Response(null, { status: 302, headers: { 'set-cookie': 'hermes_session_pkce_x=1; Path=/; HttpOnly' } })
      }
      if (url.pathname === '/auth/password-login') return json({ next: `http://127.0.0.1:53682/callback?code=abc&state=${state}` })
      if (url.pathname === '/auth/native/token') return json(tokens)
      return json({}, 404)
    })
    await new GatewaySession(store, 'gw').signInWithPassword('basic', 'me', 'secret')
    expect(requests[0].url.searchParams.get('public_host_hop')).toBe('1')
    expect(requests[1].init?.headers).toMatchObject({ cookie: 'hermes_session_pkce_x=1' })
    expect(JSON.parse(String(requests[2].init?.body))).toMatchObject({ code: 'abc' })
    expect(await savedTokens()).toMatchObject({ accessToken: 'access' })
  })
})

describe('finishing a browser sign-in', () => {
  it('leaves the gateway’s own redirect to its public host alone', async () => {
    gateway(() => json({}, 404))
    const page = new URL(await new GatewaySession(store, 'gw').startBrowserSignIn('oidc'))
    expect(page.searchParams.has('public_host_hop')).toBe(false)
  })

  it('keeps the sign-in waiting after a wrong paste, so the right address still works', async () => {
    gateway((url) => (url.pathname === '/auth/native/token' ? json(tokens) : json({}, 404)))
    const session = new GatewaySession(store, 'gw')
    const state = new URL(await session.startBrowserSignIn('oidc')).searchParams.get('state')
    await expect(session.finishBrowserSignIn('not an address')).rejects.toMatchObject({ code: 'bad_callback' })
    await expect(session.finishBrowserSignIn('http://127.0.0.1:53682/callback?code=abc&state=someone-else')).rejects.toMatchObject({ code: 'bad_callback' })
    expect(requests.filter((request) => request.url.pathname === '/auth/native/token')).toHaveLength(0)
    await session.finishBrowserSignIn(`http://127.0.0.1:53682/callback?code=abc&state=${state}`)
    expect(await savedTokens()).toMatchObject({ accessToken: 'access' })
  })

  it('uses a sign-in up once the gateway was asked for its tokens', async () => {
    gateway(() => json({ detail: 'expired' }, 400))
    const session = new GatewaySession(store, 'gw')
    const state = new URL(await session.startBrowserSignIn('oidc')).searchParams.get('state')
    const pasted = `http://127.0.0.1:53682/callback?code=abc&state=${state}`
    await expect(session.finishBrowserSignIn(pasted)).rejects.toMatchObject({ code: 'gateway_refused' })
    await expect(session.finishBrowserSignIn(pasted)).rejects.toMatchObject({ code: 'no_sign_in' })
  })
})
