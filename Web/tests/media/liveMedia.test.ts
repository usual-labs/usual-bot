/** Port of UsualUITests/LiveCallPageTests.swift: the call's media against a fake peer connection and data channel, on both dialects. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveMedia, type LiveMessage } from '@/model/voice/liveMedia'

type Listeners = Record<string, (event: unknown) => void>

class FakePeer {
  static last: FakePeer
  iceGatheringState = 'complete'
  connectionState = 'new'
  iceConnectionState = 'new'
  localDescription = { sdp: 'v=0' }
  listeners: Listeners = {}
  sent: Array<Record<string, unknown>> = []
  channelListeners: Listeners = {}
  channel = {
    readyState: 'connecting',
    addEventListener: (type: string, run: (event: unknown) => void) => (this.channelListeners[type] = run),
    send: (raw: string) => this.sent.push(JSON.parse(raw)),
    close: () => undefined
  }
  constructor() {
    FakePeer.last = this
  }
  addEventListener(type: string, run: (event: unknown) => void) {
    this.listeners[type] = run
  }
  addTrack() {}
  createDataChannel() {
    return this.channel
  }
  createOffer = async () => ({})
  setLocalDescription = async () => undefined
  setRemoteDescription = async () => undefined
  close() {}
}

class FakeAudio {
  static last: FakeAudio
  muted = false
  srcObject: unknown = null
  constructor() {
    FakeAudio.last = this
  }
  play = async () => undefined
  pause() {}
}

let stopped = 0
beforeEach(() => {
  vi.useFakeTimers()
  stopped = 0
  const track = { enabled: true, stop: () => stopped++, addEventListener: () => undefined }
  vi.stubGlobal('RTCPeerConnection', FakePeer)
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('MediaStream', class {})
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getAudioTracks: () => [track], getTracks: () => [track] }) } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function open(protocol: string | null, greeting = '') {
  const posted: LiveMessage[] = []
  const media = new LiveMedia((message) => posted.push(message))
  await media.offer()
  await media.answer('v=0 answer', protocol, greeting)
  const peer = FakePeer.last
  peer.channel.readyState = 'open'
  peer.channelListeners.open?.({})
  const frames = (count: number, run: () => void) => {
    for (let index = 0; index < count; index++) {
      vi.advanceTimersByTime(100)
      run()
    }
  }
  return {
    media,
    peer,
    sent: peer.sent,
    receive: (frame: object) => peer.channelListeners.message!({ data: JSON.stringify(frame) }),
    hear: (rms: number, count: number) => frames(count, () => media.micFrame(rms)),
    voiceBack: (peak: number, count: number) => frames(count, () => media.voiceFrame(peak)),
    arrive: () => peer.listeners.track!({ track: {} }),
    of: <T extends LiveMessage['type']>(type: T) => posted.filter((message): message is Extract<LiveMessage, { type: T }> => message.type === type)
  }
}
const subscription = 'frameless_bidi'
const started = { type: 'session.started' }

describe('LiveMedia', () => {
  it('captions, hands off and answers on the delegation, on a subscription’s call', async () => {
    const call = await open(subscription)
    call.receive({ type: 'input_transcript.added', start_ms: 0, end_ms: 400, item: { text: ' Check the' } })
    call.receive({ type: 'input_transcript.added', start_ms: 400, end_ms: 900, item: { text: ' backups' } })
    call.receive({ type: 'delegation.created', item: { id: 'item_1', target: 'client', type: 'delegation' } })
    expect(call.of('transcript').map(({ text }) => text)).toEqual([' Check the', ' backups'])
    expect(call.of('delegation')).toEqual([{ type: 'delegation', id: 'item_1', prompt: 'Check the backups', context: 'User: Check the backups' }])
    call.media.speak('item_1', 'They finished.')
    expect(call.sent).toMatchObject([{ type: 'delegation.context.append', delegation_item_id: 'item_1', channel: 'speakable' }])
  })

  it('refuses a dialect it doesn’t know instead of opening a silent call', async () => {
    const call = await open('frameless_bidi_v2')
    expect(call.of('unsupported')).toHaveLength(1)
    expect(call.of('closed')).toHaveLength(1)
  })

  it('ends only for a sign-in or limit error, and only before words', async () => {
    const errors: Array<[object, boolean, string]> = [
      [{ error: { type: 'authentication_error', code: 'invalid_api_key' } }, true, 'signin'],
      [{ code: 'invalid_api_key', message: 'Incorrect API key' }, true, 'signin'],
      [{ code: 'rate_limit_exceeded' }, true, 'limit'],
      [{ error: { type: 'insufficient_quota', code: 'insufficient_quota' } }, true, 'limit'],
      [{ error: { type: 'server_error', code: 'server_error', message: 'boom' } }, false, '']
    ]
    for (const [frame, fatal, ends] of errors) {
      const call = await open('')
      call.receive({ type: 'error', ...frame })
      expect(call.of('error').map((error) => [error.fatal, error.ends])).toEqual([[fatal, ends]])
    }
    const talking = await open('')
    talking.receive({ type: 'session.input_transcript.delta', delta: ' Hello', end_ms: 500 })
    talking.receive({ type: 'error', error: { type: 'insufficient_quota' } })
    expect(talking.of('error')[0]).toMatchObject({ fatal: false, ends: 'limit' })
  })

  it('names the event a refusal was about', async () => {
    const call = await open(subscription)
    call.media.speak(null, 'Hi.')
    call.receive({ type: 'error', error: { type: 'invalid_request_error', code: 'invalid_value', event_id: 'say_1' } })
    expect(call.of('error')[0]).toMatchObject({ rejected: 'session.context.append', fatal: false })
  })

  it('greets once, when the session starts or soon after the channel opens', async () => {
    const first = await open(subscription, 'Hi there.')
    expect(first.sent).toEqual([])
    vi.advanceTimersByTime(500)
    first.receive(started)
    first.receive(started)
    vi.advanceTimersByTime(5_000)
    expect(first.sent).toHaveLength(1)

    const never = await open(subscription, 'Hi there.')
    vi.advanceTimersByTime(1_999)
    expect(never.sent).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(never.sent).toHaveLength(1)

    // The Live API's start is its event, never a guess.
    const key = await open('', 'Hi there.')
    vi.advanceTimersByTime(5_000)
    expect(key.sent).toHaveLength(0)
    key.receive(started)
    expect(key.sent).toMatchObject([{ type: 'session.commentary.append', delegation_id: null, content: 'Hi there.' }])
  })

  it('says so when nothing answers 12 seconds after the later of the greeting and your words', async () => {
    const greeted = await open(subscription, 'Hi there.')
    vi.advanceTimersByTime(2_000 + 11_999)
    expect(greeted.of('silent')).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(greeted.of('silent')).toHaveLength(1)

    const late = await open('')
    late.receive(started)
    vi.advanceTimersByTime(19_500)
    late.hear(0.1, 5)
    vi.advanceTimersByTime(11_999)
    expect(late.of('silent')).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(late.of('silent')).toHaveLength(1)
  })

  it('leaves alone a call that answers, a quiet room, and a voice without transcripts', async () => {
    const quiet = await open('')
    quiet.receive(started)
    quiet.hear(0.01, 600)
    vi.advanceTimersByTime(60_000)
    expect(quiet.of('silent')).toHaveLength(0)

    const voice = await open(subscription, 'Hi there.')
    voice.receive(started)
    vi.advanceTimersByTime(3_000)
    voice.voiceBack(0.3, 5)
    vi.advanceTimersByTime(60_000)
    expect(voice.of('silent')).toHaveLength(0)

    const hiss = await open(subscription, 'Hi there.')
    hiss.receive(started)
    hiss.voiceBack(0.05, 50)
    hiss.voiceBack(0.3, 4)
    hiss.voiceBack(0, 1)
    vi.advanceTimersByTime(12_000)
    expect(hiss.of('silent')).toHaveLength(1)

    const answers = await open(subscription, 'Hi there.')
    answers.hear(0.1, 10)
    answers.receive({ type: 'output_transcript.added', end_ms: 400, item: { text: ' Hi there.' } })
    vi.advanceTimersByTime(60_000)
    expect(answers.of('silent')).toHaveLength(0)
  })

  it('keeps the voice muted until the session shows it’s live', async () => {
    const call = await open(subscription, 'Hi there.')
    call.arrive()
    vi.advanceTimersByTime(2_000)
    // The open channel isn't enough, nor an error.
    call.receive({ type: 'error', error: { code: 'rate_limited' } })
    expect(FakeAudio.last.muted).toBe(true)
    call.receive({ type: 'output_transcript.added', end_ms: 200, item: { text: ' Hi' } })
    expect(FakeAudio.last.muted).toBe(false)
  })

  it('goes quiet at once when you hang up', async () => {
    const call = await open('')
    call.arrive()
    call.receive(started)
    call.media.close()
    expect(FakeAudio.last.muted).toBe(true)
    expect(stopped).toBeGreaterThan(0)
    expect(call.sent.map(({ type }) => type)).toEqual(['session.close'])
    call.receive({ type: 'session.output_transcript.delta', delta: ' Still here', end_ms: 500 })
    expect(call.of('transcript')).toHaveLength(0)
    call.receive({ type: 'session.closed', reason: 'client_closed' })
    expect(call.of('closed')).toEqual([{ type: 'closed', reason: 'client_closed' }])
  })
})
