/** Port of UsualUITests/LiveWireTests.swift: the cases mirror Hermes's own voice-live-wire tests (1.0.6). */
import { describe, expect, it } from 'vitest'
import { chunkUtf8, decodeServerEvent, encodeClientEvent, parseWireProtocol } from '@/model/voice/liveWire'

const append = (type: string, delegation: string | null, content: string, id: string) => ({ type, delegation_id: delegation, content, event_id: id })

describe('liveWire', () => {
  it('speaks the dialect the session named, and refuses one it doesn’t know', () => {
    expect(['frameless_bidi', undefined, null, '', 'live', 'frameless_bidi_v2'].map(parseWireProtocol)).toEqual(['frameless_bidi', 'live', 'live', 'live', 'live', null])
  })

  it('sends the Live API’s events unchanged', () => {
    const event = append('session.commentary.append', 'item_1', 'It is late.', 'say_1')
    expect(encodeClientEvent('live', event)).toEqual([event])
  })

  it('turns appends into context on their channel', () => {
    const text = (words: string) => [{ text: words, type: 'input_text' }]
    expect(encodeClientEvent('frameless_bidi', append('session.commentary.append', 'item_1', 'It is late.', 'say_1'))).toEqual([
      { event_id: 'say_1', delegation_item_id: 'item_1', type: 'delegation.context.append', channel: 'speakable', content: text('It is late.') }
    ])
    expect(encodeClientEvent('frameless_bidi', append('session.thinking.append', 'item_1', 'Reading the clock.', 'think_2'))[0]).toMatchObject({ channel: 'commentary' })
    // No delegation, as the greeting: the session's own context.
    expect(encodeClientEvent('frameless_bidi', append('session.commentary.append', null, 'Hello.', 'say_3'))).toEqual([
      { event_id: 'say_3', type: 'session.context.append', channel: 'speakable', content: text('Hello.') }
    ])
  })

  it('renames mute and keeps the hang-up', () => {
    expect(encodeClientEvent('frameless_bidi', { type: 'session.input_audio.mute', event_id: 'm' })).toEqual([{ type: 'input_audio.pause', event_id: 'm' }])
    expect(encodeClientEvent('frameless_bidi', { type: 'session.input_audio.unmute' })).toEqual([{ type: 'input_audio.resume' }])
    expect(encodeClientEvent('frameless_bidi', { type: 'session.close' })).toEqual([{ type: 'session.close' }])
  })

  it('splits a long append under the byte limit without cutting a character', () => {
    const answer = 'é'.repeat(400) + '🙂'.repeat(200)
    const frames = encodeClientEvent('frameless_bidi', append('session.commentary.append', 'item_1', answer, 'say_1'))
    const pieces = frames.map((frame) => (frame.content as Array<{ text: string }>)[0]!.text)
    expect(pieces.join('')).toBe(answer)
    expect(pieces.every((piece) => new TextEncoder().encode(piece).length <= 500)).toBe(true)
    expect(frames.map((frame) => frame.event_id)).toEqual(['say_1', 'say_1_1', 'say_1_2', 'say_1_3'])
    expect(chunkUtf8('')).toEqual([])
  })

  it('reads transcripts and hand-offs in the Live API’s shape', () => {
    expect(decodeServerEvent({ type: 'input_transcript.added', start_ms: 7400, end_ms: 7600, item: { text: ' Hey' } })).toEqual({ type: 'session.input_transcript.delta', delta: ' Hey', start_ms: 7400, end_ms: 7600 })
    expect(decodeServerEvent({ type: 'delegation.created', item: { id: 'item_c', target: 'client', type: 'delegation' } })).toMatchObject({ type: 'session.delegation.created', delegation: { id: 'item_c' } })
    expect(decodeServerEvent({ type: 'delegation.created', item: { id: 'item_d', target: 'server', type: 'delegation' } })).toEqual({ type: 'delegation.ignored' })
    const own = { type: 'session.input_transcript.delta', delta: ' Hi' }
    expect(decodeServerEvent(own)).toBe(own)
  })
})
