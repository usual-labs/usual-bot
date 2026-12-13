/**
 * Port of HermesKit/Chat/TurnFailure.swift and `ErrorCode.turnFailure` in
 * HermesKit/Diagnostics/ErrorCode.swift.
 *
 * Why the Bot's last turn ended without a whole reply, in plain words, and the one thing to do next.
 * Read from `message.complete`'s `error_surface`, `failure_reason`, `billing`, `partial` and
 * `persisted_turn` (Hermes 0.23.0 and later, `agent/error_surface.py`). An older gateway sends none
 * of them: then the card shows Hermes's own text with Try Again, as the notice did before.
 */
import { at, bool, field, int, nonBlank, num, str } from '@/gateway/json'
import type { ErrorCode } from '@/model/report/errorCode'

export type FailureReason =
  /** The provider's sign-in ended, or it turned down the API key. `keyName`: the setting that holds the key, when Hermes said. */
  | { kind: 'signIn'; apiKey: boolean; keyName: string | null }
  /** Out of credit or quota. `url`: the provider's billing page, when Hermes knows it. */
  | { kind: 'billing'; url: string | null }
  /** A rate or usage limit, with when it lifts (ms since 1970) if the provider said. */
  | { kind: 'limit'; resetsAt: number | null }
  /** The model can't take this: it's gone, the chat is too long for it, or it refused. */
  | { kind: 'model' }
  /** Hermes has no provider it can use: none is set up, or the one named is unknown. */
  | { kind: 'noModel' }
  /** The reply was cut off partway: it got too long, or the stream dropped. */
  | { kind: 'cutOff' }
  /** You stopped the reply partway, or the gateway did as it restarted. */
  | { kind: 'stopped' }
  /** Anything else, or a gateway too old to say. */
  | { kind: 'other' }

/** The one button the card offers. */
export type FailureAction =
  | { kind: 'signInAgain' }
  | { kind: 'updateKey' }
  | { kind: 'openBilling'; url: string }
  | { kind: 'switchModel' }
  /** Sign in or add a key on the Model page. The web has none, so it stands as Try Again. */
  | { kind: 'setUpModel' }
  | { kind: 'tryAgain' }
  /** Try again by itself once the limit lifts. */
  | { kind: 'tryAgainAt'; date: number }
  /** Send Hermes's plain continue turn. */
  | { kind: 'carryOn' }

export interface TurnFailure {
  /** The notice in the transcript the card stands for. */
  noticeId: number
  reason: FailureReason
  /** Hermes's code for it (`error_surface.code`, else `failure_reason`). */
  code: string | null
  /** Sending the same again can work. */
  retryable: boolean
  /** The provider's name as Hermes shows it, such as "Anthropic". */
  provider: string | null
  /** The provider's ID, such as `openai-codex`. */
  providerId: string | null
  model: string | null
  /** What Hermes said went wrong, in its words. */
  detail: string | null
  /** Hermes stored your message before the turn failed, so Try Again takes it back and sends it again rather than leave it twice. */
  keepsMessage: boolean
  /** Hermes isn't sure it's credit: the same refusal can be a content filter. */
  unverified: boolean
}

export function simpleFailure(noticeId: number, reason: FailureReason): TurnFailure {
  return { noticeId, reason, code: null, retryable: true, provider: null, providerId: null, model: null, detail: null, keepsMessage: false, unverified: false }
}

/** Either block can come as `null`. */
const block = (value: unknown) => (value === null || typeof value !== 'object' ? undefined : value)

/** A failed turn's `message.complete`. */
export function failureFromComplete(payload: unknown, noticeId: number): TurnFailure {
  const surface = block(field(payload, 'error_surface'))
  const billing = block(field(payload, 'billing'))
  const text = (value: unknown, key: string) => nonBlank(str(field(value, key))) ?? null
  const code = text(surface, 'code') ?? text(payload, 'failure_reason')
  const providerId = text(surface, 'provider') ?? text(billing, 'provider')
  const partial = bool(field(payload, 'partial')) === true
  return {
    noticeId,
    reason: failureReason(str(field(surface, 'layer')) ?? null, code, surface, billing, providerId, partial),
    code,
    retryable: bool(field(surface, 'retryable')) ?? bool(field(payload, 'recoverable')) !== false,
    providerId,
    provider: text(surface, 'provider_label') ?? text(billing, 'provider_label') ?? providerId,
    model: text(surface, 'model') ?? text(billing, 'model'),
    keepsMessage: int(at(payload, 'persisted_turn', 'user_row_id')) !== undefined,
    unverified: code === 'billing_unverified' || bool(field(billing, 'unverified')) === true,
    // With part of a reply, `text` is the reply and `error` what went wrong.
    detail: text(payload, 'error') ?? text(billing, 'message') ?? (partial ? null : text(payload, 'text'))
  }
}

/** Providers that only take a sign-in, never a pasted key, for an older gateway that doesn't say `auth_kind` (Hermes desktop's `OAUTH_ONLY_PROVIDERS`). */
const signInOnly = new Set(['nous', 'openai-codex', 'xai-oauth', 'minimax-oauth'])

function failureReason(layer: string | null, rawCode: string | null, surface: unknown, billing: unknown, providerId: string | null, partial: boolean): FailureReason {
  const code = rawCode ?? ''
  if (['invalid_provider', 'no_provider_configured', 'provider_not_configured'].includes(code)) return { kind: 'noModel' }
  if (layer === 'auth' || ['auth', 'auth_permanent'].includes(code)) {
    const authKind = str(field(surface, 'auth_kind'))
    const apiKey = authKind !== undefined ? authKind === 'api_key' : !signInOnly.has((providerId ?? '').toLowerCase())
    return { kind: 'signIn', apiKey, keyName: nonBlank(str(field(surface, 'api_key_env'))) ?? null }
  }
  // Before billing: Hermes sends a plan's used-up window as `layer: "billing"`, with a billing block,
  // and the code is what tells it from an empty account (`agent/error_surface.py`).
  if (['usage_window', 'rate_limit', 'upstream_rate_limit', 'free_tier_rate_limited'].includes(code)) {
    const resetsMs = num(at(surface, 'usage_limit', 'resets_at_ms'))
    const seconds = num(field(surface, 'resets_at')) ?? (resetsMs === undefined ? undefined : resetsMs / 1000)
    return { kind: 'limit', resetsAt: seconds !== undefined && seconds > 0 ? seconds * 1000 : null }
  }
  if (billing !== undefined || layer === 'billing' || ['billing', 'billing_unverified', 'free_plan_limit'].includes(code)) {
    const link = str(field(billing, 'billing_url')) ?? str(field(surface, 'billing_url'))
    // Only a web page: the link comes from the gateway and opens on this device.
    return { kind: 'billing', url: link !== undefined && /^https?:\/\//i.test(link) ? link : null }
  }
  if (
    ['model_not_found', 'context_overflow', 'payload_too_large', 'provider_policy_blocked', 'content_policy_blocked', 'format_error', 'upstream_blocked', 'free_tier_model_not_free'].includes(
      code
    )
  ) {
    return { kind: 'model' }
  }
  if (code === 'truncated' || code === 'stream_drop' || layer === 'streaming' || partial) return { kind: 'cutOff' }
  return { kind: 'other' }
}

// MARK: - What the card says and offers

/** Failures Hermes won't retry that are on the gateway, not the model. */
const gatewayProblems = new Set(['disk_full', 'ssl_cert_verification', 'interpreter_shutdown'])

/** A limit further off than this isn't worth a timer on the device: a monthly window. */
export const longestWait = 7 * 24 * 3600 * 1000

/** The button, or `null` when nothing the app can do would help, such as a full disk on the gateway. */
export function failureAction(failure: TurnFailure, now = Date.now()): FailureAction | null {
  const reason = failure.reason
  switch (reason.kind) {
    case 'signIn':
      return reason.apiKey ? { kind: 'updateKey' } : { kind: 'signInAgain' }
    case 'billing':
      return reason.url !== null ? { kind: 'openBilling', url: reason.url } : { kind: 'switchModel' }
    case 'limit':
      if (reason.resetsAt !== null && reason.resetsAt > now) {
        return reason.resetsAt - now < longestWait ? { kind: 'tryAgainAt', date: reason.resetsAt } : { kind: 'switchModel' }
      }
      // Past its reset, or a burst limit that lifts in moments.
      if (reason.resetsAt !== null || failure.code !== 'usage_window') return { kind: 'tryAgain' }
      return { kind: 'switchModel' }
    case 'model':
      return { kind: 'switchModel' }
    case 'noModel':
      return { kind: 'setUpModel' }
    case 'cutOff':
    case 'stopped':
      return { kind: 'carryOn' }
    case 'other':
      // Hermes says the same request would fail the same way: another model may get past it, but
      // not a problem on the gateway itself. A gateway too old to give a code keeps Try Again.
      if (failure.retryable || failure.code === null) return { kind: 'tryAgain' }
      return gatewayProblems.has(failure.code) ? null : { kind: 'switchModel' }
  }
}

/** What happened, in a sentence; `null` when the gateway didn't say, and its own text is all there is. */
export function failureTitle(failure: TurnFailure, now = Date.now()): string | null {
  const provider = failure.provider ?? 'The model’s provider'
  const reason = failure.reason
  switch (reason.kind) {
    case 'signIn':
      return reason.apiKey ? `${provider} turned down the Bot’s API key.` : `The Bot’s sign-in to ${provider} has ended.`
    case 'billing':
      return failure.unverified ? `${provider} said no: it may be out of credit, or it refused this message.` : `${provider} is out of credit for this Bot.`
    case 'limit':
      if (reason.resetsAt !== null && reason.resetsAt > now) return `${provider}’s limit is used up until ${limitTime(reason.resetsAt, now)}.`
      if (failure.code === 'usage_window') return `${provider}’s limit is used up for now.`
      return `${provider} is getting too many requests right now.`
    case 'model': {
      const model = failure.model ?? 'the Bot’s model'
      switch (failure.code ?? '') {
        case 'model_not_found':
          return `${provider} doesn’t have ${model} any more.`
        case 'context_overflow':
        case 'payload_too_large':
          return `This chat has grown too long for ${model}.`
        case 'provider_policy_blocked':
        case 'content_policy_blocked':
        case 'upstream_blocked':
          return `${provider} refused to answer this.`
        default:
          return `${model} can’t answer this.`
      }
    }
    case 'noModel':
      return 'Hermes has no model it can use.'
    case 'cutOff':
      return failure.code === 'truncated' ? 'The reply got too long and stopped partway.' : 'The reply stopped partway.'
    case 'stopped':
      return null
    case 'other':
      switch (failure.code ?? '') {
        case '':
          return null
        case 'disk_full':
          return 'The gateway’s disk is full.'
        case 'timeout':
          return `${provider} took too long to answer.`
        case 'overloaded':
        case 'server_error':
          return `${provider} couldn’t answer just now.`
        case 'ssl_cert_verification':
          return `The gateway couldn’t check ${provider}’s certificate.`
        case 'region_blocked':
          return `${provider} doesn’t answer from the gateway’s region.`
        default:
          return failure.code?.startsWith('free_tier_') ? 'Nous’s free tier couldn’t answer this.' : 'The reply failed.'
      }
  }
}

/** What to do next, when the button alone doesn't say it. `opensHermes`: the button opens Hermes's own settings. */
export function failureHint(failure: TurnFailure, opensHermes: boolean): string | null {
  const reason = failure.reason
  switch (reason.kind) {
    case 'signIn':
      if (opensHermes) return null
      if (reason.apiKey && reason.keyName !== null) return `Replace ${reason.keyName} in Hermes on your gateway, then try again.`
      return reason.apiKey ? 'Replace the key in Hermes on your gateway, then try again.' : 'Sign in again in Hermes on your gateway, then try again.'
    case 'billing':
      return reason.url === null ? 'Add credit with the provider, or switch to another model.' : null
    case 'noModel':
      return opensHermes ? null : 'Sign in or add a key in Hermes, then try again.'
    case 'model':
      return failure.code === 'context_overflow' || failure.code === 'payload_too_large' ? 'Switch to a model that takes more, or compress the chat in its profile.' : null
    default:
      return null
  }
}

/** The card's code, for a report or a search (docs/guides/error-codes.md). A reply you stopped shows no card, so it has none. */
export function failureErrorCode(failure: TurnFailure): ErrorCode | null {
  const reason = failure.reason
  switch (reason.kind) {
    case 'signIn':
      return reason.apiKey ? 'UB-REPLY-KEY' : 'UB-REPLY-SIGNIN'
    case 'billing':
      return 'UB-REPLY-CREDIT'
    case 'limit':
      return 'UB-REPLY-LIMIT'
    case 'model':
      return 'UB-REPLY-MODEL'
    case 'noModel':
      return 'UB-REPLY-NOMODEL'
    case 'cutOff':
      return 'UB-REPLY-CUTOFF'
    case 'stopped':
      return null
    case 'other':
      return 'UB-REPLY-OTHER'
  }
}

/** "15:40" today, "Mon 07:59" after. */
export function limitTime(date: number, now = Date.now()): string {
  const day = new Date(date)
  if (day.toDateString() === new Date(now).toDateString()) return day.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return day.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

/** The line a notification shows. */
export function failureAlertText(failure: TurnFailure): string {
  return failureTitle(failure) ?? failure.detail ?? 'The reply failed.'
}

/**
 * The page in Hermes's own Webapp where a sign-in or key is fixed: Settings › Providers, or Keys with
 * the key's row. The web speaks only to the Webapp, so every gateway has one. `null` for any other failure.
 */
export function hermesPage(failure: TurnFailure, gatewayAddress: string): string | null {
  const reason = failure.reason
  if (reason.kind !== 'signIn') return null
  const route = !reason.apiKey ? 'settings?tab=providers' : reason.keyName === null ? 'settings?tab=keys' : `settings?tab=keys&key=${encodeURIComponent(reason.keyName)}`
  // The Webapp routes after `#`.
  return `${gatewayAddress.replace(/\/+$/, '')}/#/${route}`
}

/**
 * Why a room member couldn't answer, from a `turn.failed` event's `reason_code` (Hermes's
 * `bots/failure_reasons.py`), as the end of "Forge couldn't answer: …". `null` for a code with
 * nothing to add, which leaves Hermes's own text.
 */
export function roomFailureReason(code: string | undefined): string | null {
  switch (code ?? '') {
    case 'provider_auth_or_access':
      return 'its provider turned down its sign-in or key. Sign in again in Hermes on your gateway.'
    case 'provider_quota_limit':
      return 'its provider is out of credit or quota.'
    case 'provider_rate_limit':
      return 'its provider’s limit is used up for now. Try again later.'
    case 'provider_server_error':
      return 'its provider couldn’t answer just now. Try again.'
    case 'context_overflow':
      return 'the conversation has grown too long for its model.'
    case 'missing_config':
      return 'it has no model set up yet.'
    case 'model_unavailable':
      return 'its model isn’t available.'
    case 'runtime_offline':
      return 'its gateway is offline.'
    case 'delivery_timeout':
    case 'queued_expired':
      return 'your message didn’t reach it in time.'
    default:
      return null
  }
}
