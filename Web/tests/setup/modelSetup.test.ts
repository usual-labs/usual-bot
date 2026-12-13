/** Port of HermesKitTests/ModelSetupTests.swift: the Model page's reads and changes, checking a key before it's saved, and never reading one back. */
import { describe, expect, it } from 'vitest'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import { type ModelKey, ModelSetup, isShownAccount, offeredFreeModel, parseAccounts, parseEndpoints, parseKeys } from '@/model/setup/modelSetup'
import { saveKey } from '@/model/setup/modelSetupChanges'

/** Answers each request with `answer`, and keeps what was sent. */
function scripted(answer: (method: string, path: string) => unknown) {
  const requests: Array<{ method: string; path: string; body: unknown }> = []
  const http = (async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const method = init.method ?? 'GET'
    requests.push({ method, path, body: init.body })
    const reply = answer(method, path)
    if (reply instanceof Error) throw reply
    return reply
  }) as GatewayHTTP
  return { http, requests }
}

const openRouter: ModelKey = { name: 'OPENROUTER_API_KEY', provider: 'openrouter', providerName: 'OpenRouter', isSet: false, page: null }

describe('Models and keys', () => {
  it('reads accounts and shows only what it can sign in to', () => {
    const accounts = parseAccounts({
      providers: [
        { id: 'nous', name: 'Nous Portal', flow: 'device_code', disconnectable: true, status: { logged_in: true, token_preview: '…abcd' } },
        { id: 'spotify', name: 'Spotify', flow: 'pkce', status: { logged_in: false } },
        { id: 'anthropic', name: 'Anthropic Account', flow: 'external', cli_command: 'hermes auth add anthropic', status: { logged_in: false } }
      ]
    })
    expect(accounts.map((account) => account.id)).toEqual(['nous', 'spotify', 'anthropic'])
    expect(accounts[0]).toMatchObject({ isSignedIn: true, canSignOut: true, flow: 'deviceCode' })
    expect(accounts[1].flow).toBe('browser')
    expect(accounts.filter(isShownAccount).map((account) => account.id)).toEqual(['nous', 'spotify'])
  })

  // Hermes 1.0 counts its free trial's anonymous guest as signed in to Nous (`free_tier`).
  it('doesn’t count the free trial as a sign-in', () => {
    const [nous] = parseAccounts({ providers: [{ id: 'nous', name: 'Nous Portal', flow: 'device_code', disconnectable: true, status: { logged_in: true, free_tier: true } }] })
    expect(nous).toMatchObject({ isSignedIn: false, isFreeTrial: true })
    expect(isShownAccount(nous)).toBe(true)
  })

  it('reads each provider’s main key and nothing of its value', () => {
    const keys = parseKeys({
      OPENROUTER_API_KEY: { is_set: true, redacted_value: 'sk-…1234', provider: 'openrouter', provider_label: 'OpenRouter', provider_primary: true, url: 'https://openrouter.ai/keys' },
      OPENROUTER_BASE_URL: { is_set: false, provider: 'openrouter', provider_primary: false, advanced: true },
      TELEGRAM_BOT_TOKEN: { is_set: true, category: 'messaging' },
      GEMINI_API_KEY: { is_set: false, provider: 'gemini', provider_label: 'Google Gemini', provider_primary: true, url: 'javascript:alert(1)' }
    })
    expect(keys.map((key) => key.name)).toEqual(['GEMINI_API_KEY', 'OPENROUTER_API_KEY'])
    expect(keys[1].isSet).toBe(true)
    expect(keys[1].page).toBe('https://openrouter.ai/keys')
    expect(JSON.stringify(keys)).not.toContain('1234')
    // Only web pages open from here.
    expect(keys[0].page).toBeNull()
  })

  it('reads your own servers', () => {
    const endpoints = parseEndpoints({
      endpoints: [{ id: 'studio', name: 'Studio', base_url: 'http://100.101.102.103:1234/v1', model: 'qwen3-32b', is_current: true, api_key_preview: '…9f' }, { id: 'broken' }]
    })
    expect(endpoints.map((endpoint) => endpoint.id)).toEqual(['studio'])
    expect(endpoints[0].isInUse).toBe(true)
  })

  it('offers the free model only once Hermes has claimed it', () => {
    expect(offeredFreeModel({ enabled: true, available: false })).toBeNull()
    expect(offeredFreeModel({ available: true })).toEqual({ model: 'nous/welcome', label: 'Nous · free tier', check: null })
    // A check the service only measures needs nobody.
    expect(offeredFreeModel({ available: true, model: 'nous/x', challenge: { type: 'browser', required: false, url: 'https://hermes.example.com/check' } })?.check).toBeNull()
    expect(offeredFreeModel({ available: true, challenge: { type: 'browser', url: 'https://hermes.example.com/check' } })?.check).toBe('https://hermes.example.com/check')
  })

  it('hides the page on a gateway without the model routes', async () => {
    const { http } = scripted(() => new GatewayHTTPFailure(404, 'Not Found', { detail: 'Not Found' }))
    const setup = new ModelSetup({ http: () => http, rpc: () => null })
    await setup.refresh()
    expect(setup.phase.kind).toBe('unsupported')
  })

  it('doesn’t save a key the provider turns down', async () => {
    const { http, requests } = scripted((_, path) => (path === '/api/providers/validate' ? { ok: false, reachable: true, message: 'That API key was rejected.' } : {}))
    const setup = new ModelSetup({ http: () => http, rpc: () => null })
    expect(await saveKey(setup, 'bad-key', openRouter)).toBe(false)
    expect(setup.problem).toBe('That API key was rejected.')
    expect(requests.map((request) => request.method)).toEqual(['POST'])
  })

  it('checks a key, then saves it, and never reads it back', async () => {
    const { http, requests } = scripted((_, path) => {
      if (path === '/api/providers/validate') return { ok: true, reachable: true, message: '' }
      if (path === '/api/model/info') return { model: 'Hermes-4-405B', provider: 'nous' }
      return {}
    })
    const setup = new ModelSetup({ http: () => http, rpc: () => null })
    expect(await saveKey(setup, '  sk-or-secret \n', openRouter)).toBe(true)
    const calls = requests.map((request) => `${request.method} ${request.path}`)
    expect(calls.slice(0, 2)).toEqual(['POST /api/providers/validate', 'PUT /api/env'])
    expect(calls.some((call) => call.includes('reveal'))).toBe(false)
    expect(requests[1].body).toMatchObject({ key: 'OPENROUTER_API_KEY', value: 'sk-or-secret' })
    // The key went in those two requests' bodies and nowhere else.
    for (const request of requests.slice(2)) {
      expect(request.path).not.toContain('sk-or-secret')
      expect(JSON.stringify(request.body ?? null)).not.toContain('sk-or-secret')
    }
    expect(setup.notice).toBe('Saved the OpenRouter key.')
  })

  it('asks first before a pricier default', async () => {
    const { http } = scripted(() => ({ ok: false, confirm_required: true, confirm_message: 'Opus costs 5× more.' }))
    const setup = new ModelSetup({ http: () => http, rpc: () => null })
    const result = await setup.setDefault({ provider: 'anthropic', providerName: 'Anthropic', model: 'claude-opus-5-5' })
    expect(result).toEqual({ kind: 'needsConfirmation', message: 'Opus costs 5× more.' })
    expect(setup.current).toBeNull()
  })
})
