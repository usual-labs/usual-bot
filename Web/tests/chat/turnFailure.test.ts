/** TurnFailureTests.swift's cases: the reason Hermes gives in `message.complete`, the one action, and the transcript around it. */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describe, expect, it } from 'vitest'
import { ThreadState } from '@/model/chat/threadState'
import { failureAction, failureErrorCode, failureHint, failureTitle, hermesPage, roomFailureReason, type TurnFailure } from '@/model/chat/turnFailure'

const now = 1_800_000_000_000

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 's1', payload }) as unknown as GatewayEvent

function failed(surface: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { status: 'error', text: 'Hermes’s account', error: 'raw detail', recoverable: true, error_surface: surface, ...extra }
}

function failureOf(payload: Record<string, unknown>): TurnFailure {
  const state = new ThreadState()
  state.sendLocally('Hello')
  state.apply(event('message.start'))
  state.apply(event('message.complete', payload))
  if (!state.failure) throw new Error('no failure')
  return state.failure
}

const contents = (state: ThreadState) => state.items.map((item) => item.content)

/** A plan's used-up window as Hermes sends it: the billing layer, with a billing block. */
const planBilling = {
  billing: { provider: 'anthropic', provider_label: 'Anthropic', model: 'm', billing_url: 'https://example.com/billing', is_nous: false, message: 'm' },
  failure_reason: 'billing'
}

describe('a failed turn', () => {
  it('offers signing in again when a sign-in ended', () => {
    const failure = failureOf(failed({ layer: 'auth', code: 'auth', retryable: false, provider: 'openai-codex', provider_label: 'OpenAI Codex', auth_kind: 'oauth' }))
    expect(failure.reason).toEqual({ kind: 'signIn', apiKey: false, keyName: null })
    expect(failureAction(failure, now)).toEqual({ kind: 'signInAgain' })
    expect(failureTitle(failure, now)).toBe('The Bot’s sign-in to OpenAI Codex has ended.')
    expect(failure.detail).toBe('raw detail')
    expect(failureErrorCode(failure)).toBe('UB-REPLY-SIGNIN')
  })

  it('offers updating a turned-down key, and names it', () => {
    const failure = failureOf(failed({ layer: 'auth', code: 'auth', retryable: false, provider: 'openrouter', auth_kind: 'api_key', api_key_env: 'OPENROUTER_API_KEY' }))
    expect(failureAction(failure, now)).toEqual({ kind: 'updateKey' })
    expect(failureHint(failure, false)).toBe('Replace OPENROUTER_API_KEY in Hermes on your gateway, then try again.')
    expect(failureHint(failure, true)).toBeNull()
    expect(failureErrorCode(failure)).toBe('UB-REPLY-KEY')
    expect(hermesPage(failure, 'http://100.101.102.103:9119/')).toBe('http://100.101.102.103:9119/#/settings?tab=keys&key=OPENROUTER_API_KEY')
  })

  it('signs in again for a sign-in-only provider when an older gateway leaves out auth_kind', () => {
    const failure = failureOf(failed({ layer: 'auth', code: 'auth', retryable: false, provider: 'nous' }))
    expect(failureAction(failure, now)).toEqual({ kind: 'signInAgain' })
    expect(hermesPage(failure, 'https://hermes.example.com')).toBe('https://hermes.example.com/#/settings?tab=providers')
  })

  it('offers the billing page when Hermes has one, and only a web page', () => {
    const link = failureOf(
      failed(
        { layer: 'billing', code: 'billing', retryable: false },
        { billing: { provider: 'openrouter', provider_label: 'OpenRouter', model: 'x', billing_url: 'https://openrouter.ai/settings/credits', is_nous: false, message: 'm' } }
      )
    )
    expect(failureAction(link, now)).toEqual({ kind: 'openBilling', url: 'https://openrouter.ai/settings/credits' })
    expect(link.provider).toBe('OpenRouter')
    expect(failureAction(failureOf(failed({ layer: 'billing', code: 'billing', retryable: false })), now)).toEqual({ kind: 'switchModel' })
    const script = failureOf(failed({ layer: 'billing', code: 'billing', retryable: false }, { billing: { billing_url: 'javascript:alert(1)' } }))
    expect(failureAction(script, now)).toEqual({ kind: 'switchModel' })
  })

  it('tries again when a limit resets, and not for a monthly window', () => {
    const resets = now + 40 * 60 * 1000
    const failure = failureOf(failed({ layer: 'billing', code: 'usage_window', retryable: true, provider_label: 'Anthropic', resets_at: resets / 1000 }, planBilling))
    expect(failure.reason).toEqual({ kind: 'limit', resetsAt: resets })
    expect(failureAction(failure, now)).toEqual({ kind: 'tryAgainAt', date: resets })
    expect(failureTitle(failure, now)?.startsWith('Anthropic’s limit is used up until')).toBe(true)
    expect(failureAction(failure, resets + 1000)).toEqual({ kind: 'tryAgain' })
    expect(failureAction(failure, resets - 30 * 24 * 3600 * 1000)).toEqual({ kind: 'switchModel' })
    expect(failureErrorCode(failure)).toBe('UB-REPLY-LIMIT')
  })

  it('reads a plan limit’s reset from its usage limit', () => {
    const failure = failureOf(failed({ layer: 'billing', code: 'usage_window', retryable: true, usage_limit: { resets_at_ms: now + 600_000, suggestions: [] } }, planBilling))
    expect(failureAction(failure, now)).toEqual({ kind: 'tryAgainAt', date: now + 600_000 })
    const noReset = failureOf(failed({ layer: 'billing', code: 'usage_window', retryable: true }, planBilling))
    expect(failureAction(noReset, now)).toEqual({ kind: 'switchModel' })
  })

  it('offers switching model when the model can’t take it', () => {
    const gone = failureOf(failed({ layer: 'provider', code: 'model_not_found', retryable: false, provider_label: 'Anthropic', model: 'claude-haiku-4' }))
    expect(failureAction(gone, now)).toEqual({ kind: 'switchModel' })
    expect(failureTitle(gone, now)).toBe('Anthropic doesn’t have claude-haiku-4 any more.')
    expect(failureHint(failureOf(failed({ layer: 'provider', code: 'context_overflow', retryable: false })), true)).not.toBeNull()
  })

  it('sets up a model when Hermes has none, which the web offers as Try Again', () => {
    const failure = failureOf(failed({ layer: 'config', code: 'no_provider_configured', retryable: false }))
    expect(failureAction(failure, now)).toEqual({ kind: 'setUpModel' })
    expect(failureErrorCode(failure)).toBe('UB-REPLY-NOMODEL')
    expect(hermesPage(failure, 'https://hermes.example.com')).toBeNull()
  })

  it('shows an older gateway’s text with Try Again', () => {
    const state = new ThreadState()
    state.sendLocally('Hello')
    state.apply(event('message.complete', { status: 'error', text: 'Error: provider timed out' }))
    const failure = state.failure!
    expect(failure.reason).toEqual({ kind: 'other' })
    expect(failureTitle(failure, now)).toBeNull()
    expect(failure.detail).toBe('Error: provider timed out')
    expect(failureAction(failure, now)).toEqual({ kind: 'tryAgain' })
    expect(failure.noticeId).toBe(state.items[state.items.length - 1].id)
    expect(failure.keepsMessage).toBe(false)
  })

  it('offers another model or nothing when Hermes won’t retry', () => {
    expect(failureAction(failureOf(failed({ layer: 'provider', code: 'region_blocked', retryable: false })), now)).toEqual({ kind: 'switchModel' })
    expect(failureAction(failureOf(failed({ layer: 'disk', code: 'disk_full', retryable: false })), now)).toBeNull()
    expect(failureAction(failureOf(failed({ layer: 'provider', code: 'overloaded', retryable: true })), now)).toEqual({ kind: 'tryAgain' })
  })

  it('hedges a billing refusal Hermes isn’t sure of', () => {
    const hedged = failureOf(failed({ layer: 'billing', code: 'billing_unverified', retryable: false, provider_label: 'Anthropic' }, { billing: { provider: 'anthropic', unverified: true } }))
    expect(failureTitle(hedged, now)).toContain('may')
    const sure = failureOf(failed({ layer: 'billing', code: 'billing', retryable: false, provider_label: 'Anthropic' }))
    expect(failureTitle(sure, now)).toBe('Anthropic is out of credit for this Bot.')
  })

  it('knows a stored message from the persisted turn', () => {
    expect(failureOf(failed({ layer: 'provider', code: 'overloaded', retryable: true }, { persisted_turn: { row_ids: [], complete: false, user_row_id: 12 } })).keepsMessage).toBe(true)
  })

  it('keeps a reply cut off partway, with Carry On', () => {
    const state = new ThreadState()
    state.apply(event('message.start'))
    state.apply(event('message.delta', { text: 'Frost tonight: cover the' }))
    state.apply(
      event('message.complete', { status: 'error', text: 'Frost tonight: cover the', error: 'stopped at its output limit', partial: true, error_surface: { layer: 'provider', code: 'truncated', retryable: true } })
    )
    expect(contents(state)).toEqual([
      { kind: 'assistant', text: 'Frost tonight: cover the' },
      { kind: 'notice', text: 'stopped at its output limit' }
    ])
    expect(state.failure?.reason).toEqual({ kind: 'cutOff' })
    expect(failureAction(state.failure!, now)).toEqual({ kind: 'carryOn' })
  })

  it('keeps a partial reply that didn’t stream from its text', () => {
    const state = new ThreadState()
    state.apply(event('message.start'))
    state.apply(event('message.complete', { status: 'error', text: 'Half a reply', error: 'connection dropped', partial: true }))
    expect(contents(state)).toEqual([
      { kind: 'assistant', text: 'Half a reply' },
      { kind: 'notice', text: 'connection dropped' }
    ])
    expect(state.failure?.reason).toEqual({ kind: 'cutOff' })
  })

  it('offers Carry On after a stop once the Bot said something, unless it was paused', () => {
    const state = new ThreadState()
    state.apply(event('message.start'))
    state.apply(event('message.delta', { text: 'Part one' }))
    state.apply(event('message.complete', { status: 'interrupted' }))
    expect(state.failure?.reason).toEqual({ kind: 'stopped' })
    expect(state.failure?.noticeId).toBe(state.items[state.items.length - 1].id)
    expect(failureErrorCode(state.failure!)).toBeNull()

    const quiet = new ThreadState()
    quiet.apply(event('message.start'))
    quiet.apply(event('message.complete', { status: 'interrupted' }))
    expect(quiet.failure).toBeNull()

    const paused = new ThreadState()
    paused.apply(event('message.start'))
    paused.apply(event('message.delta', { text: 'Part one' }))
    paused.apply(event('message.complete', { status: 'interrupted', paused: true }))
    expect(paused.failure).toBeNull()
  })

  it('goes when the chat moves on, and isn’t kept offline', () => {
    const state = new ThreadState()
    state.apply(event('message.start'))
    state.apply(event('message.complete', { status: 'error', text: 'x' }))
    expect(state.failure).not.toBeNull()
    state.apply(event('message.start'))
    expect(state.failure).toBeNull()

    state.apply(event('message.complete', { status: 'error', text: 'x' }))
    state.sendLocally('Next')
    expect(state.failure).toBeNull()

    state.apply(event('message.complete', { status: 'error', text: 'x' }))
    expect(ThreadState.fromCache(state.trimmed(10)).failure).toBeNull()
  })

  it('says why a room member couldn’t answer in plain words', () => {
    expect(roomFailureReason('provider_quota_limit')).toBe('its provider is out of credit or quota.')
    expect(roomFailureReason('unknown')).toBeNull()
  })
})
