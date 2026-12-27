import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { GatewayCall, TurnTap, type CallMicrophone } from '@/model/voice/gatewayCall'
import type { CallThread } from '@/model/voice/callThread'
import { floatToPCM16 } from '@/model/voice/pcm16'
import { GatewaySpeaker } from '@/model/voice/speech'
import { GatewayTranscriber } from '@/model/voice/transcription'
import { fakeHTTP, settle } from './fakes'
import { socketFactory } from './fakeSocket'

class FakeThread implements CallThread {
  canSend = true
  isRunning = false
  draft = ''
  needsYou = false
  items: TranscriptItem[] = []
  sent: string[] = []
  spoken: boolean[] = []
  stopped = 0
  send(text: string, spoken = false) {
    this.sent.push(text)
    this.spoken.push(spoken)
    this.items.push(item({ kind: 'user', text }))
    this.isRunning = true
  }
  stop() {
    this.stopped++
    this.isRunning = false
  }
  async delegate() {}
  history() {
    return []
  }
}

let ids = 0
const item = (content: TranscriptItem['content']): TranscriptItem => ({ id: ++ids, content, rowId: null, reactions: [], date: null })

function fakeMicrophone(): CallMicrophone & { closed: boolean } {
  return { onPCM: null, level: 0, muted: false, cancelsEcho: true, keepListening: () => true, close() {}, context: {} as AudioContext, closed: false } as never
}

const voice = (seconds: number, rate: number) => floatToPCM16(Float32Array.from({ length: Math.round(seconds * rate) }, (_, index) => 0.5 * Math.sin((2 * Math.PI * 220 * index) / rate)))

describe('TurnTap', () => {
  it('starts a turn with the half second before it, and gives the turn’s audio at the end', () => {
    const tap = new TurnTap()
    for (let index = 0; index < 40; index++) tap.add(new Uint8Array(1_000).fill(index))
    const pushed: Uint8Array[] = []
    tap.begin({ push: (pcm) => pushed.push(pcm) })
    expect(pushed[0]!.length).toBe(TurnTap.prerollBytes)
    expect(pushed[0]![pushed[0]!.length - 1]).toBe(39)
    tap.add(new Uint8Array(500))
    expect(pushed).toHaveLength(2)
    expect(tap.end().length).toBe(TurnTap.prerollBytes + 500)
    expect(tap.end().length).toBe(0)
  })
})

describe('GatewayCall', () => {
  afterEach(() => vi.restoreAllMocks())

  it('hears a turn, sends the gateway’s words, and speaks the reply as it’s written', async () => {
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const sockets = socketFactory()
    const http = fakeHTTP({ 'POST /api/audio/stt-lease?profile=ops': () => ({}), 'POST /api/audio/tts-lease?profile=ops': () => ({}) })
    const options = { gatewayId: 'gw', http: () => http, makeSocket: sockets }
    const thread = new FakeThread()
    const microphone = fakeMicrophone()
    const played: Array<{ bytes: number; rate: number }> = []
    const player = { isSpeaking: false, playPCM16: (pcm: Uint8Array, rate: number) => played.push({ bytes: pcm.length, rate }), playClip: async () => true, stopSpeaking: () => undefined }
    const call = new GatewayCall({
      thread,
      profile: 'ops',
      transcriber: new GatewayTranscriber(options),
      speaker: new GatewaySpeaker(options),
      openMicrophone: async () => microphone,
      makePlayer: () => player
    })
    await call.start()
    expect(call.phase.kind).toBe('listening')
    expect(http.calls).toEqual(['POST /api/audio/stt-lease?profile=ops', 'POST /api/audio/tts-lease?profile=ops'])
    const step = (seconds: number, level: number) => {
      for (let time = 0; time < seconds; time += 0.05) {
        clock += 50
        microphone.level = level
        call.tick()
      }
    }

    // The room's quiet, then you talk: a turn starts, with your audio going to the transcribe stream.
    step(0.6, 0)
    step(0.3, 0.8)
    const turn = sockets.last
    expect(turn.query.get('path')).toBe('/api/audio/transcribe-stream')
    expect(turn.query.get('profile')).toBe('ops')
    microphone.onPCM?.(voice(1, 16_000))
    turn.open()
    expect(turn.sent[0]).toBe(JSON.stringify({ sample_rate: 16_000 }))
    turn.receive(JSON.stringify({ type: 'partial', text: 'check the' }))
    expect(call.heard).toBe('check the')

    // You stop: the final words become the message.
    step(1.3, 0.05)
    expect(call.phase.kind).toBe('thinking')
    expect(turn.sent.at(-1)).toBe(JSON.stringify({ eos: true }))
    turn.receive(JSON.stringify({ type: 'final', transcript: 'check the backups' }))
    await settle()
    await settle()
    expect(thread.sent).toEqual(['check the backups'])
    // Asked for as an answer to be said.
    expect(thread.spoken).toEqual([true])
    expect(call.transcript.map((line) => [line.fromYou, line.text])).toEqual([[true, 'check the backups']])

    // The reply streams in and is spoken a sentence at a time.
    thread.items.push(item({ kind: 'assistant', text: 'The backup finished. It took four' }))
    step(0.05, 0)
    const speech = sockets.last
    expect(speech.query.get('path')).toBe('/api/audio/speak-stream')
    thread.items[thread.items.length - 1] = item({ kind: 'assistant', text: 'The backup finished. It took four minutes.' })
    thread.isRunning = false
    step(0.05, 0)
    speech.open()
    expect(speech.sent).toEqual([JSON.stringify({ text: 'The backup finished.' }), JSON.stringify({ text: 'It took four minutes.' }), JSON.stringify({ done: true })])
    expect(call.transcript.at(-1)).toMatchObject({ fromYou: false, text: 'The backup finished. It took four minutes.' })
    speech.receive(JSON.stringify({ type: 'start', sample_rate: 24_000 }))
    speech.receive(voice(0.25, 24_000))
    expect(call.phase.kind).toBe('speaking')
    expect(played[0]).toMatchObject({ rate: 24_000 })
    speech.receive(JSON.stringify({ type: 'end' }))
    step(0.05, 0)
    expect(call.phase.kind).toBe('listening')

    call.end()
    expect(call.phase.kind).toBe('ended')
    expect(http.calls.slice(-2)).toEqual(['POST /api/audio/stt-lease?profile=ops', 'POST /api/audio/tts-lease?profile=ops'])
  })

  it('stops a reply that comes back as noise rather than play it', async () => {
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const sockets = socketFactory()
    const options = { gatewayId: 'gw', http: () => fakeHTTP({}), makeSocket: sockets }
    const thread = new FakeThread()
    const microphone = fakeMicrophone()
    const played: number[] = []
    const call = new GatewayCall({
      thread,
      profile: 'ops',
      transcriber: new GatewayTranscriber(options),
      speaker: new GatewaySpeaker(options),
      openMicrophone: async () => microphone,
      makePlayer: () => ({ isSpeaking: false, playPCM16: (pcm) => played.push(pcm.length), playClip: async () => true, stopSpeaking: () => undefined })
    })
    await call.start()
    const step = (seconds: number, level: number) => {
      for (let time = 0; time < seconds; time += 0.05) {
        clock += 50
        microphone.level = level
        call.tick()
      }
    }
    step(0.6, 0)
    step(0.3, 0.8)
    sockets.last.open()
    step(1.3, 0)
    sockets.last.receive(JSON.stringify({ type: 'final', transcript: 'hello' }))
    await settle()
    await settle()
    thread.items.push(item({ kind: 'assistant', text: 'Hi there.' }))
    thread.isRunning = false
    step(0.05, 0)
    const speech = sockets.last
    speech.open()
    const noise = new Uint8Array(24_000)
    for (let index = 0; index < noise.length; index++) noise[index] = (index * 7919 + 13) % 256
    speech.receive(noise)
    expect(played).toEqual([])
    expect(call.phase.kind).toBe('failed')
  })

  /** A call with a fake microphone, `run` seconds of it at a loudness in dB. */
  async function callIn(room: number) {
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const sockets = socketFactory()
    const options = { gatewayId: 'gw', http: () => fakeHTTP({}), makeSocket: sockets }
    const thread = new FakeThread()
    const microphone = { ...fakeMicrophone(), decibels: room }
    const call = new GatewayCall({
      thread,
      profile: 'ops',
      transcriber: new GatewayTranscriber(options),
      speaker: new GatewaySpeaker(options),
      openMicrophone: async () => microphone,
      makePlayer: () => ({ isSpeaking: false, playPCM16: () => undefined, playClip: async () => true, stopSpeaking: () => undefined })
    })
    await call.start()
    const run = (seconds: number, decibels: number) => {
      for (let time = 0; time < seconds; time += 0.05) {
        clock += 50
        microphone.decibels = decibels
        call.tick()
      }
    }
    run(1, room)
    return { call, thread, sockets, run }
  }

  it('says it didn’t catch a turn with no words, and what to do after two', async () => {
    const { call, sockets, run } = await callIn(-60)
    for (const [turn, notice] of [
      [1, null],
      [2, 'noWords']
    ] as const) {
      run(0.5, -35)
      expect(call.ear).toBe('hearing')
      sockets.last.open()
      run(1.3, -60)
      sockets.last.receive(JSON.stringify({ type: 'final', transcript: '' }))
      await settle()
      await settle()
      expect(call.phase.kind).toBe('listening')
      expect([turn, call.ear, call.notice]).toEqual([turn, 'missed', notice])
      run(3.1, -60)
      expect(call.ear).toBe('waiting')
    }
    call.end()
  })

  it('says so when it hears sound but no voice', async () => {
    const { call, run } = await callIn(-62)
    // Louder than the room, not loud enough over it to be you.
    for (let second = 0; second < 8; second++) {
      run(0.8, -53)
      run(0.2, -62)
    }
    expect(call.notice).toBe('notHeard')
    call.end()
  })

  it('hears nothing while muted', async () => {
    const { call, sockets, run } = await callIn(-60)
    call.muted = true
    run(2, -20)
    expect(sockets.sockets).toHaveLength(0)
    call.end()
  })
})
