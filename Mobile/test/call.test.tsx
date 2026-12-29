import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { AppState } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import type { CallThread } from '@/model/voice/callThread'
import App from '../App'
import { startDemo } from '../src/brain'
import { callWhenFree } from '../src/call/asked'
import { calls } from '../src/call/current'
import { appleSpeed } from '@/model/voice/callSettings'
import { OnDeviceCall } from '../src/call/onDeviceCall'
import { PageCall } from '../src/call/pageCall'

jest.mock('../modules/call-sound', () => ({ native: { askMicrophone: async () => true, openSession: async () => {}, closeSession: async () => {}, stopHearing: () => {}, stopSpeaking: () => {}, isSpeaking: () => false } }))

describe('a call in the message box', () => {
  let app: AppModel
  beforeEach(() => {
    app = startDemo()
  })
  afterEach(async () => {
    await act(async () => calls.hangUp())
    app.stop()
  })

  it('starts from the button over the chat, mutes, stays with you, and leaves its line in the chat', async () => {
    await render(<App app={app} />)
    await fireEvent.press(await screen.findByLabelText('Snoozed, Folded'))
    await fireEvent.press(await screen.findByText('Tutor'))
    await fireEvent.press(await screen.findByLabelText('Voice Call'))
    expect(await screen.findByLabelText('Voice call with Tutor')).toBeTruthy()
    expect(await screen.findByLabelText(/^Call time, /)).toBeTruthy()
    // The microphone is the call's.
    expect(screen.queryByLabelText('Dictate')).toBeNull()
    await fireEvent.press(screen.getByLabelText('Mute'))
    expect(screen.getByLabelText('Muted')).toBeTruthy()

    // Another place: a way back, and the call goes on.
    await act(async () => app.active!.requestChat('ops'))
    await fireEvent.press(await screen.findByText('On a call with Tutor. Tap to go back to it'))
    await fireEvent.press(await screen.findByLabelText('End call'))
    expect(calls.current).toBeNull()
    expect(screen.queryByLabelText('End call')).toBeNull()
    await waitFor(() => expect(screen.getByText(/^Voice call · 0:0\d$/)).toBeTruthy())
  })
})

describe('a call Siri was asked for', () => {
  it('starts once you’re in the chat and it isn’t replying, and is dropped for a newer one', async () => {
    const app = startDemo()
    await render(<App app={app} />)
    const gateway = app.active!
    const scribe = gateway.thread('scribe')
    for (const [, hear] of (AppState.addEventListener as jest.Mock).mock.calls as Array<[string, (state: string) => void]>) hear('active')
    await act(async () => void callWhenFree(gateway, 'tutor'))
    await act(async () => void callWhenFree(gateway, 'scribe'))
    await new Promise((resolve) => setTimeout(resolve, 600))
    // The list is on screen, not the chat.
    expect(calls.current).toBeNull()

    scribe.state.isRunning = true
    await act(async () => gateway.requestChat('scribe'))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 600)))
    expect(calls.current).toBeNull()
    scribe.state.isRunning = false
    await waitFor(() => expect(calls.current?.chat).toBe('scribe'), { timeout: 2_000 })
    await act(async () => calls.hangUp())
    app.stop()
  })
})

const thread: CallThread = { canSend: true, isRunning: false, items: [], draft: '', needsYou: false, send: () => {}, stop: () => {}, delegate: async () => {}, history: () => [] }

describe('the phone’s own speech', () => {
  it('hears in the language you choose while it listens, and speaks with your voice and speed', async () => {
    jest.useFakeTimers()
    let hear: (heard: { token: number; words: string; ended: boolean; closes?: boolean; domain: null; code: null }) => void = () => {}
    const ears = {
      open: async () => ({ level: 0, muted: false, cancelsEcho: true, keepListening: () => true, close: () => {} }) as never,
      askSpeech: async () => true,
      hear: jest.fn((_language: string, _onDevice: boolean, _token: number) => true),
      onWords: (listener: typeof hear) => ((hear = listener), { remove: () => {} }),
      say: jest.fn(async () => true)
    }
    const speaking = { effectiveLanguage: 'en-US', speed: 1, voice: '' }
    const replies = { ...thread, isRunning: false, draft: '', send: jest.fn(() => void (replies.isRunning = true)) }
    const call = new OnDeviceCall(replies, speaking, ears)
    await call.start()
    expect(ears.hear).toHaveBeenLastCalledWith('en-US', true, expect.any(Number))
    Object.assign(speaking, { effectiveLanguage: 'de-DE', speed: 1.5, voice: 'com.apple.anna' })
    jest.advanceTimersByTime(200)
    expect(ears.hear).toHaveBeenLastCalledWith('de-DE', true, expect.any(Number))
    const heard = { token: ears.hear.mock.calls.at(-1)![2], ended: false, domain: null, code: null }
    hear({ ...heard, words: 'Guten Morgen', closes: true })
    jest.advanceTimersByTime(800)
    // A breath: the recognition starts over, and what came before still counts.
    hear({ ...heard, words: 'Wie spät ist es' })
    jest.advanceTimersByTime(1_200)
    expect(call.phase.kind).toBe('thinking')
    expect(replies.send).toHaveBeenCalledWith('Guten Morgen Wie spät ist es')
    await jest.advanceTimersByTimeAsync(10)
    replies.draft = 'Es ist drei Uhr. '
    await jest.advanceTimersByTimeAsync(200)
    expect(ears.say).toHaveBeenCalledWith('Es ist drei Uhr.', 'de-DE', appleSpeed(1.5), 'com.apple.anna')
    call.end()
    jest.useRealTimers()
  })
})

it('keeps GPT-Live’s page until it has said goodbye, and ends the paid session once', async () => {
  const service = { open: jest.fn(async () => ({ sdp: 'answer', protocol: 'frameless_bidi', greeting: 'Hi', releaseId: 'r1' })), release: jest.fn(async () => {}) }
  const call = new PageCall(thread, 'forge', service)
  const ran: string[] = []
  call.runInPage = (code) => void ran.push(code)
  await call.start()
  expect(call.needsPage).toBe(true)
  call.pageLoaded()
  call.received(JSON.stringify({ type: 'offer', sdp: 'offer' }))
  await waitFor(() => expect(ran.at(-1)).toContain('answer("answer", "frameless_bidi", "Hi")'))
  expect(service.open).toHaveBeenCalledWith('offer', [], 'forge')
  call.received(JSON.stringify({ type: 'started' }))
  call.end()
  call.end()
  expect(service.release.mock.calls).toEqual([['r1', 'forge']])
  expect(call.needsPage).toBe(true)
  call.received(JSON.stringify({ type: 'closed', reason: 'close_requested' }))
  expect(call.needsPage).toBe(false)
})
