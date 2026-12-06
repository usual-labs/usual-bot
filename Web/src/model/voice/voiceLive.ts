/** Port of HermesKit/Voice/VoiceLive.swift. */
import { ApiFailure } from '@/api'
import type { GatewayHTTP } from '@/gateway/http'
import { errorWords } from '@/gateway/errors'

/**
 * Whether a profile's calls can use GPT-Live, OpenAI's full-duplex voice model, which hands real
 * work to Hermes (`GET /api/audio/voice-live/status`). Nothing secret: the key stays on the gateway.
 */
export interface VoiceLiveStatus {
  /** `chained` (speech to text, a turn, text to speech) or `gpt-live`: what the profile selected. */
  mode: string
  /** The gateway has an OpenAI key, so a GPT-Live session can start. */
  available: boolean
  /** Why not, when it can't. */
  reason: string | null
  model: string
  voice: string
}

export function parseVoiceLiveStatus(value: unknown): VoiceLiveStatus {
  const json = (value ?? {}) as Record<string, unknown>
  const text = (key: string) => (typeof json[key] === 'string' ? (json[key] as string) : '')
  return { mode: text('mode') || 'chained', available: json.available === true, reason: text('reason') || null, model: text('model'), voice: text('voice') }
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

  /** Exchanges the WebRTC `offer` for the session's SDP answer. `history` seeds the voice with the chat so far (`liveHistory`). */
  async answer(offer: string, history: unknown[], profile: string): Promise<string> {
    const reply = await this.require()<{ transport?: { sdp?: string } }>(`/api/audio/voice-live/session?profile=${encodeURIComponent(profile)}`, {
      method: 'POST',
      body: { sdp: offer, history }
    })
    const sdp = reply?.transport?.sdp
    if (!sdp) throw new Error(errorWords.invalidResponse)
    return sdp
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
