/**
 * Asks a decision model about a reply (shared/scoring.ts). The page loads nothing from other sites (its
 * Content-Security-Policy), and the key stays with the sign-ins (`StateStore`), so this server asks.
 */
import type { Context } from 'hono'
import { isScoringService, type ScoringAnswers, type ScoringKeys, type ScoringRequest, type ScoringService } from '../shared/scoring.js'
import type { SavedState } from './savedState.js'

interface Service {
  name: string
  asks: string
  /** Costs nothing, and refuses a key that doesn't work. */
  checks: string
  /** The model, and that nothing we send is kept: only endpoints that promise so may answer. */
  body: object
}

const services: Record<ScoringService, Service> = {
  vercel: {
    name: 'Vercel AI Gateway',
    asks: 'https://ai-gateway.vercel.sh/typesafe/v1/systemone',
    checks: 'https://ai-gateway.vercel.sh/v1/credits',
    body: { model: 'typesafe-ai/jev-1.16.0', providerOptions: { gateway: { zeroDataRetention: true } } }
  },
  openrouter: {
    name: 'OpenRouter',
    asks: 'https://openrouter.ai/api/v1/decisions',
    checks: 'https://openrouter.ai/api/v1/key',
    body: { model: 'typesafe/jev-1.16', provider: { zdr: true } }
  }
}

const longestRequest = 400_000

export async function savedKeys(state: SavedState): Promise<ScoringKeys> {
  const { scoringKeys } = await state.read()
  return { vercel: !!scoringKeys?.vercel, openrouter: !!scoringKeys?.openrouter }
}

/** Keeps a key once its service takes it. */
export async function saveKey(c: Context, state: SavedState, ask: typeof fetch = fetch): Promise<Response> {
  const service = c.req.param('service')
  if (!isScoringService(service)) return noService(c)
  const body = await c.req.json<{ key?: unknown }>().catch(() => null)
  const key = typeof body?.key === 'string' ? body.key.trim() : ''
  // A key goes in a header, which takes no spaces or line breaks.
  if (!/^[\x21-\x7e]{8,500}$/.test(key)) return c.json({ error: 'bad_key', message: 'That isn’t a key. Paste the whole key and nothing else.' }, 400)
  const answer = await asked(services[service].checks, key, undefined, ask)
  if (!answer?.ok) return failed(c, service, answer)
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
  const answer = await asked(services[service].asks, key, JSON.stringify({ ...services[service].body, state: request.state, questions: request.questions }), ask)
  if (!answer?.ok) return failed(c, service, answer)
  const answers = ((await answer.json().catch(() => null)) as { answers?: ScoringAnswers } | null)?.answers
  if (!answers || typeof answers !== 'object') return failed(c, service, null)
  return c.json({ answers })
}

async function asked(address: string, key: string, body: string | undefined, ask: typeof fetch): Promise<Response | null> {
  try {
    return await ask(address, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body,
      // The key never follows a redirect somewhere else.
      redirect: 'error',
      signal: AbortSignal.timeout(20_000)
    })
  } catch {
    return null
  }
}

const noService = (c: Context) => c.json({ error: 'no_service', message: 'No such service.' }, 404)

/** What to do about it, in our words: a service's own could repeat what it was sent. */
function failed(c: Context, service: ScoringService, answer: Response | null): Response {
  const { name } = services[service]
  const status = answer?.status ?? 0
  if (status === 401 || status === 403) return c.json({ error: 'key_refused', message: `${name} refused this key. Check it, or make a new one.` }, 401)
  if (status === 402) return c.json({ error: 'no_credit', message: `Your ${name} account is out of credit.` }, 402)
  if (status === 429) return c.json({ error: 'busy', message: `${name} is busy. Usual Bot will try again soon.` }, 429)
  if (status === 0) return c.json({ error: 'unreachable', message: `Couldn’t reach ${name}. Check your internet connection.` }, 502)
  return c.json({ error: 'failed', message: `${name} couldn’t score this (error ${status}).` }, 502)
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
