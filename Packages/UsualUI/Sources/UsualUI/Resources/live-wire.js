// GPT-Live's two data-channel dialects, translated at the wire. A port of Hermes's
// apps/desktop/src/lib/voice-live-wire.ts (Hermes 1.0.6): keep the two side by side when Hermes
// changes it. The call page (live-call.html) speaks the Live API's `session.*` events; a call
// opened on a ChatGPT subscription speaks openai/codex's frameless bidi protocol instead, and
// rejects every `session.*.append`. The gateway names the dialect in the session answer
// (`protocol`); none means the Live API. Tested in JavaScriptCore (LiveWireTests.swift), which has
// no TextEncoder, so UTF-8 sizes are counted by hand.

// Codex's per-append cap (CONTEXT_APPEND_MAX_BYTES).
const FRAMELESS_APPEND_MAX_BYTES = 500

// Live API append → frameless channel: quiet task status on `commentary`, words to say on
// `speakable`.
const FRAMELESS_APPEND_CHANNEL = {
  'session.commentary.append': 'speakable',
  'session.instructions.append': 'commentary',
  'session.thinking.append': 'commentary',
}

const FRAMELESS_RENAMED = {
  'session.input_audio.mute': 'input_audio.pause',
  'session.input_audio.unmute': 'input_audio.resume',
}

// `live`, `frameless_bidi`, or null for a dialect this page doesn't speak. Hermes's own app reads an
// unknown value as the Live API; this page refuses it instead of opening a call nobody can hear.
function parseWireProtocol(value) {
  if (value === undefined || value === null || value === '' || value === 'live') return 'live'
  if (value === 'frameless_bidi') return 'frameless_bidi'
  return null
}

function utf8Size(char) {
  const code = char.codePointAt(0)
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
}

// UTF-8-safe pieces of at most `limit` bytes.
function chunkUtf8(text, limit = FRAMELESS_APPEND_MAX_BYTES) {
  const chunks = []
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

function framelessAppend(event, channel) {
  const delegation = typeof event.delegation_id === 'string' && event.delegation_id ? event.delegation_id : null
  const text = typeof event.content === 'string' ? event.content : ''
  return chunkUtf8(text).map((piece, index) => ({
    ...(typeof event.event_id === 'string' ? { event_id: index ? `${event.event_id}_${index}` : event.event_id } : {}),
    ...(delegation
      ? { delegation_item_id: delegation, type: 'delegation.context.append' }
      : { type: 'session.context.append' }),
    channel,
    content: [{ text: piece, type: 'input_text' }],
  }))
}

// The wire frames for one client event (a long append splits into several). The Live API's frames
// are the event itself.
function encodeClientEvent(protocol, event) {
  if (protocol !== 'frameless_bidi') return [event]
  const type = String(event.type ?? '')
  const channel = FRAMELESS_APPEND_CHANNEL[type]
  if (channel) return framelessAppend(event, channel)
  const renamed = FRAMELESS_RENAMED[type]
  return [renamed ? { ...event, type: renamed } : event]
}

function transcriptDelta(type, event) {
  const item = event.item ?? {}
  return {
    delta: typeof item.text === 'string' ? item.text : '',
    end_ms: event.end_ms,
    start_ms: event.start_ms,
    type,
  }
}

function delegationCreated(event) {
  const item = event.item ?? {}
  // Codex hands off only a client-targeted delegation item.
  if (item.type !== 'delegation' || item.target !== 'client' || typeof item.id !== 'string') {
    return { type: 'delegation.ignored' }
  }
  return { delegation: { id: item.id, target: 'client', type: 'delegation' }, type: 'session.delegation.created' }
}

const FRAMELESS_DECODERS = {
  'delegation.created': delegationCreated,
  'input_transcript.added': event => transcriptDelta('session.input_transcript.delta', event),
  'output_transcript.added': event => transcriptDelta('session.output_transcript.delta', event),
}

// A server event in the Live API shape the page handles. Either dialect: their names don't overlap.
function decodeServerEvent(event) {
  const decode = FRAMELESS_DECODERS[String(event.type ?? '')]
  return decode ? decode(event) : event
}
