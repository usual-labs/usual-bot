/** Port of HermesKit/Voice/VoiceLive.swift. */
import { ApiFailure } from '@/api'
import type { GatewayHTTP } from '@/gateway/http'
import { errorWords } from '@/gateway/errors'

/**
 * Whether a profile's calls can use GPT-Live, OpenAI's full-duplex voice model, which hands real
 * work to Hermes (`GET /api/audio/voice-live/status`). Nothing secret: the key stays on the gateway.
 */
export interface VoiceLiveStatus {
  /** `chained` (speech to text, a turn, text to speech), `gpt-live` or another live engine: what the profile's next conversation runs. */
  mode: string
  /** GPT-Live can start: the gateway has a credential for it, a key or a sign-in. */
  available: boolean
  /** Why not, when it can't. */
  reason: string | null
  model: string
  voice: string
}

/**
 * GPT-Live's own row in `engines` when the gateway lists them; the top level describes only the mode's
 * engine, so a Bot in `chained` mode would read as unable to run GPT-Live. Older gateways have no
 * `engines` and describe GPT-Live at the top level.
 */
export function parseVoiceLiveStatus(value: unknown): VoiceLiveStatus {
  const json = (value ?? {}) as Record<string, unknown>
  const engines = json.engines as Record<string, unknown> | undefined
  const row = engines && typeof engines === 'object' ? engines['gpt-live'] : undefined
  const live = (row && typeof row === 'object' ? row : json) as Record<string, unknown>
  const text = (key: string) => (typeof live[key] === 'string' ? (live[key] as string) : '')
  return { mode: typeof json.mode === 'string' && json.mode ? json.mode : 'chained', available: live.available === true, reason: text('reason') || null, model: text('model'), voice: text('voice') }
}

/** The gateway's answer to a call's offer. */
export interface VoiceLiveAnswer {
  sdp: string
  /** The data channel's dialect: `null` is the Live API, `frameless_bidi` a call opened on a ChatGPT subscription (`liveWire.ts`). */
  protocol: string | null
  /** What the voice says once the call connects (`voice.greeting`); empty for nothing. */
  greeting: string
  /** A session the gateway opened on Nous credits, billed until `release` ends it. */
  releaseId: string | null
}

/**
 * GPT-Live sessions through the gateway: the page's WebRTC offer goes to the gateway, which opens
 * the session with its own OpenAI key and returns the answer. Audio then flows between the page and
 * OpenAI directly; the gateway only sees the turns the voice delegates to Hermes.
 */
export class VoiceLiveService {
  constructor(private readonly http: () => GatewayHTTP | null) {}

  async status(profile: string): Promise<VoiceLiveStatus> {
    return parseVoiceLiveStatus(await this.require()(`/api/audio/voice-live/status?profile=${encodeURIComponent(profile)}`))
  }

  /**
   * Exchanges the WebRTC `offer` for the session's answer. `history` seeds the voice with the chat so
   * far (`liveHistory`). Nothing gives up first: the gateway takes up to 40 s to open one.
   */
  async open(offer: string, history: unknown[], profile: string): Promise<VoiceLiveAnswer> {
    const reply = await this.require()<Record<string, unknown>>(`/api/audio/voice-live/session?profile=${encodeURIComponent(profile)}`, {
      method: 'POST',
      body: { engine: 'gpt-live', sdp: offer, history }
    })
    const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
    const sdp = (reply?.transport as { sdp?: string } | undefined)?.sdp
    if (!sdp) throw new Error(errorWords.invalidResponse)
    return { sdp, protocol: text(reply.protocol) || null, greeting: text(reply.greeting), releaseId: text(reply.release_id) || null }
  }

  /** The SDP answer alone. */
  async answer(offer: string, history: unknown[], profile: string): Promise<string> {
    return (await this.open(offer, history, profile)).sdp
  }

  /**
   * The call hung up: the gateway ends the session it opened on Nous credits. Best effort, once: a
   * missed release is billed until the Nous gateway's own sweep, so nothing retries it.
   */
  async release(releaseId: string, profile: string): Promise<void> {
    await this.http()?.(`/api/audio/voice-live/release?profile=${encodeURIComponent(profile)}`, { method: 'POST', body: { engine: 'gpt-live', release_id: releaseId } }).catch(() => undefined)
  }

  private require(): GatewayHTTP {
    const http = this.http()
    if (!http) throw new ApiFailure(0, 'offline', errorWords.notConnected)
    return http
  }
}

/** A turn of the chat as GPT-Live's seed history reads it. */
export interface LiveTurn {
  role: 'user' | 'assistant'
  text: string
}

/**
 * The chat so far as GPT-Live's seed history: the latest text turns, newest last, at most 24
 * messages and about 6,000 characters (as the official app sends).
 */
export function liveHistory(turns: readonly LiveTurn[], maxMessages = 24, maxCharacters = 6_000): unknown[] {
  let budget = maxCharacters
  const messages: unknown[] = []
  for (let index = turns.length - 1; index >= 0; index--) {
    const { role, text } = turns[index]!
    const flat = text.split(/\s+/).filter(Boolean).join(' ').slice(0, 1_200)
    if (!flat) continue
    if (messages.length >= maxMessages || budget - flat.length < 0) break
    budget -= flat.length
    messages.unshift({ type: 'message', role, content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text: flat }] })
  }
  return messages
}
