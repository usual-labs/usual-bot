/**
 * Asks a decision model about a reply (shared/scoring.ts). The page loads nothing from other sites (its
 * Content-Security-Policy), and the key stays with the sign-ins (`SavedState`), so this server asks. The
 * iPhone app asks with the same code, and no server (`Mobile/src/phone/api.ts`).
 */
import { GatewayError } from './gateway.js'
import { isScoringService, type ScoringAnswers, type ScoringKeys, type ScoringRequest, type ScoringService, scoringServices, testRequest } from '../shared/scoring.js'
import type { SavedState, State } from './savedState.js'

interface Service {
  name: string
  asks: string
  /** The model, and that nothing we send is kept: only endpoints that promise so may answer. */
  body: object
}

const services: Record<ScoringService, Service> = {
  vercel: {
    name: 'Vercel AI Gateway',
    asks: 'https://ai-gateway.vercel.sh/typesafe/v1/systemone',
    body: { model: 'typesafe-ai/jev-1.16.0', providerOptions: { gateway: { zeroDataRetention: true } } }
  },
  openrouter: {
    name: 'OpenRouter',
    asks: 'https://openrouter.ai/api/v1/decisions',
    body: { model: 'typesafe/jev-1.16', provider: { zdr: true } }
  }
}

const longestRequest = 400_000

export async function savedKeys(state: SavedState): Promise<ScoringKeys> {
  const { scoringKeys } = await state.read()
  return { vercel: !!scoringKeys?.vercel, openrouter: !!scoringKeys?.openrouter }
}

/**
 * Keeps a key once it has scored something. Asking the service about the key isn't enough: a good one can
 * belong to an account that has no credit, or may not use the model.
 */
export async function saveKey(state: SavedState, service: string, typed: unknown, ask: typeof fetch = fetch): Promise<ScoringKeys> {
  if (!isScoringService(service)) throw noService()
  const key = typeof typed === 'string' ? typed.trim() : ''
  if (!isKey(key)) throw new GatewayError(400, 'bad_key', 'That isn’t a key. Paste the whole key and nothing else.')
  await answersFrom(service, key, testRequest, ask)
  await state.update((saved) => {
    saved.scoringKeys = { ...saved.scoringKeys, [service]: key }
    stamp(saved, service)
  })
  return savedKeys(state)
}

export async function removeKey(state: SavedState, service: string): Promise<ScoringKeys> {
  if (!isScoringService(service)) throw noService()
  await state.update((saved) => {
    if (!saved.scoringKeys?.[service]) return
    delete saved.scoringKeys[service]
    stamp(saved, service)
  })
  return savedKeys(state)
}

// A key goes in a header, which takes no spaces or line breaks.
const isKey = (key: unknown): key is string => typeof key === 'string' && /^[\x21-\x7e]{8,500}$/.test(key)

/** Later than the change before it, whatever this device's clock says. */
function stamp(saved: State, service: ScoringService, after = 0) {
  saved.scoringKeyTimes = { ...saved.scoringKeyTimes, [service]: Math.max(Date.now(), (saved.scoringKeyTimes?.[service] ?? 0) + 1, after + 1) }
}

/** Keys as the gateway's plugin keeps them: `value` is `null` for one that was removed. */
type SharedKeys = Partial<Record<ScoringService, { at: number; value: string | null }>>

const sharedKeysPath = '/api/plugins/usual-bot/synced/shades/secrets'

/**
 * Makes this device's keys and the gateway's the same, for someone who syncs Shade long replies: the newest
 * change to each wins. `joining`: this device has just begun to, so the gateway's key counts, and one it lacks is
 * this device's to give. It happens here so the page never holds a key. None is tried first: another device did.
 */
export async function syncKeys(state: SavedState, gateway: { fetch(path: string, init?: RequestInit): Promise<Response> }, joining: boolean): Promise<ScoringKeys> {
  const shared = await sharedKeys(gateway)
  const newer = await state.update((saved) => mergeKeys(saved, shared, joining))
  if (Object.keys(newer).length) await sharedKeys(gateway, newer)
  return savedKeys(state)
}

async function sharedKeys(gateway: Parameters<typeof syncKeys>[1], newer?: SharedKeys): Promise<SharedKeys> {
  const answer = await gateway.fetch(sharedKeysPath, newer && { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secrets: newer }) })
  const said = answer.ok ? ((await answer.json().catch(() => null)) as SharedKeys | null) : null
  if (!said || typeof said !== 'object') throw new GatewayError(502, 'not_synced', 'Your gateway couldn’t sync the API key.')
  return said
}

/** Takes what's newer there into `saved`, and answers what's newer here. */
function mergeKeys(saved: State, shared: SharedKeys, joining: boolean): SharedKeys {
  const newer: SharedKeys = {}
  for (const { value: service } of scoringServices) {
    const mine = saved.scoringKeys?.[service] ?? null
    const at = saved.scoringKeyTimes?.[service] ?? 0
    const there = shared[service]
    const theirs = isKey(there?.value) ? there.value : null
    if (there && (joining ? theirs !== null || mine === null : there.at > at)) {
      if (theirs !== null) saved.scoringKeys = { ...saved.scoringKeys, [service]: theirs }
      else delete saved.scoringKeys?.[service]
      saved.scoringKeyTimes = { ...saved.scoringKeyTimes, [service]: there.at }
    } else if (there ? joining || at > there.at : mine !== null) {
      if (joining || !at) stamp(saved, service, there?.at)
      newer[service] = { at: saved.scoringKeyTimes![service]!, value: mine }
    }
  }
  return newer
}

/** Asks `service` what the page sends, and hands back only the answers. */
export async function score(state: SavedState, service: string, sent: unknown, ask: typeof fetch = fetch): Promise<{ answers: ScoringAnswers }> {
  if (!isScoringService(service)) throw noService()
  const key = (await state.read()).scoringKeys?.[service]
  if (!key) throw new GatewayError(401, 'no_key', `Add a key for ${services[service].name}.`)
  const request = sent as Partial<ScoringRequest> | null
  if (!request?.state || !request.questions || JSON.stringify(request).length > longestRequest) throw new GatewayError(400, 'bad_request', 'That can’t be scored.')
  return { answers: await answersFrom(service, key, { state: request.state, questions: request.questions }, ask) }
}

interface Trouble {
  status: 401 | 402 | 403 | 404 | 429 | 502
  /** What `ReplyShades` goes by to try again soon, later or not at all. */
  error: 'key_refused' | 'no_credit' | 'not_allowed' | 'no_model' | 'busy' | 'unreachable' | 'down' | 'failed'
  message: string
}

async function answersFrom(service: ScoringService, key: string, request: ScoringRequest, ask: typeof fetch): Promise<ScoringAnswers> {
  const { asks, body } = services[service]
  const signal = AbortSignal.timeout(20_000)
  let answer: Response
  try {
    answer = await ask(asks, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, ...request }),
      // The key never follows a redirect somewhere else.
      redirect: 'error',
      signal
    })
  } catch (error) {
    // iPhone's `fetch` doesn't say in its error that it was the time.
    throw failure(troubleOf(service, signal.aborted || (error as Error | null)?.name === 'TimeoutError' ? 504 : 0))
  }
  const said = (await answer.json().catch(() => null)) as { answers?: ScoringAnswers; error?: ServiceError } | null
  if (answer.ok && said?.answers && typeof said.answers === 'object') return said.answers
  // OpenRouter can answer 200 with what went wrong inside.
  const status = answer.ok ? (typeof said?.error?.code === 'number' ? said.error.code : 502) : answer.status
  throw failure(troubleOf(service, status, said?.error))
}

interface ServiceError {
  code?: unknown
  type?: unknown
  message?: unknown
}

/** What to do about it, in our words: a service's own could repeat what it was sent. */
function troubleOf(service: ScoringService, status: number, error?: ServiceError): Trouble {
  const { name } = services[service]
  if (status === 401) return { status: 401, error: 'key_refused', message: `${name} refused this key. Check it, or make a new one.` }
  if (status === 402) return { status: 402, error: 'no_credit', message: `Your ${name} account is out of credit. Add some, then try again.` }
  if (status === 403) return { status: 403, error: 'not_allowed', message: notAllowed(name, error) }
  if (status === 404 || error?.type === 'no_zdr_providers_available') return { status: 404, error: 'no_model', message: `${name} doesn’t offer the model that scores replies right now.` }
  if (status === 429) return { status: 429, error: 'busy', message: `${name} is busy.` }
  if (status === 0) return { status: 502, error: 'unreachable', message: `Couldn’t reach ${name}. Check your internet connection.` }
  if (status === 408 || status >= 500) return { status: 502, error: 'down', message: `${name} has a problem right now.` }
  return { status: 502, error: 'failed', message: `${name} couldn’t score this (error ${status}).` }
}

/** The key is right, and the account isn't ready. Vercel's two reasons are in its documentation. */
function notAllowed(name: string, error?: ServiceError): string {
  if (error?.type === 'customer_verification_required') return `The key is right, but ${name} wants a payment card on your account. Add one, then try again.`
  if (/zero data retention/i.test(String(error?.message))) return `The key is right, but ${name} only promises not to keep your replies on a paid plan or with credit you bought. Get either, then try again.`
  return `${name} won’t let this key score replies. Check the key’s limits and your account.`
}

const noService = () => new GatewayError(404, 'no_service', 'No such service.')
const failure = ({ status, error, message }: Trouble) => new GatewayError(status, error, message)
