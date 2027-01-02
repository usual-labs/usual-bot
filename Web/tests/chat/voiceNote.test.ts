import { describe, expect, it, vi } from 'vitest'
import type { Attachment } from '@/model/chat/attachment'
import { isVoiceNote, splitNoteBeside, splitVoiceNote, voiceNoteFileName, voiceNoteMessage } from '@/model/chat/voiceNote'
import type { MicrophoneOptions } from '@/model/voice/microphone'
import type { GatewayTranscriber } from '@/model/voice/transcription'
import { noteClock, transcriptLine, VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

describe('a voice note', () => {
  it('is named for what the browser recorded', () => {
    expect(voiceNoteFileName('audio/mp4')).toBe('Voice note.m4a')
    expect(voiceNoteFileName('audio/ogg')).toBe('Voice note.ogg')
    expect(voiceNoteFileName('audio/webm')).toBe('Voice note.weba')
    expect(isVoiceNote('/home/hermes/attachments/Voice note-2.m4a')).toBe(true)
    expect(isVoiceNote('/x/Voice note.weba')).toBe(true)
    expect(isVoiceNote('/x/Voice note.webm')).toBe(false)
    expect(isVoiceNote('/x/song.m4a')).toBe(false)
  })

  it('carries its transcript as the message’s last line, and gives it back', () => {
    const message = voiceNoteMessage('Did I say this right?', 'Ik wil graag\neen koffie.')
    expect(message).toBe('Did I say this right?\n\nVoice note transcript: “Ik wil graag een koffie.”')
    expect(splitVoiceNote(message)).toEqual({ text: 'Did I say this right?', transcript: 'Ik wil graag een koffie.' })
    expect(voiceNoteMessage('', 'Hello')).toBe('Voice note transcript: “Hello”')
    expect(voiceNoteMessage('Hi', '  ')).toBe('Hi')
    // A room's files come beside its words.
    expect(splitNoteBeside(message, ['Voice note.m4a']).transcript).toBe('Ik wil graag een koffie.')
    expect(splitNoteBeside(message, ['Plan.pdf'])).toEqual({ text: message, transcript: null })
    expect(splitVoiceNote('Just words')).toEqual({ text: 'Just words', transcript: null })
  })

  it('shows its length and what was heard', () => {
    expect(noteClock(65.7)).toBe('1:05')
    expect(transcriptLine({ kind: 'heard', words: 'Hallo' })).toBe('“Hallo”')
    expect(transcriptLine({ kind: 'silent' })).toBe('No words heard. It goes as audio only.')
  })
})

/** A microphone that hears `seconds` of sound and records `audio`. */
function fakeMicrophone(seconds: number, audio: Blob | null) {
  const opened: MicrophoneOptions[] = []
  const microphone = { onPCM: null, onLevel: null as ((level: number) => void) | null, seconds, stop: vi.fn(async () => audio), close: vi.fn() }
  return {
    opened,
    microphone,
    open: async (options: MicrophoneOptions) => {
      opened.push(options)
      return microphone
    }
  }
}

function fakeTranscriber(answer: () => Promise<string>) {
  const transcribe = vi.fn((_audio: Uint8Array, _type: string, _profile: string | null) => answer())
  return { transcriber: { transcribe } as unknown as GatewayTranscriber, transcribe }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('recording a voice note', () => {
  it('puts the note in the box, and the message waits for its transcript', async () => {
    const mic = fakeMicrophone(3.2, new Blob(['sound'], { type: 'audio/mp4' }))
    const { transcriber, transcribe } = fakeTranscriber(async () => 'Ik wil graag een koffie')
    const recorder = new VoiceNoteRecorder(mic.open)
    const added: Attachment[] = []
    recorder.start(transcriber, 'tutor', (files) => added.push(...files))
    await settle()
    expect(recorder.phase).toBe('recording')
    expect(mic.opened[0].recordingTypes?.[0]).toBe('audio/mp4')

    await recorder.finish()
    expect(added.map((file) => file.name)).toEqual(['Voice note.m4a'])
    expect(recorder.durations.get(added[0].id)).toBe(3.2)
    expect(await recorder.message('Did I say this right?', added)).toBe('Did I say this right?\n\nVoice note transcript: “Ik wil graag een koffie”')
    expect(transcribe).toHaveBeenCalledWith(expect.any(Uint8Array), 'audio/mp4', 'tutor')
    expect(recorder.transcripts.get(added[0].id)).toEqual({ kind: 'heard', words: 'Ik wil graag een koffie' })
  })

  it('keeps what was said while it’s paused, hears nothing then, and goes on or sends', async () => {
    const mic = fakeMicrophone(3, new Blob(['sound'], { type: 'audio/mp4' }))
    const part = new Blob(['so'], { type: 'audio/mp4' })
    const [pause, resume] = [vi.fn(), vi.fn()]
    Object.assign(mic.microphone, { pause, resume, soFar: async () => part })
    const recorder = new VoiceNoteRecorder(mic.open)
    recorder.start(null, null, () => undefined)
    await settle()
    expect(await recorder.soFar()).toBeNull()
    recorder.pause()
    expect(recorder.phase).toBe('paused')
    expect(recorder.isRecording).toBe(true)
    expect(pause).toHaveBeenCalledOnce()
    mic.microphone.onLevel?.(0.9)
    expect(recorder.levels).toEqual([])
    expect(await recorder.soFar()).toBe(part)
    recorder.resume()
    expect(resume).toHaveBeenCalledOnce()
    expect(recorder.phase).toBe('recording')
    recorder.pause()
    const sent = vi.fn()
    await recorder.finish(sent)
    expect(sent.mock.calls[0]![0]).toMatchObject([{ name: 'Voice note.m4a' }])
  })

  it('goes to what asked for it instead of the box', async () => {
    const mic = fakeMicrophone(3.2, new Blob(['sound'], { type: 'audio/mp4' }))
    const recorder = new VoiceNoteRecorder(mic.open)
    const [box, sent] = [vi.fn(), vi.fn()]
    recorder.start(null, null, box)
    await settle()
    await recorder.finish(sent)
    expect(box).not.toHaveBeenCalled()
    expect(sent.mock.calls[0]![0]).toMatchObject([{ name: 'Voice note.m4a' }])
  })

  it('keeps nothing under half a second, and says why', async () => {
    const mic = fakeMicrophone(0.3, new Blob(['s'], { type: 'audio/webm' }))
    const recorder = new VoiceNoteRecorder(mic.open)
    const added: Attachment[] = []
    recorder.start(null, null, (files) => added.push(...files))
    await settle()
    await recorder.finish()
    expect(added).toEqual([])
    expect(recorder.problem).toBe('Too short to keep. Record a little more.')
  })

  it('tries the transcript again when it failed before Send', async () => {
    let calls = 0
    const { transcriber } = fakeTranscriber(async () => {
      calls++
      if (calls === 1) throw new Error('offline')
      return 'Second time'
    })
    const mic = fakeMicrophone(2, new Blob(['sound'], { type: 'audio/webm' }))
    const recorder = new VoiceNoteRecorder(mic.open)
    const added: Attachment[] = []
    recorder.start(transcriber, null, (files) => added.push(...files))
    await settle()
    await recorder.finish()
    await settle()
    expect(recorder.transcripts.get(added[0].id)?.kind).toBe('failed')
    expect(await recorder.message('', added)).toBe('Voice note transcript: “Second time”')
  })

  it('throws the recording away on cancel, even while the browser asks', async () => {
    const mic = fakeMicrophone(4, new Blob(['sound']))
    const recorder = new VoiceNoteRecorder(mic.open)
    recorder.start(null, null, () => undefined)
    recorder.cancel()
    await settle()
    expect(recorder.phase).toBe('idle')
    expect(mic.microphone.close).toHaveBeenCalled()
  })
})
