/** The person's own key for scoring replies (server/scoring.ts): checked before it's kept, never sent back, and only to its service. */
import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { describe, expect, it, vi } from 'vitest'
import { GatewayError } from '../../server/gateway'
import type { SavedState, State } from '../../server/savedState'
import { removeKey, saveKey, savedKeys, score, syncKeys } from '../../server/scoring'
import { testRequest } from '../../shared/scoring'

const request = { state: { person_asked: 'Hi', assistant_replied: 'Hello.' }, questions: { one: { type: 'choice', instructions: 'Which?', criteria: { s0: 'Hello.' } } } }

function server(answer: () => Response | Promise<Response>, state: State = { version: 1, gateways: [] }) {
  const store: SavedState = { read: async () => state, update: async (change) => change(state) }
  const ask = vi.fn(async (_url: unknown, _init?: RequestInit) => answer())
  const app = new Hono()
    .get('/', async (c) => c.json(await savedKeys(store)))
    .put('/:service/key', async (c) => c.json(await saveKey(store, c.req.param('service'), (await c.req.json<{ key?: unknown }>()).key, ask as typeof fetch)))
    .delete('/:service/key', async (c) => c.json(await removeKey(store, c.req.param('service'))))
    .post('/:service', async (c) => c.json(await score(store, c.req.param('service'), await c.req.json(), ask as typeof fetch)))
  app.onError((error, c) => (error instanceof GatewayError ? c.json({ error: error.code, message: error.message }, error.status as ContentfulStatusCode) : c.text(String(error), 500)))
  const send = (method: string, path: string, body?: unknown) => app.request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  return { ask, state, send }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('a key', () => {
  it('is kept once it has scored something, and never handed back', async () => {
    const { ask, state, send } = server(() => json({ answers: { live: { noul: 1 } } }))
    const saved = await send('PUT', '/vercel/key', { key: ' vck_made-up-key\n' })
    expect(await saved.json()).toEqual({ vercel: true, openrouter: false })
    expect(state.scoringKeys).toEqual({ vercel: 'vck_made-up-key' })
    expect(ask.mock.calls[0][0]).toBe('https://ai-gateway.vercel.sh/typesafe/v1/systemone')
    expect(JSON.parse(String(ask.mock.calls[0][1]?.body))).toMatchObject({ ...testRequest, providerOptions: { gateway: { zeroDataRetention: true } } })
    expect(ask.mock.calls[0][1]).toMatchObject({ headers: { authorization: 'Bearer vck_made-up-key' }, redirect: 'error' })
    expect(await (await send('GET', '/')).text()).not.toContain('vck_')
    expect(await (await send('DELETE', '/vercel/key')).json()).toEqual({ vercel: false, openrouter: false })
    expect(state.scoringKeys).toEqual({})
  })

  it('isn’t kept when it’s refused, or when it isn’t one', async () => {
    const { ask, state, send } = server(() => json({ error: { message: 'no' } }, 401))
    const refused = await send('PUT', '/openrouter/key', { key: 'sk-or-made-up' })
    expect([refused.status, ((await refused.json()) as { error: string }).error]).toEqual([401, 'key_refused'])
    for (const key of ['', 'two words here', 'line\nbreak-key', 7]) expect((await send('PUT', '/vercel/key', { key })).status).toBe(400)
    expect((await send('PUT', '/elsewhere/key', { key: 'sk-or-made-up' })).status).toBe(404)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(state.scoringKeys).toBeUndefined()
  })
})

describe('a key that’s right, on an account that can’t score', () => {
  const said = async (service: string, error: object, status: number, answer = status) => {
    const { state, send } = server(() => json({ error }, answer))
    const response = await send('PUT', `/${service}/key`, { key: 'made-up-key' })
    expect(state.scoringKeys).toBeUndefined()
    const body = (await response.json()) as { error: string; message: string }
    return [response.status, body.error, body.message]
  }

  it('isn’t kept, and says what the account needs', async () => {
    expect(await said('vercel', { type: 'permission_denied', message: 'Zero Data Retention (ZDR) requires a paid account.' }, 403)).toEqual([403, 'not_allowed', expect.stringContaining('paid plan')])
    expect(await said('vercel', { type: 'customer_verification_required' }, 403)).toEqual([403, 'not_allowed', expect.stringContaining('payment card')])
    expect(await said('openrouter', { code: 403 }, 403)).toEqual([403, 'not_allowed', expect.stringContaining('limits')])
    expect(await said('openrouter', { code: 402 }, 402)).toEqual([402, 'no_credit', expect.stringContaining('out of credit')])
    expect(await said('vercel', { type: 'no_zdr_providers_available' }, 400)).toEqual([404, 'no_model', expect.stringContaining('doesn’t offer')])
  })

  it('is told from a problem inside an answer that says it went well', async () => {
    expect((await said('openrouter', { code: 402, message: 'x' }, 402, 200)).slice(0, 2)).toEqual([402, 'no_credit'])
  })
})

describe('scoring', () => {
  const state = (): State => ({ version: 1, gateways: [], scoringKeys: { vercel: 'vck_made-up-key', openrouter: 'sk-or-made-up' } })

  it('asks the service chosen, with its own key, that nothing be kept', async () => {
    const { ask, send } = server(() => json({ id: 'x', answers: { one: { probabilities: { s0: 1 } } }, usage: {} }), state())
    expect(await (await send('POST', '/vercel', request)).json()).toEqual({ answers: { one: { probabilities: { s0: 1 } } } })
    await send('POST', '/openrouter', request)
    const [vercel, openrouter] = ask.mock.calls.map(([url, init]) => ({ url, key: (init?.headers as Record<string, string>).authorization, body: JSON.parse(String(init?.body)) }))
    expect(vercel).toMatchObject({ url: 'https://ai-gateway.vercel.sh/typesafe/v1/systemone', key: 'Bearer vck_made-up-key', body: { ...request, providerOptions: { gateway: { zeroDataRetention: true } } } })
    expect(openrouter).toMatchObject({ url: 'https://openrouter.ai/api/v1/decisions', key: 'Bearer sk-or-made-up', body: { ...request, provider: { zdr: true } } })
  })

  it('says what to do when it can’t', async () => {
    const said = async (answer: () => Response | Promise<Response>, saved = state()) => {
      const response = await server(answer, saved).send('POST', '/vercel', request)
      return [response.status, ((await response.json()) as { error: string }).error]
    }
    expect(await said(() => json({}), { version: 1, gateways: [] })).toEqual([401, 'no_key'])
    expect(await said(() => json({}, 402))).toEqual([402, 'no_credit'])
    expect(await said(() => json({}, 429))).toEqual([429, 'busy'])
    expect(await said(() => json({}, 422))).toEqual([502, 'failed'])
    expect(await said(() => json({}, 503))).toEqual([502, 'down'])
    expect(await said(() => json({ odd: true }))).toEqual([502, 'down'])
    expect(await said(() => Promise.reject(new Error('offline')))).toEqual([502, 'unreachable'])
    expect(await said(() => Promise.reject(new DOMException('slow', 'TimeoutError')))).toEqual([502, 'down'])
  })

  it('takes only a request it can pass on', async () => {
    const { ask, send } = server(() => json({}), state())
    expect((await send('POST', '/vercel', { state: {} })).status).toBe(400)
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('keys synced through the gateway', () => {
  type Shared = Record<string, { at: number; value: string | null }>
  const sync = async (state: State, shared: Shared, joining: boolean) => {
    const store: SavedState = { read: async () => state, update: async (change) => change(state) }
    const sent: Shared[] = []
    const gateway = {
      fetch: async (path: string, init?: RequestInit) => {
        expect(path).toBe('/api/plugins/usual-bot/synced/shades/secrets')
        if (init?.method === 'PUT') sent.push((JSON.parse(String(init.body)) as { secrets: Shared }).secrets)
        return json(shared)
      }
    }
    return { saved: await syncKeys(store, gateway, joining), sent }
  }
  const at = expect.any(Number)
  const mine = (times?: State['scoringKeyTimes']): State => ({ version: 1, gateways: [], scoringKeys: { vercel: 'vck_mine-here' }, scoringKeyTimes: times })

  it('go up from the first device, and come down to one that joins', async () => {
    const first = mine()
    expect((await sync(first, {}, true)).sent).toEqual([{ vercel: { at, value: 'vck_mine-here' } }])
    const empty: State = { version: 1, gateways: [] }
    const { saved, sent } = await sync(empty, { vercel: { at: 5, value: 'vck_shared-one' } }, true)
    expect([saved, sent]).toEqual([{ vercel: true, openrouter: false }, []])
    expect(empty).toMatchObject({ scoringKeys: { vercel: 'vck_shared-one' }, scoringKeyTimes: { vercel: 5 } })
  })

  it('are the gateway’s as a device joins, even when its own is newer', async () => {
    const state = mine({ vercel: 900 })
    expect((await sync(state, { vercel: { at: 5, value: 'vck_shared-one' } }, true)).sent).toEqual([])
    expect(state.scoringKeys).toEqual({ vercel: 'vck_shared-one' })
  })

  it('aren’t taken from a device that joins after one was removed', async () => {
    const state = mine()
    const { sent } = await sync(state, { vercel: { at: 7, value: null } }, true)
    expect(sent).toEqual([{ vercel: { at, value: 'vck_mine-here' } }])
  })

  it('go everywhere once they’re removed, and the newest change wins', async () => {
    const state = mine({ vercel: 5 })
    expect((await sync(state, { vercel: { at: 7, value: null } }, false)).saved.vercel).toBe(false)
    expect(state.scoringKeys).toEqual({})
    const removedHere: State = { version: 1, gateways: [], scoringKeyTimes: { vercel: 9 } }
    expect((await sync(removedHere, { vercel: { at: 7, value: 'vck_shared-one' } }, false)).sent).toEqual([{ vercel: { at: 9, value: null } }])
  })

  it('stay as they are when the gateway doesn’t answer', async () => {
    const state = mine({ vercel: 5 })
    const store: SavedState = { read: async () => state, update: async (change) => change(state) }
    await expect(syncKeys(store, { fetch: async () => json({}, 500) }, true)).rejects.toThrow('couldn’t sync')
    expect(state.scoringKeys).toEqual({ vercel: 'vck_mine-here' })
  })
})
