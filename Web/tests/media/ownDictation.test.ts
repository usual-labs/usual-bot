/**
 * Port of UsualUITests/DictationRecordingTests.swift and DictationTests.swift's utterances:
 * dictation this device hears itself. Apple's recognizer still gives its final words after it's
 * told to stop, so these check where words that arrive late go.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dictation } from '@/model/voice/dictation'
import { Utterances } from '@/model/voice/utterances'
import { FakeSpeech } from './fakeSpeech'
import { settle } from './fakes'

const microphone = () => ({
  onPCM: null as ((pcm: Uint8Array) => void) | null,
  onLevel: null as ((level: number) => void) | null,
  seconds: 0,
  goes: true,
  closed: false,
  keepListening() {
    return this.goes
  },
  stop: async () => null,
  close() {
    this.closed = true
  }
})

describe('utterances', () => {
  it('keeps what was said before a pause', () => {
    const spoken = new Utterances()
    spoken.adding('To be', false)
    spoken.adding('To be or not to be', true)
    expect(spoken.adding('I’m', false)).toBe('To be or not to be I’m')
    expect(spoken.adding('I’m talking after a while', true)).toBe('To be or not to be I’m talking after a while')
    // The final result repeats the last utterance.
    expect(spoken.adding('I’m talking after a while', false)).toBe('To be or not to be I’m talking after a while')
  })

  it('replaces the current utterance as it’s revised', () => {
    const spoken = new Utterances()
    spoken.adding('Two be or', false)
    expect(spoken.adding('To be or not', false)).toBe('To be or not')
    expect(spoken.adding('', false)).toBe('To be or not')
  })

  it('keeps a new utterance when the pause wasn’t reported', () => {
    const spoken = new Utterances()
    spoken.adding('I’m talking after a while', false)
    expect(spoken.adding('Just', false)).toBe('I’m talking after a while Just')
  })
})

describe('dictation on this device', () => {
  let box = ''
  let speech: FakeSpeech
  let mic: ReturnType<typeof microphone>
  let opened: unknown[]
  beforeEach(() => {
    box = ''
    speech = new FakeSpeech()
    mic = microphone()
    opened = []
  })
  afterEach(() => vi.useRealTimers())

  const make = () =>
    new Dictation(
      () => null,
      async (options) => (opened.push(options), mic as never),
      () => speech
    )
  const listen = async (dictation: Dictation, text = box) => {
    box = text
    dictation.start(
      box,
      'forge',
      () => box,
      (next) => (box = next)
    )
    await settle()
  }

  it('writes the words as you speak, with no gateway and nothing recorded', async () => {
    const dictation = make()
    await listen(dictation, 'Note:')
    expect(dictation.state.kind).toBe('listening')
    expect(opened).toEqual([{ echoCancellation: false, record: false }])
    expect(speech.last.options).toEqual({ language: null, onDevice: true })
    mic.onPCM?.(new Uint8Array(640))
    expect(speech.last.heardBytes).toBe(640)
    speech.last.hears('check the')
    expect(box).toBe('Note: check the')
    dictation.boxChanged(box)
    speech.last.hears('check the backups', true)
    speech.last.hears('then the logs')
    expect(box).toBe('Note: check the backups then the logs')
    expect(dictation.state.kind).toBe('listening')
  })

  it('stops at once, and lets the final words correct a box left as it was', async () => {
    const dictation = make()
    await listen(dictation, 'Note:')
    speech.last.hears('check the backup')
    dictation.stop()
    expect(dictation.state.kind).toBe('idle')
    expect([mic.closed, speech.last.finished]).toEqual([true, true])
    speech.last.ends('check the backups.')
    expect(box).toBe('Note: check the backups.')
  })

  it('keeps final words out of a box that was sent, or typed in since', async () => {
    const dictation = make()
    await listen(dictation)
    speech.last.hears('Ship it')
    dictation.stop()
    box = 'Ship it now'
    speech.last.ends('Ship it.')
    expect(box).toBe('Ship it now')
    await listen(dictation, '')
    speech.last.hears('Ship it')
    box = 'Ship it now'
    dictation.boxChanged(box)
    expect(dictation.state.kind).toBe('idle')
    speech.last.hears('Ship it today')
    speech.last.ends('Ship it today.')
    expect(box).toBe('Ship it now')
  })

  it('takes the words back out on ✕', async () => {
    const dictation = make()
    await listen(dictation, 'Note:')
    speech.last.hears('check this')
    dictation.cancel()
    expect([box, dictation.state.kind, speech.last.stopped]).toEqual(['Note:', 'idle', true])
  })

  it('leaves the next recording alone when the last one ends during it', async () => {
    const dictation = make()
    await listen(dictation)
    const first = speech.last
    first.hears('One')
    dictation.stop()
    await listen(dictation)
    speech.last.hears('two')
    first.ends('One.')
    expect([box, dictation.state.kind]).toEqual(['One two', 'listening'])
    speech.last.hears('two three')
    expect(box).toBe('One two three')
  })

  it('sends once the final words are in, or after two seconds without them', async () => {
    const dictation = make()
    const sent: string[] = []
    await listen(dictation)
    speech.last.hears('Ship it')
    dictation.sendOnceHeard(false, () => sent.push(box))
    expect([dictation.state.kind, sent]).toEqual(['transcribing', []])
    speech.last.ends('Ship it.')
    expect([dictation.state.kind, sent]).toEqual(['idle', ['Ship it.']])
    await listen(dictation, '')
    speech.last.hears('And the logs')
    vi.useFakeTimers()
    dictation.sendOnceHeard(false, () => sent.push(box))
    vi.advanceTimersByTime(1_900)
    expect(sent).toHaveLength(1)
    vi.advanceTimersByTime(200)
    expect(sent[1]).toBe('And the logs')
  })

  it('sends nothing after ✕', async () => {
    const dictation = make()
    let sent = false
    await listen(dictation)
    speech.last.hears('Ship it')
    dictation.sendOnceHeard(false, () => (sent = true))
    dictation.cancel()
    speech.last.ends('Ship it.')
    expect(sent).toBe(false)
  })

  it('ends quietly when the recognizer does, and says why when it failed', async () => {
    const dictation = make()
    await listen(dictation)
    speech.last.hears('Ship it')
    speech.last.ends('Ship it.')
    expect([box, dictation.state.kind, mic.closed]).toEqual(['Ship it.', 'idle', true])
    await listen(dictation)
    speech.last.ends('', { domain: 'kAFAssistantErrorDomain', code: 1110 })
    expect(dictation.state.kind).toBe('idle')
    await listen(dictation)
    speech.last.ends('', { domain: 'kLSRErrorDomain', code: 300 })
    expect(dictation.state).toEqual({ kind: 'failed', message: 'Dictation isn’t available on this device right now.' })
    await listen(dictation)
    speech.last.hears('more')
    speech.last.ends('', { domain: 'kLSRErrorDomain', code: 300, reason: 'The recognizer stopped' })
    expect(dictation.state).toEqual({ kind: 'failed', message: 'Dictation stopped: The recognizer stopped' })
  })

  it('says what’s off, and doesn’t open the microphone for it', async () => {
    const dictation = make()
    speech.off = 'speech'
    await listen(dictation)
    expect(dictation.state).toMatchObject({ kind: 'denied', off: 'speech' })
    expect(opened).toEqual([])
    speech.off = null
    speech.problem = 'unavailable'
    dictation.dismissProblem()
    await listen(dictation)
    expect(dictation.state).toEqual({ kind: 'failed', message: 'Dictation isn’t available for your language right now.' })
    expect(mic.closed).toBe(true)
  })

  it('stopped while macOS asks, never starts listening', async () => {
    const dictation = make()
    let answer = () => {}
    speech.allow = () => new Promise((resolve) => (answer = () => resolve(null)))
    await listen(dictation)
    expect(dictation.state.kind).toBe('starting')
    dictation.stop()
    answer()
    await settle()
    expect([dictation.state.kind, opened.length]).toEqual(['idle', 0])
  })

  it('ends when the microphone can’t be started again, and keeps the words', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const dictation = make()
    await listen(dictation)
    speech.last.hears('Ship it')
    mic.goes = false
    vi.advanceTimersByTime(300)
    expect(dictation.state).toEqual({ kind: 'failed', message: 'The microphone stopped. The words so far are kept.' })
    expect(box).toBe('Ship it')
    expect(vi.getTimerCount()).toBe(0)
  })
})
