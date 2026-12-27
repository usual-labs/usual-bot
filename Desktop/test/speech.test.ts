/** Dictation and calls "On this Mac": which page's sound is whose, and what each hears back. */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SpeechDesk } from '../src/mac/speech.js'
import type { HelperDetails } from '../src/mac/helper.js'
import type { HelperReply } from '../src/mac/helperLines.js'

type Handler = (value: unknown, page: FakePage) => unknown

class FakePage {
  got: Array<[string, unknown]> = []
  private readonly waiting = new Map<string, () => void>()
  constructor(readonly id: number) {}
  send(channel: string, value: unknown) {
    this.got.push([channel, value])
  }
  isDestroyed() {
    return false
  }
  once(event: string, run: () => void) {
    this.waiting.set(event, run)
    return this
  }
  removeListener(event: string) {
    this.waiting.delete(event)
    return this
  }
  happens(event: string) {
    this.waiting.get(event)?.()
  }
  get listens() {
    return this.waiting.size
  }
}

function made(answers: Record<string, HelperReply> = {}, microphone: 'undecided' | 'allowed' | 'denied' = 'allowed') {
  const handlers = new Map<string, Handler>()
  const told: Array<[string, HelperDetails]> = []
  const panes: string[] = []
  const helper = {
    isRunning: true,
    ask: async (what: string, details: HelperDetails = {}) => {
      told.push([what, details])
      return answers[what] ?? { ok: true }
    },
    tell: (what: string, details: HelperDetails = {}) => void told.push([what, details])
  }
  const take = (channel: string, handler: unknown) => void handlers.set(channel, handler as Handler)
  const ipc = { on: take, handle: (channel: string, _: unknown, handler: unknown) => take(channel, handler), answerNow: (channel: string, _: unknown, answer: unknown) => take(channel, answer) }
  const desk = new SpeechDesk(ipc as never, helper, { status: () => microphone, ask: async () => microphone !== 'denied' }, true, (pane) => panes.push(pane))
  return { desk, helper, told, panes, from: (page: FakePage, channel: string, value?: unknown) => handlers.get(channel)!(value, page) }
}

describe('Speech on this Mac', () => {
  it('keeps two pages’ hearings apart, though both number theirs 1', async () => {
    const { desk, told, from } = made()
    const [main, panel] = [new FakePage(7), new FakePage(9)]
    assert.equal(await from(main, 'desktop:hear', { token: 1, language: 'sv-SE', onDevice: true }), null)
    assert.equal(await from(panel, 'desktop:hear', { token: 1, language: null, onDevice: false }), null)
    from(panel, 'desktop:sound', { token: 1, pcm: new Uint8Array([1, 2, 255]).subarray(1) })
    assert.deepEqual(told, [
      ['hear', { token: 1, language: 'sv-SE', onDevice: true }],
      ['hear', { token: 2, language: undefined, onDevice: false }],
      ['sound', { token: 2, pcm: 'Av8=' }]
    ])
    desk.heard({ event: 'words', token: 2, words: 'check the backups', endsUtterance: true })
    desk.heard({ event: 'words', token: 1, ended: true, domain: 'kAFAssistantErrorDomain', code: 1110, reason: 'No speech detected' })
    assert.deepEqual(panel.got, [['desktop:words', { token: 1, words: 'check the backups', endsUtterance: true }]])
    assert.deepEqual(main.got, [['desktop:words', { token: 1, ended: true, error: { domain: 'kAFAssistantErrorDomain', code: 1110, reason: 'No speech detected' } }]])
    // Over: what's said next goes nowhere.
    from(main, 'desktop:sound', { token: 1, pcm: new Uint8Array(2) })
    assert.equal(told.length, 3)
  })

  it('says why it can’t hear', async () => {
    const page = new FakePage(7)
    const denied = made({ hear: { ok: false, why: 'permission' } })
    assert.equal(await denied.from(page, 'desktop:hear', { token: 1 }), 'permission')
    const none = made({ hear: { ok: false, why: 'nothing' } })
    assert.equal(await none.from(page, 'desktop:hear', { token: 1 }), 'unavailable')
    none.helper.isRunning = false
    assert.equal(await none.from(page, 'desktop:hear', { token: 2 }), 'unavailable')
  })

  it('needs Speech Recognition and the microphone, and says which is off', async () => {
    const asked = (speech: string, microphone: 'undecided' | 'allowed' | 'denied') => made({ askSpeech: { ok: true, speech } }, microphone).from(new FakePage(7), 'desktop:speech-ask')
    assert.equal(await asked('allowed', 'undecided'), 'allowed')
    assert.equal(await asked('allowed', 'denied'), 'microphoneOff')
    assert.equal(await asked('denied', 'allowed'), 'speechOff')
    const now = (speech: string, microphone: 'undecided' | 'allowed' | 'denied') => made({ speechStatus: { ok: true, speech } }, microphone).from(new FakePage(7), 'desktop:speech-permission')
    assert.equal(await now('undecided', 'denied'), 'undecided')
    assert.equal(await now('allowed', 'undecided'), 'undecided')
    assert.equal(await now('denied', 'undecided'), 'speechOff')
    assert.equal(await now('allowed', 'allowed'), 'allowed')
  })

  it('brings a voice back to the page that asked, until it’s cut off', () => {
    const { desk, told, from } = made()
    const page = new FakePage(7)
    from(page, 'desktop:say', { token: 4, text: 'It did.', language: null, voice: 'samantha', speed: 1.5 })
    assert.deepEqual(told, [['say', { token: 1, speaker: 7, text: 'It did.', language: undefined, voice: 'samantha', speed: 1.5 }]])
    desk.heard({ event: 'said', token: 1, pcm: 'Av8=', rate: 22_050 })
    desk.heard({ event: 'said', token: 1, ended: true })
    assert.deepEqual(page.got, [
      ['desktop:said', { token: 4, pcm: new Uint8Array([2, 255]), rate: 22_050 }],
      ['desktop:said', { token: 4, ended: true }]
    ])
    from(page, 'desktop:say', { token: 5, text: 'And this.' })
    from(page, 'desktop:hush')
    assert.deepEqual(told.at(-1), ['hush', { speaker: 7 }])
    desk.heard({ event: 'said', token: 2, pcm: 'Av8=', rate: 22_050 })
    assert.equal(page.got.length, 2)
  })

  it('ends what a page was doing when it loads again', async () => {
    const { desk, told, from } = made()
    const page = new FakePage(7)
    await from(page, 'desktop:hear', { token: 1 })
    from(page, 'desktop:say', { token: 2, text: 'It did.' })
    page.happens('did-navigate')
    assert.deepEqual(told.slice(2), [
      ['stopHearing', { token: 1 }],
      ['hush', { speaker: 7 }]
    ])
    assert.equal(page.listens, 0)
    desk.heard({ event: 'words', token: 1, words: 'late' })
    assert.deepEqual(page.got, [])
  })

  it('leaves no page waiting when the helper stops', async () => {
    const { desk, helper, from } = made()
    const page = new FakePage(7)
    await from(page, 'desktop:hear', { token: 1 })
    from(page, 'desktop:say', { token: 2, text: 'It did.' })
    desk.helperStopped()
    assert.deepEqual(page.got, [
      ['desktop:words', { token: 1, ended: true, error: { domain: 'UsualBot', code: 1, reason: 'speech recognition stopped' } }],
      ['desktop:said', { token: 2, ended: true }]
    ])
    helper.isRunning = false
    from(page, 'desktop:say', { token: 3, text: 'And this.' })
    assert.deepEqual(page.got.at(-1), ['desktop:said', { token: 3, ended: true }])
  })

  it('opens only its own parts of System Settings', () => {
    const { panes, from } = made()
    for (const pane of ['speech', 'microphone', 'Privacy_All', null]) from(new FakePage(7), 'desktop:speech-settings', pane)
    assert.deepEqual(panes, ['Privacy_SpeechRecognition', 'Privacy_Microphone'])
  })
})
