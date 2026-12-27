/** Port of UsualUITests/CallRecognitionTests.swift, and a whole on-device call (VoiceCall.swift) against made-up ears. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { CallThread } from '@/model/voice/callThread'
import type { CallMicrophone } from '@/model/voice/gatewayCall'
import { afterRecognition, OnDeviceCall } from '@/model/voice/onDeviceCall'
import { FakeSpeech } from './fakeSpeech'

let ids = 0
const item = (content: TranscriptItem['content']): TranscriptItem => ({ id: ++ids, content, rowId: null, reactions: [], date: null })

class FakeThread implements CallThread {
  canSend = true
  isRunning = false
  draft = ''
  needsYou = false
  items: TranscriptItem[] = []
  sent: Array<[string, boolean]> = []
  stopped = 0
  send(text: string, spoken = false) {
    this.sent.push([text, spoken])
    this.items.push(item({ kind: 'user', text }))
    this.isRunning = true
  }
  stop() {
    this.stopped++
    this.isRunning = false
  }
  answers(text: string) {
    this.draft = ''
    this.items.push(item({ kind: 'assistant', text } as TranscriptItem['content']))
    this.isRunning = false
  }
  async delegate() {}
  history() {
    return []
  }
}

const failedToStart = { domain: 'kLSRErrorDomain', code: 300, reason: 'No model' }
const silence = { domain: 'kAFAssistantErrorDomain', code: 1110, reason: 'No speech' }

describe('when a recognition ends', () => {
  it('listens again after a final result, silence, or an error that follows words', () => {
    expect(afterRecognition(null, true, true).then).toBe('listenAgain')
    expect(afterRecognition(silence, false, true).then).toBe('listenAgain')
    expect(afterRecognition(failedToStart, true, false).then).toBe('listenAgain')
  })
  it('tries Apple’s servers, then ends the call rather than fail again and again', () => {
    expect(afterRecognition(failedToStart, false, true).then).toBe('useServer')
    expect(afterRecognition(failedToStart, false, false)).toEqual({
      then: 'fail',
      message: 'Speech recognition couldn’t start (No model). Turn on Dictation in System Settings › Keyboard, or pick another language.'
    })
  })
})

describe('OnDeviceCall', () => {
  let speech: FakeSpeech
  let thread: FakeThread
  let microphone: CallMicrophone & { level: number; decibels: number; goes: boolean; closed: boolean; cancelsEcho: boolean }
  let played: number[]
  let player: { isSpeaking: boolean; playPCM16: (pcm: Uint8Array, rate: number) => void; stopSpeaking: () => void }
  let speaking: { language: string; voice: string; speed: number; subscribe: (heard: () => void) => () => void }
  let settingsChanged: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    speech = new FakeSpeech()
    thread = new FakeThread()
    played = []
    microphone = { onPCM: null, level: 0, decibels: -60, muted: false, cancelsEcho: true, goes: true, closed: false, context: {} as AudioContext, keepListening: () => microphone.goes, close: () => (microphone.closed = true) } as never
    player = { isSpeaking: false, playPCM16: (_, rate) => played.push(rate), stopSpeaking: () => (played = []) }
    settingsChanged = () => undefined
    speaking = { language: '', voice: 'samantha', speed: 1.25, subscribe: (heard) => ((settingsChanged = heard), () => undefined) }
  })
  afterEach(() => vi.useRealTimers())

  const begin = async () => {
    const call = new OnDeviceCall({ thread, speech, speaking, openMicrophone: async () => microphone, makePlayer: () => player })
    await call.start()
    return call
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('sends what you say when you pause, and reads the reply as it’s written', async () => {
    const call = await begin()
    expect(call.phase.kind).toBe('listening')
    expect(speech.last.options).toEqual({ language: null, onDevice: true })
    microphone.onPCM!(new Uint8Array(320))
    expect(speech.last.heardBytes).toBe(320)
    speech.last.hears('Did the')
    await pass(900)
    speech.last.hears('Did the backup finish')
    expect([call.heard, call.ear]).toEqual(['Did the backup finish', 'hearing'])
    await pass(1_000)
    expect(thread.sent).toEqual([])
    await pass(200)
    expect(thread.sent).toEqual([['Did the backup finish', true]])
    expect([call.phase.kind, call.heard]).toEqual(['thinking', ''])
    // It listens for the next thing meanwhile.
    expect(speech.hearings).toHaveLength(2)

    thread.draft = 'It did. The restore worked too'
    await pass(100)
    expect(call.phase.kind).toBe('speaking')
    expect(speech.said).toEqual([{ text: 'It did.', language: null, voice: 'samantha', speed: 1.25 }])
    thread.answers('It did. The restore worked too.')
    await pass(100)
    // One sentence at a time: asked for the next sooner, the Mac cuts this one short.
    expect(speech.said).toHaveLength(1)
    speech.finishSaying()
    await pass(0)
    expect(speech.said.map(({ text }) => text)).toEqual(['It did.', 'The restore worked too.'])
    expect(played).toEqual([22_050])
    player.isSpeaking = true
    speech.finishSaying()
    await pass(300)
    expect(call.phase.kind).toBe('speaking')
    player.isSpeaking = false
    await pass(100)
    expect(call.phase.kind).toBe('listening')
    expect(call.transcript.map(({ fromYou, text }) => [fromYou, text])).toEqual([
      [true, 'Did the backup finish'],
      [false, 'It did. The restore worked too.']
    ])
  })

  it('is cut off by a couple of words, not by one that may be its own echo', async () => {
    const call = await begin()
    speech.last.hears('Tell me everything')
    await pass(1_100)
    thread.draft = 'There’s a lot. It starts'
    await pass(100)
    speech.last.hears('There')
    expect([call.phase.kind, thread.stopped]).toEqual(['speaking', 0])
    speech.last.hears('Never mind')
    expect([call.phase.kind, thread.stopped, speech.hushed, played]).toEqual(['listening', 1, 1, []])
    await pass(1_100)
    expect(thread.sent.map(([text]) => text)).toEqual(['Tell me everything', 'Never mind'])
  })

  it('takes turns where the browser can’t cancel echo', async () => {
    microphone.cancelsEcho = false
    const call = await begin()
    speech.last.hears('Tell me everything')
    await pass(1_100)
    const during = speech.last
    thread.answers('There’s a lot.')
    await pass(100)
    expect([call.phase.kind, during.stopped]).toEqual(['speaking', true])
    speech.finishSaying()
    await pass(100)
    expect(call.phase.kind).toBe('listening')
    expect(speech.last).not.toBe(during)
    expect(speech.last.stopped).toBe(false)
  })

  it('listens again after silence, moves to Apple’s servers without a model, and then gives up', async () => {
    const call = await begin()
    speech.last.ends('', silence)
    expect(speech.hearings).toHaveLength(2)
    expect(speech.last.options.onDevice).toBe(true)
    speech.last.ends('', failedToStart)
    expect(speech.last.options.onDevice).toBe(false)
    speech.last.ends('', failedToStart)
    expect(call.phase).toMatchObject({ kind: 'failed' })
    expect(speech.hearings).toHaveLength(3)
    expect(microphone.closed).toBe(true)
  })

  it('hears a new language from when you choose it, on the device again', async () => {
    const call = await begin()
    speech.last.ends('', failedToStart)
    speaking.language = 'sv-SE'
    settingsChanged()
    expect(speech.last.options).toEqual({ language: 'sv-SE', onDevice: true })
    expect(call.hearingLanguage).toBe('Swedish (Sweden)')
    const { length } = speech.hearings
    speaking.speed = 2
    settingsChanged()
    expect(speech.hearings).toHaveLength(length)
  })

  it('says when there’s sound and no words', async () => {
    const call = await begin()
    await pass(1_000)
    microphone.decibels = -30
    await pass(5_000)
    expect(call.notice).toBeNull()
    await pass(2_000)
    expect(call.notice).toBe('notHeard')
    speech.last.hears('Hello')
    expect(call.notice).toBeNull()
    call.end()
  })

  it('ends with why: what’s off, no recognizer, a microphone that stopped, a chat that went', async () => {
    speech.off = 'speech'
    expect((await begin()).phase).toMatchObject({ kind: 'failed', message: expect.stringContaining('Speech Recognition') })
    expect(speech.hearings).toHaveLength(0)
    speech.off = null
    speech.problem = 'unavailable'
    const none = await begin()
    await pass(0)
    expect(none.phase).toEqual({ kind: 'failed', message: 'Speech recognition isn’t available on this device right now.' })
    speech.problem = null
    const stopped = await begin()
    microphone.goes = false
    await pass(100)
    expect(stopped.phase).toMatchObject({ kind: 'failed', message: expect.stringContaining('The microphone stopped') })
    microphone.goes = true
    const alone = await begin()
    thread.canSend = false
    speech.last.hears('Hello there')
    await pass(1_100)
    expect(alone.phase).toEqual({ kind: 'failed', message: 'The chat disconnected. Call again when it’s back.' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('hung up while macOS asks, never opens the microphone', async () => {
    let answer = () => {}
    speech.allow = () => new Promise((resolve) => (answer = () => resolve(null)))
    let opened = false
    const call = new OnDeviceCall({ thread, speech, speaking, openMicrophone: async () => ((opened = true), microphone), makePlayer: () => player })
    const starting = call.start()
    call.end()
    answer()
    await starting
    expect([call.phase.kind, opened]).toEqual(['ended', false])
  })
})
