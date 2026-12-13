/**
 * Port of HermesKitTests/SpokenAudioTests.swift's Fish Audio cases (src/model/chat/spokenAudio.ts)
 * and RosterTests.swift's preview of one.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describe, expect, it } from 'vitest'
import { deliveredSpeech, isSpeechFile, speechTranscripts } from '@/model/chat/spokenAudio'
import { ThreadState } from '@/model/chat/threadState'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { plainPreview } from '@/model/roster/profileRow'

const event = (type: string, payload: Record<string, unknown>) => ({ type, payload }) as unknown as GatewayEvent
const items = (contents: TranscriptItem['content'][]): TranscriptItem[] => contents.map((content, id) => ({ id, content, reactions: [] }) as unknown as TranscriptItem)

describe('Fish Audio', () => {
  // Fish Audio's plugin speaks with its own tool, names the file itself, and leaves out
  // `[[audio_as_voice]]` on surfaces it counts as local (a TestFlight report, 2026-12-11).
  it("counts fish_speak's clip as a voice memo with its transcript", () => {
    const file = '/c/fish-1d7c649008b1.ogg'
    const state = new ThreadState()
    state.apply(event('message.start', {}))
    state.apply(event('tool.start', { tool_id: 't1', name: 'fish_speak', args: { text: '早上好。' } }))
    state.apply(event('tool.complete', { tool_id: 't1', name: 'fish_speak', args: { text: '早上好。' }, result: { file_path: file, media_tag: `MEDIA:${file}`, delivery: 'voice' } }))
    state.apply(event('message.complete', { text: `Here.\nMEDIA:${file}` }))
    const reply = state.items.findIndex((item) => item.content.kind === 'assistant')
    expect(speechTranscripts(state.items, reply, [file])).toEqual({ [file]: '早上好。' })
  })

  it("recognises Fish Audio's file names", () => {
    expect(isSpeechFile('/home/h/.hermes/audio_cache/fish-1d7c649008b1.ogg')).toBe(true)
    expect(isSpeechFile('/home/h/.hermes/audio_cache/fish-0a1b2c3d4e5f.mp3')).toBe(true)
    expect(isSpeechFile('/home/h/music/fish-and-chips.mp3')).toBe(false)
    expect(isSpeechFile('/home/h/music/fish-1d7c.ogg')).toBe(false)
  })

  it('makes a bare Fish Audio path a player', () => {
    const fish = '/Users/me/.hermes/audio_cache/fish-1d7c649008b1.ogg'
    const text = `Saved to: ${fish}`
    const list = items([
      { kind: 'user', text: 'Say hello' },
      { kind: 'assistant', text }
    ])
    expect(deliveredSpeech(text, list, 1)).toBe(`MEDIA:${fish}`)
  })

  it('previews a reply naming one as a voice memo', () => {
    expect(plainPreview('MEDIA:/Users/me/.hermes/audio_cache/fish-1d7c649008b1.ogg')).toBe('Voice memo')
  })
})
