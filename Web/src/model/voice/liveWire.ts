/**
 * Port of UsualUI/Resources/live-wire.js, itself from Hermes's apps/desktop/src/lib/voice-live-wire.ts
 * (Hermes 1.0.6): keep them side by side when Hermes changes it.
 *
 * GPT-Live's two data-channel dialects, translated at the wire. A call speaks the Live API's
 * `session.*` events; one opened on a ChatGPT subscription speaks openai/codex's frameless bidi
 * protocol instead, and rejects every `session.*.append`. The gateway names the dialect in the session
 * answer (`protocol`); none means the Live API.
 */
export type LiveProtocol = 'live' | 'frameless_bidi'
export type LiveEvent = Record<string, unknown> & { type?: string }

/** Codex's per-append cap (CONTEXT_APPEND_MAX_BYTES). */
const framelessAppendMaxBytes = 500

/** Live API append → frameless channel: quiet task status on `commentary`, words to say on `speakable`. */
const framelessChannels: Record<string, string> = {
  'session.commentary.append': 'speakable',
  'session.instructions.append': 'commentary',
  'session.thinking.append': 'commentary'
}

const framelessNames: Record<string, string> = {
  'session.input_audio.mute': 'input_audio.pause',
  'session.input_audio.unmute': 'input_audio.resume'
}

/** `null` for a dialect this app doesn't speak: refused, rather than opening a call nobody can hear. */
export function parseWireProtocol(value: unknown): LiveProtocol | null {
  if (value === undefined || value === null || value === '' || value === 'live') return 'live'
  return value === 'frameless_bidi' ? 'frameless_bidi' : null
}

function utf8Size(char: string): number {
  const code = char.codePointAt(0)!
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
}

/** Pieces of at most `limit` bytes of UTF-8, never cut inside a character. */
export function chunkUtf8(text: string, limit = framelessAppendMaxBytes): string[] {
  const chunks: string[] = []
  let current = ''
  let bytes = 0
  for (const char of text) {
    const size = utf8Size(char)
    if (bytes + size > limit && current) {
      chunks.push(current)
      current = ''
      bytes = 0
    }
    current += char
    bytes += size
  }
  return current ? [...chunks, current] : chunks
}

function framelessAppend(event: LiveEvent, channel: string): LiveEvent[] {
  const delegation = typeof event.delegation_id === 'string' && event.delegation_id ? event.delegation_id : null
  const text = typeof event.content === 'string' ? event.content : ''
  return chunkUtf8(text).map((piece, index) => ({
    ...(typeof event.event_id === 'string' ? { event_id: index ? `${event.event_id}_${index}` : event.event_id } : {}),
    ...(delegation ? { delegation_item_id: delegation, type: 'delegation.context.append' } : { type: 'session.context.append' }),
    channel,
    content: [{ text: piece, type: 'input_text' }]
  }))
}

/** The wire frames for one event of ours; a long append splits into several. */
export function encodeClientEvent(protocol: LiveProtocol, event: LiveEvent): LiveEvent[] {
  if (protocol !== 'frameless_bidi') return [event]
  const type = String(event.type ?? '')
  const channel = framelessChannels[type]
  if (channel) return framelessAppend(event, channel)
  const renamed = framelessNames[type]
  return [renamed ? { ...event, type: renamed } : event]
}

function transcriptDelta(type: string, event: LiveEvent): LiveEvent {
  const item = (event.item ?? {}) as Record<string, unknown>
  return { delta: typeof item.text === 'string' ? item.text : '', end_ms: event.end_ms, start_ms: event.start_ms, type }
}

function delegationCreated(event: LiveEvent): LiveEvent {
  const item = (event.item ?? {}) as Record<string, unknown>
  // Codex hands off only a client-targeted delegation item.
  if (item.type !== 'delegation' || item.target !== 'client' || typeof item.id !== 'string') return { type: 'delegation.ignored' }
  return { delegation: { id: item.id, target: 'client', type: 'delegation' }, type: 'session.delegation.created' }
}

/** A server event in the Live API's shape. Either dialect: their names don't overlap. */
export function decodeServerEvent(event: LiveEvent): LiveEvent {
  switch (event.type) {
    case 'delegation.created':
      return delegationCreated(event)
    case 'input_transcript.added':
      return transcriptDelta('session.input_transcript.delta', event)
    case 'output_transcript.added':
      return transcriptDelta('session.output_transcript.delta', event)
    default:
      return event
  }
}
