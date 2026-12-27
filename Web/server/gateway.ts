import type { SignInProvider } from '../shared/api.js'
import { passProvider, renewPass } from './cloud.js'
import { thisDevice } from './device.js'
import { pkcePair } from './pkce.js'
import type { SavedGateway, SavedState, Tokens } from './savedState.js'

/**
 * Signs in to a gateway and calls it the way the Mac app does (HermesKit Auth/), from the server.
 * The gateway's native sign-in only returns to 127.0.0.1, so with a password the server answers the
 * gateway's login itself and reads the code from its reply; nothing ever listens on that address.
 * Other providers need the browser on the gateway's own page, and the user pastes where it ended.
 *
 * The iPhone trial runs this file as it is, on the phone (Mobile/src/phone/api.ts): it, and what
 * it imports, use nothing of Node's.
 */
export const REDIRECT = 'http://127.0.0.1:53682/callback'
/** Renew a minute before the access token runs out (AuthSession.refreshMargin). */
const REFRESH_MARGIN_SECONDS = 60
/** A browser sign-in's code lives 120 s on the gateway; its pending flow 600 s. */
const PENDING_TTL_MS = 10 * 60_000

export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

/** The code in the address a sign-in ended on, if it's this sign-in's. */
function callbackCode(next: string | undefined, state: string): string {
  let callback: URL
  try {
    callback = new URL(next ?? '')
  } catch {
    throw new GatewayError(400, 'bad_callback', 'That isn’t the address the gateway ended on. Copy the whole address from the browser’s address bar.')
  }
  const code = callback.searchParams.get('code')
  if (!code || callback.searchParams.get('state') !== state) {
    throw new GatewayError(400, 'bad_callback', 'That address doesn’t belong to this sign-in. Copy the address from the sign-in you just started.')
  }
  return code
}

export const signInRequired = () =>
  new GatewayError(401, 'sign_in_required', 'Sign in to this gateway again: its sign-in ended or was revoked.')

export const unknownGateway = () => new GatewayError(404, 'unknown_gateway', thisDevice ? 'That gateway isn’t in Usual Bot any more.' : 'That gateway isn’t on this server any more.')

interface Pending {
  verifier: string
  state: string
  provider: string
  expires: number
}

export class GatewaySession {
  private refreshing: Promise<Tokens> | null = null
  private pending: Pending | null = null

  constructor(
    private readonly store: SavedState,
    readonly id: string,
    /** Another gateway's session, for a Cloud machine whose passes come from it. */
    private readonly other: (id: string) => GatewaySession | null = () => null
  ) {}

  async saved(): Promise<SavedGateway> {
    const gateway = (await this.store.read()).gateways.find((item) => item.id === this.id)
    if (!gateway) throw unknownGateway()
    return gateway
  }

  private async url(path: string) {
    return new URL(path, (await this.saved()).address).toString()
  }

  async providers(): Promise<SignInProvider[]> {
    const response = await this.raw('/api/auth/providers')
    if (!response.ok) return [{ name: 'basic', password: true }]
    const body = (await response.json()) as { providers?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
    const list = Array.isArray(body) ? body : (body.providers ?? [])
    return list.map((item) => ({
      name: String(item.name ?? item.id ?? 'basic'),
      password: Boolean(item.password ?? item.uses_password ?? item.supports_password),
      label: typeof item.label === 'string' ? item.label : typeof item.display_name === 'string' ? item.display_name : undefined
    }))
  }

  /** Username and password: the whole native flow without a browser. */
  async signInWithPassword(provider: string, username: string, password: string) {
    const pair = await pkcePair()
    // `public_host_hop` stops a gateway with `webapp.public_url` sending this start to its public
    // host: the cookie it sets is kept here, not in a browser, so the host it comes from doesn't matter.
    const authorize = await this.raw(this.authorizePath(provider, pair, { public_host_hop: '1' }), { redirect: 'manual' })
    const cookie = authorize.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .filter((pair) => pair?.includes('pkce'))
      .join('; ')
    if (!cookie) throw await this.failure(authorize, 'The gateway didn’t start a sign-in. Check that its Webapp is on and its address is right.')
    const login = await this.raw('/auth/password-login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ provider, username, password, next: '' })
    })
    if (login.status === 401 || login.status === 403) throw new GatewayError(401, 'wrong_password', 'The username or password is wrong.')
    if (login.status === 429) throw new GatewayError(429, 'too_many_tries', 'Too many tries. Wait a minute, then sign in again.')
    if (!login.ok) throw await this.failure(login, 'The gateway turned the sign-in down.')
    const next = ((await login.json()) as { next?: string }).next
    await this.redeem(callbackCode(next, pair.state), pair.verifier)
  }

  /** Other providers: the browser visits the gateway's page; `finishBrowserSignIn` takes where it ended. */
  async startBrowserSignIn(provider: string): Promise<string> {
    const pair = await pkcePair()
    this.pending = { verifier: pair.verifier, state: pair.state, provider, expires: Date.now() + PENDING_TTL_MS }
    return this.url(this.authorizePath(provider, pair))
  }

  async finishBrowserSignIn(pasted: string) {
    const pending = this.pending
    if (!pending || pending.expires < Date.now()) {
      throw new GatewayError(400, 'no_sign_in', 'That sign-in has expired. Start it again.')
    }
    // A wrong paste leaves the sign-in waiting, so the right address can still be pasted.
    const code = callbackCode(pasted, pending.state)
    this.pending = null
    await this.redeem(code, pending.verifier)
  }

  private authorizePath(provider: string, pair: { challenge: string; state: string }, extra: Record<string, string> = {}) {
    const query = new URLSearchParams({
      provider,
      code_challenge: pair.challenge,
      code_challenge_method: 'S256',
      redirect_uri: REDIRECT,
      state: pair.state,
      ...extra
    })
    return `/auth/native/authorize?${query}`
  }

  private async redeem(code: string, verifier: string) {
    const response = await this.raw('/auth/native/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier })
    })
    if (!response.ok) throw await this.failure(response, 'The gateway didn’t accept the sign-in. It may have taken longer than two minutes: start it again.')
    await this.keep(tokensFrom(await response.json()))
  }

  private async keep(tokens: Tokens) {
    await this.store.update((state) => {
      const gateway = state.gateways.find((item) => item.id === this.id)
      if (gateway) gateway.tokens = tokens
    })
  }

  async signOut() {
    await this.store.update((state) => {
      const gateway = state.gateways.find((item) => item.id === this.id)
      if (gateway) delete gateway.tokens
    })
  }

  async accessToken(): Promise<string> {
    const tokens = (await this.saved()).tokens
    if (!tokens) throw signInRequired()
    if (tokens.expiresAt - Date.now() / 1000 > REFRESH_MARGIN_SECONDS) return tokens.accessToken
    return (await this.refresh()).accessToken
  }

  /** Rotates the tokens. Concurrent callers share one request, so a token is never spent twice. */
  refresh(): Promise<Tokens> {
    this.refreshing ??= this.performRefresh().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  private async performRefresh(): Promise<Tokens> {
    const saved = await this.saved()
    const tokens = saved.tokens
    if (!tokens) throw signInRequired()
    if (tokens.provider === passProvider) return this.renewPass(saved, tokens)
    const response = await this.raw('/auth/native/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: tokens.refreshToken, provider: tokens.provider })
    })
    if (response.status === 401) {
      await this.signOut()
      throw signInRequired()
    }
    if (!response.ok) throw await this.failure(response, 'The gateway couldn’t renew this sign-in.')
    const fresh = tokensFrom(await response.json())
    // Saved before anyone uses it, so a restart never replays the spent token.
    await this.keep(fresh)
    return fresh
  }

  /** A Hermes Cloud machine's pass, renewed through the Hermes that listed it. */
  private async renewPass(saved: SavedGateway, tokens: Tokens): Promise<Tokens> {
    let fresh: Tokens
    try {
      fresh = await renewPass(saved, tokens.accessToken, this.other)
    } catch (error) {
      if (error instanceof GatewayError && error.code === 'sign_in_required') await this.signOut()
      throw error
    }
    await this.keep(fresh)
    return fresh
  }

  /** A single-use, 30-second ticket for one of the gateway's sockets. */
  async ticket(): Promise<string> {
    const response = await this.fetch('/api/auth/ws-ticket', { method: 'POST' })
    if (!response.ok) throw await this.failure(response, 'The gateway wouldn’t open a connection.')
    return ((await response.json()) as { ticket: string }).ticket
  }

  async socketURL(path: string, query: URLSearchParams): Promise<string> {
    const url = new URL(await this.url(path))
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    query.forEach((value, key) => url.searchParams.append(key, value))
    return url.toString()
  }

  /** A call with the sign-in attached; a 401 renews it once and tries again when the body allows. */
  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const attempt = async (bearer: string) => {
      const headers = new Headers(init.headers)
      headers.set('authorization', `Bearer ${bearer}`)
      return this.raw(path, { ...init, headers })
    }
    const response = await attempt(await this.accessToken())
    const replayable = init.body === undefined || typeof init.body === 'string' || init.body instanceof ArrayBuffer || init.body instanceof Uint8Array
    if (response.status !== 401 || !replayable) return response
    return attempt((await this.refresh()).accessToken)
  }

  /** No Origin or Sec-Fetch headers, and no cookies but the ones given: to the gateway this is an app, not a web page. */
  async raw(path: string, init: RequestInit & { duplex?: 'half' } = {}): Promise<Response> {
    try {
      return await fetch(await this.url(path), { credentials: 'omit', ...init, ...(init.body instanceof ReadableStream ? { duplex: 'half' } : {}) })
    } catch (error) {
      if (error instanceof GatewayError) throw error
      throw new GatewayError(
        502,
        'unreachable',
        `Couldn’t reach the gateway at ${(await this.saved()).address}. Check that it’s running and that ${thisDevice ? `${thisDevice} can reach it (on a tailnet, Tailscale has to be on)` : 'this server can reach it (on a tailnet, Tailscale has to be on here)'}.`
      )
    }
  }

  private async failure(response: Response, fallback: string): Promise<GatewayError> {
    let detail = ''
    try {
      const body = (await response.json()) as { detail?: unknown; error?: unknown; message?: unknown }
      detail = String(body.detail ?? body.message ?? body.error ?? '')
    } catch {
      // Not JSON.
    }
    return new GatewayError(response.status === 401 ? 401 : 502, 'gateway_refused', detail ? `${fallback} (${detail})` : fallback)
  }
}

function tokensFrom(body: unknown): Tokens {
  const value = body as Record<string, unknown>
  return {
    accessToken: String(value.access_token),
    refreshToken: String(value.refresh_token),
    expiresAt: Number(value.expires_at),
    provider: String(value.provider ?? ''),
    userId: String(value.user_id ?? '')
  }
}
