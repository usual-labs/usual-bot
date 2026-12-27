/** Read Aloud in the Mac's own voice (`DeviceVoice` in UsualUI/Thread/ReadAloud.swift). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OwnVoice } from '@/model/voice/ownVoice'
import { FakeSpeech } from './fakeSpeech'

const player = { queued: 0, isSpeaking: false, played: 0, playPCM16: () => void player.played++, stopSpeaking: () => void (player.isSpeaking = false) }
let closed = 0
beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(player, { queued: 0, isSpeaking: false, played: 0 })
  closed = 0
})
afterEach(() => vi.useRealTimers())
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const made = (speech: FakeSpeech) => new OwnVoice(speech, { language: '', voice: 'zoe', speed: 1.5 }, () => ({ player, close: () => void closed++ }))

it('says one sentence after another, and is done once they’ve played', async () => {
  const speech = new FakeSpeech()
  const finished = vi.fn()
  made(speech).speak(['It did.', 'All of it.'], finished)
  expect(speech.said).toEqual([{ text: 'It did.', language: null, voice: 'zoe', speed: 1.5 }])
  player.isSpeaking = true
  // Enough is waiting to be heard: the next sentence waits too.
  player.queued = 60
  speech.finishSaying()
  await pass(1_000)
  expect(speech.said).toHaveLength(1)
  player.queued = 5
  await pass(500)
  expect(speech.said).toHaveLength(2)
  speech.finishSaying()
  await pass(300)
  expect([player.played, finished.mock.calls.length]).toEqual([2, 0])
  player.isSpeaking = false
  await pass(100)
  expect([finished.mock.calls.length, closed]).toEqual([1, 1])
})

it('stops at once, and says nothing of what was left', async () => {
  const speech = new FakeSpeech()
  const finished = vi.fn()
  const voice = made(speech)
  voice.speak(['It did.', 'All of it.'], finished)
  voice.stop()
  await pass(1_000)
  expect([speech.said.length, speech.hushed, finished.mock.calls.length, closed]).toEqual([1, 1, 0, 1])
  // Nothing being read: nothing to cut off, as a call may be speaking.
  voice.stop()
  expect(speech.hushed).toBe(1)
})
