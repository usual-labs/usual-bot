import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { Dictation } from '@/model/voice/dictation'
import { placingWords, showingWords } from '@/model/voice/dictationGateway'
import { floatToPCM16 } from '@/model/voice/pcm16'
import { SpeechStream, readSpeechMessage, type SpeechEvent } from '@/model/voice/speech'
import { GatewayTranscriber, readStreamMessage, transcriptionProblem, TranscriptionStream } from '@/model/voice/transcription'
import { fakeHTTP, settle } from './fakes'
import { socketFactory } from './fakeSocket'

describe('transcription stream', () => {
  it('says the sample rate, then sends what was recorded, then the end; partial words come back as they’re heard', async () => {
    const sockets = socketFactory()
    const partial: string[] = []
    const stream = new TranscriptionStream(() => sockets('/x'), (words) => partial.push(words))
    stream.push(new Uint8Array([1, 2]))
    const socket = sockets.last
    socket.open()
    expect(socket.sent[0]).toBe(JSON.stringify({ sample_rate: 16_000 }))
    expect(socket.sent[1]).toEqual(new Uint8Array([1, 2]))
    stream.push(new Uint8Array([3, 4]))
    socket.receive(JSON.stringify({ type: 'partial', text: 'check the' }))
    const words = stream.finish()
    expect(socket.sent.at(-1)).toBe(JSON.stringify({ eos: true }))
    socket.receive(JSON.stringify({ type: 'final', transcript: ' check the backups ' }))
    expect(await words).toBe('check the backups')
    expect(partial).toEqual(['check the'])
    expect(socket.closedWith).toBe(1000)
  })

  it('gives null when the gateway can’t stream, so the recording is uploaded instead', async () => {
    const sockets = socketFactory()
    const stream = new TranscriptionStream(() => sockets('/x'), () => undefined)
    sockets.last.open()
    sockets.last.receive(JSON.stringify({ type: 'error', message: 'streaming STT is not configured' }))
    expect(await stream.finish()).toBeNull()
    expect(await new TranscriptionStream(() => null, () => undefined).finish()).toBeNull()
  })

  it('reads the stream’s messages', () => {
    expect(readStreamMessage('{"type":"partial","text":"hi"}')).toEqual({ type: 'partial', text: 'hi' })
    expect(readStreamMessage('nonsense')).toEqual({ type: 'unknown' })
  })

  it('uploads a recording as a data URL for the Bot’s profile', async () => {
    let body: unknown
    const http = fakeHTTP({
      'POST /api/audio/transcribe?profile=forge': (sent) => {
        body = sent
        return { transcript: ' hello there ' }
      }
    })
    const transcriber = new GatewayTranscriber({ gatewayId: 'gw', http: () => http, makeSocket: socketFactory() })
    expect(await transcriber.transcribe(new Uint8Array([1, 2, 3]), 'audio/webm', 'forge')).toBe('hello there')
    expect(body).toEqual({ data_url: 'data:audio/webm;base64,AQID', mime_type: 'audio/webm' })
  })

  it('names Hermes’s refusals in plain words, without an on-device choice the web doesn’t have', () => {
    const disabled = new GatewayHTTPFailure(400, 'Bad request', { detail: 'STT is disabled in config' })
    expect(transcriptionProblem(disabled)).toBe('Speech-to-text is off on this gateway. Turn it on in Hermes to dictate.')
    const old = new GatewayHTTPFailure(404, 'Not found', { detail: 'Not Found' })
    expect(transcriptionProblem(old, 'call')).toBe('Update Hermes on your gateway to use voice calls.')
    expect(transcriptionProblem(new Error('x'))).not.toMatch(/on-device/i)
    // Where the device can hear by itself, a call says so; the message box has no such button.
    expect(transcriptionProblem(old, 'call', true)).toBe('Update Hermes to use Gateway calls, or use On-device.')
    expect(transcriptionProblem(disabled, 'dictation', true)).not.toMatch(/on-device/i)
  })
})

describe('speech stream', () => {
  it('queues sentences until it opens, joins odd-sized audio, and ends', () => {
    const sockets = socketFactory()
    const events: SpeechEvent[] = []
    const speech = new SpeechStream(() => sockets('/x'), (event) => events.push(event))
    speech.say('Hello.')
    speech.done()
    const socket = sockets.last
    socket.open()
    expect(socket.sent).toEqual([JSON.stringify({ text: 'Hello.' }), JSON.stringify({ done: true })])
    socket.receive(JSON.stringify({ type: 'start', sample_rate: 22_050 }))
    socket.receive(new Uint8Array([1, 2, 3]))
    socket.receive(new Uint8Array([4]))
    socket.receive(JSON.stringify({ type: 'end' }))
    expect(events).toEqual([{ type: 'start', sampleRate: 22_050 }, { type: 'pcm', pcm: new Uint8Array([1, 2]) }, { type: 'pcm', pcm: new Uint8Array([3, 4]) }, { type: 'end' }])
  })

  it('falls back to whole clips when the socket closes before any audio', () => {
    const sockets = socketFactory()
    const events: SpeechEvent[] = []
    new SpeechStream(() => sockets('/x'), (event) => events.push(event))
    sockets.last.closeFromServer(4401)
    expect(events).toEqual([{ type: 'fallback' }])
  })

  it('ends rather than hang when the socket closes after some audio', () => {
    const sockets = socketFactory()
    const events: SpeechEvent[] = []
    new SpeechStream(() => sockets('/x'), (event) => events.push(event))
    sockets.last.open()
    sockets.last.receive(new Uint8Array([1, 2]))
    sockets.last.closeFromServer(1000)
    expect(events.at(-1)).toEqual({ type: 'end' })
  })

  it('reads 24 kHz unless the gateway says otherwise', () => {
    expect(readSpeechMessage('{"type":"start"}')).toEqual({ type: 'start', sampleRate: 24_000 })
  })
})

describe('box merging', () => {
  it('shows live words after what was in the box, until you type', () => {
    expect(showingWords('check the', 'Hi', 'Hi', null)).toBe('Hi check the')
    expect(showingWords('check the backups', 'Hi', 'Hi check the', 'Hi check the')).toBe('Hi check the backups')
    expect(showingWords('more', 'Hi', 'Hi check the!', 'Hi check the')).toBeNull()
  })

  it('places the final words in place of the live ones, keeping typing after them', () => {
    expect(placingWords('check the backups.', 'Hi', 'Hi check the backups', 'Hi check the backups')).toBe('Hi check the backups.')
    expect(placingWords('check it.', 'Hi', 'Hi check it ok', 'Hi check it')).toBe('Hi check it. ok')
    expect(placingWords('check it.', 'Hi', 'Hi check itself', 'Hi check it')).toBeNull()
    expect(placingWords('words', '', 'typed', null)).toBe('typed words')
    expect(placingWords('', 'Hi', 'Hi', null)).toBeNull()
  })
})

class FakeMicrophone {
  onPCM: ((pcm: Uint8Array) => void) | null = null
  onLevel: ((level: number) => void) | null = null
  seconds = 0
  closed = false
  recording: Blob | null = new Blob([new Uint8Array(100)], { type: 'audio/webm' })
  async stop() {
    this.closed = true
    return this.recording
  }
  close() {
    this.closed = true
  }
  speak(seconds: number) {
    this.seconds += seconds
    this.onPCM?.(floatToPCM16(new Float32Array(Math.round(seconds * 16_000))))
    this.onLevel?.(0.5)
  }
}

describe('Dictation', () => {
  let box = ''
  let microphone: FakeMicrophone
  beforeEach(() => {
    box = 'Hi'
    microphone = new FakeMicrophone()
  })
  afterEach(() => vi.useRealTimers())

  const make = (transcriber: GatewayTranscriber | null) =>
    new Dictation(
      () => transcriber,
      async () => microphone as never
    )
  const start = (dictation: Dictation) =>
    dictation.start(
      box,
      'forge',
      () => box,
      (text) => (box = text)
    )

  it('uploads the recording when the gateway can’t stream, and puts the words after the box’s text', async () => {
    const http = fakeHTTP({ 'POST /api/audio/transcribe?profile=forge': () => ({ transcript: 'check the backups' }) })
    const sockets = socketFactory()
    const transcriber = new GatewayTranscriber({ gatewayId: 'gw', http: () => http, makeSocket: sockets })
    const dictation = make(transcriber)
    start(dictation)
    expect(dictation.state.kind).toBe('starting')
    await settle()
    expect(dictation.state.kind).toBe('listening')
    expect(http.calls).toContain('POST /api/audio/stt-lease?profile=forge')
    microphone.speak(1)
    sockets.last.closeFromServer(4401)
    dictation.stop()
    expect(dictation.state.kind).toBe('transcribing')
    for (let index = 0; index < 5; index++) await settle()
    expect(box).toBe('Hi check the backups')
    expect(dictation.state.kind).toBe('idle')
    expect(microphone.closed).toBe(true)
  })

  it('shows words as the gateway hears them, and takes them back out on cancel', async () => {
    const sockets = socketFactory()
    const transcriber = new GatewayTranscriber({ gatewayId: 'gw', http: () => fakeHTTP({}), makeSocket: sockets })
    const dictation = make(transcriber)
    start(dictation)
    await settle()
    sockets.last.open()
    sockets.last.receive(JSON.stringify({ type: 'partial', text: 'check the' }))
    expect(box).toBe('Hi check the')
    dictation.cancel()
    expect(box).toBe('Hi')
    expect(dictation.state.kind).toBe('idle')
  })

  it('stops rather than write over what you type', async () => {
    const sockets = socketFactory()
    const transcriber = new GatewayTranscriber({ gatewayId: 'gw', http: () => fakeHTTP({}), makeSocket: sockets })
    const dictation = make(transcriber)
    start(dictation)
    await settle()
    dictation.boxChanged('Hi there')
    expect(dictation.state.kind).toBe('transcribing')
  })

  it('says why when the microphone is off', async () => {
    const dictation = new Dictation(
      () => new GatewayTranscriber({ gatewayId: 'gw', http: () => null, makeSocket: socketFactory() }),
      async () => {
        throw Object.assign(new Error('denied'), { name: 'NotAllowedError' })
      }
    )
    start(dictation)
    await settle()
    expect(dictation.state.kind).toBe('denied')
    dictation.dismissProblem()
    expect(dictation.state.kind).toBe('idle')
  })

  it('sends what you said once its last words are in, and not after ✕ or a failure', async () => {
    let answers = 0
    const http = fakeHTTP({
      'POST /api/audio/transcribe?profile=forge': () => {
        answers++
        if (answers === 1) throw new GatewayHTTPFailure(502, 'Bad Gateway', null)
        return { transcript: 'check the backups' }
      }
    })
    const sockets = socketFactory()
    const dictation = make(new GatewayTranscriber({ gatewayId: 'gw', http: () => http, makeSocket: sockets }))
    const sent: Array<[string, boolean]> = []
    const say = async () => {
      start(dictation)
      await settle()
      microphone.speak(1)
      sockets.last.closeFromServer(4401)
      dictation.sendOnceHeard(true, (queueing) => sent.push([box, queueing]))
      expect(dictation.sending).toBe(true)
      for (let index = 0; index < 5; index++) await settle()
    }
    // The gateway fails: nothing goes, and the recording waits for Try Again, which only fills the box.
    await say()
    expect(dictation.state.kind).toBe('failed')
    expect(dictation.retriable).toBe(true)
    expect([sent, dictation.sending]).toEqual([[], null])
    dictation.transcribeAgain()
    expect(dictation.state.kind).toBe('transcribing')
    for (let index = 0; index < 5; index++) await settle()
    expect(box).toBe('Hi check the backups')
    expect(sent).toEqual([])
    // It works: the words go, once.
    box = 'Hi'
    microphone = new FakeMicrophone()
    await say()
    expect(sent).toEqual([['Hi check the backups', true]])
    // ✕ meanwhile drops it.
    box = 'Hi'
    microphone = new FakeMicrophone()
    start(dictation)
    await settle()
    microphone.speak(1)
    dictation.sendOnceHeard(false, () => sent.push(['never', false]))
    dictation.cancel()
    for (let index = 0; index < 5; index++) await settle()
    expect(sent).toHaveLength(1)
    expect(box).toBe('Hi')
  })

  it('counts the time from when it listens, held once it stops', async () => {
    const dictation = make(new GatewayTranscriber({ gatewayId: 'gw', http: () => fakeHTTP({}), makeSocket: socketFactory() }))
    start(dictation)
    expect(dictation.listened()).toBeNull()
    await settle()
    const since = dictation.listenedSince!
    expect(dictation.listened(since + 12_000)).toBe(12)
    dictation.stop()
    expect(dictation.listened(since + 60_000)).toBeLessThan(5)
  })

  it('says it can’t start without the gateway', () => {
    const dictation = make(null)
    start(dictation)
    expect(dictation.state).toEqual({ kind: 'failed', message: 'Not connected to the gateway. Try again once it’s back.' })
  })

  it('keeps one waveform bar per interval, the loudest in it', () => {
    const dictation = make(null)
    ;(dictation as unknown as { state: { kind: string } }).state = { kind: 'listening' }
    dictation.hear(0.2, 100)
    dictation.hear(0.7, 120)
    dictation.hear(0.1, 200)
    expect(dictation.levels).toEqual([0.2, 0.7])
  })
})
