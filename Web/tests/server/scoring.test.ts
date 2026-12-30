/** The person's own key for scoring replies (server/scoring.ts): checked before it's kept, never sent back, and only to its service. */
import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import type { SavedState, State } from '../../server/savedState'
import { removeKey, saveKey, savedKeys, score } from '../../server/scoring'

const request = { state: { person_asked: 'Hi', assistant_replied: 'Hello.' }, questions: { one: { type: 'choice', instructions: 'Which?', criteria: { s0: 'Hello.' } } } }

function server(answer: () => Response | Promise<Response>, state: State = { version: 1, gateways: [] }) {
  const store: SavedState = { read: async () => state, update: async (change) => change(state) }
  const ask = vi.fn(async (_url: unknown, _init?: RequestInit) => answer())
  const app = new Hono()
    .get('/', async (c) => c.json(await savedKeys(store)))
    .put('/:service/key', (c) => saveKey(c, store, ask as typeof fetch))
    .delete('/:service/key', (c) => removeKey(c, store))
    .post('/:service', (c) => score(c, store, ask as typeof fetch))
  const send = (method: string, path: string, body?: unknown) => app.request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  return { ask, state, send }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('a key', () => {
  it('is kept once its service takes it, and never handed back', async () => {
    const { ask, state, send } = server(() => json({ balance: '5' }))
    const saved = await send('PUT', '/vercel/key', { key: ' vck_made-up-key\n' })
    expect(await saved.json()).toEqual({ vercel: true, openrouter: false })
    expect(state.scoringKeys).toEqual({ vercel: 'vck_made-up-key' })
    expect(ask.mock.calls[0][0]).toBe('https://ai-gateway.vercel.sh/v1/credits')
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
    expect(await said(() => json({}, 500))).toEqual([502, 'failed'])
    expect(await said(() => json({ odd: true }))).toEqual([502, 'unreachable'])
    expect(await said(() => Promise.reject(new Error('offline')))).toEqual([502, 'unreachable'])
  })

  it('takes only a request it can pass on', async () => {
    const { ask, send } = server(() => json({}), state())
    expect((await send('POST', '/vercel', { state: {} })).status).toBe(400)
    expect(ask).not.toHaveBeenCalled()
  })
})
