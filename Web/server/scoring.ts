/**
 * Asks a decision model about a reply (shared/scoring.ts). The page loads nothing from other sites (its
 * Content-Security-Policy), and the key stays with the sign-ins (`StateStore`), so this server asks.
 */
import type { Context } from 'hono'
import { isScoringService, type ScoringAnswers, type ScoringKeys, type ScoringRequest, type ScoringService, testRequest } from '../shared/scoring.js'
import type { SavedState } from './savedState.js'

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
export async function saveKey(c: Context, state: SavedState, ask: typeof fetch = fetch): Promise<Response> {
  const service = c.req.param('service')
  if (!isScoringService(service)) return noService(c)
  const body = await c.req.json<{ key?: unknown }>().catch(() => null)
  const key = typeof body?.key === 'string' ? body.key.trim() : ''
  // A key goes in a header, which takes no spaces or line breaks.
  if (!/^[\x21-\x7e]{8,500}$/.test(key)) return c.json({ error: 'bad_key', message: 'That isn’t a key. Paste the whole key and nothing else.' }, 400)
  const { trouble } = await answersFrom(service, key, testRequest, ask)
  if (trouble) return failed(c, trouble)
  await state.update((saved) => {
    saved.scoringKeys = { ...saved.scoringKeys, [service]: key }
  })
  return c.json(await savedKeys(state))
}

export async function removeKey(c: Context, state: SavedState): Promise<Response> {
  const service = c.req.param('service')
  if (!isScoringService(service)) return noService(c)
  await state.update((saved) => {
    delete saved.scoringKeys?.[service]
  })
  return c.json(await savedKeys(state))
}

/** Asks `:service` what the page sends, and hands back only the answers. */
export async function score(c: Context, state: SavedState, ask: typeof fetch = fetch): Promise<Response> {
  const service = c.req.param('service')
  if (!isScoringService(service)) return noService(c)
  const key = (await state.read()).scoringKeys?.[service]
  if (!key) return c.json({ error: 'no_key', message: `Add a key for ${services[service].name}.` }, 401)
  const text = await c.req.text()
  const request = parsed(text) as Partial<ScoringRequest> | null
  if (text.length > longestRequest || !request?.state || !request.questions) return c.json({ error: 'bad_request', message: 'That can’t be scored.' }, 400)
  const { answers, trouble } = await answersFrom(service, key, { state: request.state, questions: request.questions }, ask)
  return trouble ? failed(c, trouble) : c.json({ answers })
}

interface Trouble {
  status: 401 | 402 | 403 | 404 | 429 | 502
  /** What `ReplyShades` goes by to try again soon, later or not at all. */
  error: 'key_refused' | 'no_credit' | 'not_allowed' | 'no_model' | 'busy' | 'unreachable' | 'down' | 'failed'
  message: string
}

async function answersFrom(service: ScoringService, key: string, request: ScoringRequest, ask: typeof fetch): Promise<{ answers: ScoringAnswers; trouble?: undefined } | { answers?: undefined; trouble: Trouble }> {
  const { asks, body } = services[service]
  let answer: Response
  try {
    answer = await ask(asks, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, ...request }),
      // The key never follows a redirect somewhere else.
      redirect: 'error',
      signal: AbortSignal.timeout(20_000)
    })
  } catch (error) {
    return { trouble: troubleOf(service, (error as Error | null)?.name === 'TimeoutError' ? 504 : 0) }
  }
  const said = (await answer.json().catch(() => null)) as { answers?: ScoringAnswers; error?: ServiceError } | null
  if (answer.ok && said?.answers && typeof said.answers === 'object') return { answers: said.answers }
  // OpenRouter can answer 200 with what went wrong inside.
  const status = answer.ok ? (typeof said?.error?.code === 'number' ? said.error.code : 502) : answer.status
  return { trouble: troubleOf(service, status, said?.error) }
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

const noService = (c: Context) => c.json({ error: 'no_service', message: 'No such service.' }, 404)
const failed = (c: Context, { status, error, message }: Trouble) => c.json({ error, message }, status)

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
