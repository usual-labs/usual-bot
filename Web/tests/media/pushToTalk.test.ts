/** Port of UsualTests/PushToTalkTests.swift's sending cases, on the demo app with a fake microphone and gateway speech-to-text. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { Dictation } from '@/model/voice/dictation'
import { floatToPCM16 } from '@/model/voice/pcm16'
import { lastReply, PushToTalk } from '@/model/voice/pushToTalk'
import { GatewayTranscriber } from '@/model/voice/transcription'
import { fakeHTTP, settle } from './fakes'
import { socketFactory } from './fakeSocket'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }

class FakeMicrophone {
  onPCM: ((pcm: Uint8Array) => void) | null = null
  onLevel: ((level: number) => void) | null = null
  seconds = 0
  recording: Blob | null = new Blob([new Uint8Array(100)], { type: 'audio/webm' })
  async stop() {
    return this.recording
  }
  close() {}
  speak(seconds: number) {
    this.seconds += seconds
    this.onPCM?.(floatToPCM16(new Float32Array(Math.round(seconds * 16_000))))
  }
}

function setUp({ recipient = '', inCall = false, heard = 'check the backups' } = {}) {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  const work = app.active!
  const microphone = new FakeMicrophone()
  const sockets = socketFactory()
  const http = fakeHTTP({ 'POST /api/audio/transcribe?profile=tutor': () => ({ transcript: heard }), 'POST /api/audio/transcribe?profile=forge': () => ({ transcript: heard }), 'POST /api/audio/transcribe': () => ({ transcript: heard }) })
  const transcriber = new GatewayTranscriber({ gatewayId: 'gw', http: () => http, makeSocket: sockets })
  const dictation = new Dictation(
    () => transcriber,
    async () => microphone as never
  )
  const talk = new PushToTalk(
    () => work,
    () => inCall,
    { recipient: () => recipient, readsReply: () => false },
    dictation
  )
  /** Holds the key while the microphone hears `seconds` of speech, then lets go. */
  const hold = async (seconds: number) => {
    talk.begin()
    await settle()
    microphone.speak(seconds)
    // The gateway can't stream here, so the recording is uploaded when the key comes up.
    sockets.last?.closeFromServer(4401)
    talk.release()
  }
  return { app, work, talk, dictation, transcriber, hold }
}

const userTexts = (items: readonly TranscriptItem[]) => items.flatMap((item) => (item.content.kind === 'user' ? [item.content.text] : []))

describe('push to talk', () => {
  afterEach(() => {
    for (const dictation of Dictation.active) dictation.cancel()
  })

  it('sends what it heard to a room', async () => {
    const { work, talk, hold } = setUp()
    const contact = work.contacts.find(({ kind }) => kind === 'room')!
    const send = vi.spyOn(work.room(contact.id)!, 'send')
    work.visibleContactId = contact.id
    await hold(1)
    await vi.waitFor(() => expect(talk.phase).toEqual({ kind: 'sent', note: `Sent to ${contact.name}` }))
    expect(send).toHaveBeenCalledWith('check the backups')
  })

  it('sends what it heard to the chat on screen when Settings leaves it to that', async () => {
    const { work, talk, hold } = setUp()
    work.visibleContactId = 'tutor'
    await hold(1)
    expect(talk.recipientName).toBe('Tutor')
    await vi.waitFor(() => expect(talk.phase).toEqual({ kind: 'sent', note: 'Sent to Tutor' }))
    const tutor = work.contacts.find((contact) => contact.id === 'tutor')!
    expect(userTexts(work.thread(tutor).state.items).at(-1)).toBe('check the backups')
  })

  it('sends to the Bot Settings picked, whatever is on screen', async () => {
    const { work, talk, hold } = setUp({ recipient: 'forge' })
    work.visibleContactId = 'tutor'
    await hold(1)
    await vi.waitFor(() => expect(talk.phase).toEqual({ kind: 'sent', note: 'Sent to Forge' }))
    const forge = work.contacts.find((contact) => contact.id === 'forge')!
    expect(userTexts(work.thread(forge).state.items).at(-1)).toBe('check the backups')
  })

  it('says so when the Bot Settings picked is gone, and doesn’t listen', () => {
    const { talk, dictation } = setUp({ recipient: 'courier-gone' })
    talk.begin()
    expect(talk.phase).toEqual({ kind: 'problem', message: 'The Bot chosen for Push to Talk isn’t here any more. Choose another in Settings › General.' })
    expect(dictation.isActive).toBe(false)
  })

  it('sends nothing when nothing was heard', async () => {
    const { work, talk, hold } = setUp({ heard: '' })
    work.visibleContactId = 'tutor'
    await hold(0)
    await vi.waitFor(() => expect(talk.phase).toEqual({ kind: 'problem', message: 'Nothing was heard, so nothing was sent.' }))
  })

  it('waits for a call to end, and for dictation in a message box to finish', () => {
    expect(
      (() => {
        const { talk } = setUp({ inCall: true })
        talk.begin()
        return talk.phase
      })()
    ).toEqual({ kind: 'problem', message: 'You’re in a call, so push to talk waits until it ends.' })
    const { talk, transcriber } = setUp()
    const box = new Dictation(
      () => transcriber,
      async () => new FakeMicrophone() as never
    )
    box.start(
      '',
      'forge',
      () => '',
      () => undefined
    )
    talk.begin()
    expect(talk.phase).toEqual({ kind: 'problem', message: 'You’re dictating in a message box. Finish that first.' })
  })

  it('sends nothing when the press is cancelled', async () => {
    const { work, talk, dictation } = setUp()
    work.visibleContactId = 'tutor'
    const tutor = work.contacts.find((contact) => contact.id === 'tutor')!
    talk.begin()
    await settle()
    talk.cancel()
    expect(talk.phase).toEqual({ kind: 'idle' })
    expect(dictation.isActive).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(userTexts(work.thread(tutor).state.items)).not.toContain('check the backups')
  })
})

describe('the reply read aloud', () => {
  const item = (id: number, content: TranscriptItem['content']) => ({ id, content }) as TranscriptItem
  it('is the Bot’s last words after what you sent', () => {
    const items = [
      item(1, { kind: 'assistant', text: 'Earlier' } as never),
      item(2, { kind: 'user', text: 'Hi' }),
      item(3, { kind: 'assistant', text: 'One' } as never),
      item(4, { kind: 'assistant', text: 'Two' } as never)
    ]
    expect(lastReply(items, 2)).toEqual({ item: 4, text: 'Two' })
    expect(lastReply(items.slice(0, 2), 2)).toBeNull()
  })
})
