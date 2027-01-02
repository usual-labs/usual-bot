/** Voice notes: recorded with the phone's microphone, kept as a file, and heard by the Bot's own speech-to-text (`VoiceNoteRecorder`). */
import { useEffect, useMemo } from 'react'
import { AppState } from 'react-native'
import { announce } from '@/components/announce'
import type { Attachment } from '@/model/chat/attachment'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { voiceServices } from '@/model/voice/services'
import { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { watch } from '@/model/watch/watch'
import { calls } from '../call/current'
import { goingOut } from '../chat/going'
import { noteMessaged } from '../outside/suggestions'
import { PhoneMicrophone } from '../phone/microphone'
import { openPhoneSocket } from '../phone/openSocket'
import { attached, madeFile, type PhoneAttachment } from './attached'
import type { BoxFiles } from './Box'
import { sendFiles } from './send'

export function useVoiceNotes(gateway: GatewayModel, chat: string, profile: string | null) {
  // Another box is another recorder: a note's words stay with the box it was made in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recorder = useModel(useMemo(() => new VoiceNoteRecorder((options) => PhoneMicrophone.open(options)), [chat]))
  useEffect(() => {
    // A call has the microphone, and off screen nobody sees it still recording.
    const stops = [calls.subscribe(() => calls.current && recorder.isRecording && void recorder.finish())]
    const away = AppState.addEventListener('change', (state) => state === 'background' && recorder.isRecording && void recorder.finish())
    return () => {
      recorder.cancel()
      away.remove()
      for (const stop of stops) stop()
    }
  }, [recorder])
  useEffect(() => {
    if (recorder.announcement) announce(recorder.announcement)
  }, [recorder.announcement])
  useEffect(() => {
    if (recorder.problem !== null) watch('problem.voice_note', { words: recorder.problem })
  }, [recorder.problem])

  const kept = async ({ id, name, data }: Attachment): Promise<PhoneAttachment> => {
    const bytes = new Uint8Array(await data.arrayBuffer())
    watch('voice_note.made', { kb: Math.round(bytes.byteLength / 1024), seconds: Math.round(recorder.durations.get(id) ?? 0) })
    return madeFile(name, bytes, id)
  }
  const toBox = (notes: Attachment[]) => notes.forEach((note) => void kept(note).then((file) => attached.add(chat, [file])))
  return {
    recorder,
    start: () => recorder.start(voiceServices(gateway, openPhoneSocket).transcriber, profile, toBox),
    /** Stops and sends the note alone, at once: what's in the box stays there. It's in the box too when it can't go. */
    send: (files: BoxFiles | null, sent: () => void) =>
      void recorder.finish((notes) => {
        if (!files?.canSend) return toBox(notes)
        for (const made of notes) void kept(made).then((note) => sendNote(note, files, sent))
      })
  }

  async function sendNote(note: PhoneAttachment, files: BoxFiles, sent: () => void) {
    void noteMessaged(gateway, chat)
    // In the chat while the Bot's speech-to-text hears it and it goes up.
    const going = goingOut.start(chat, '', [note])
    goingOut.hand(chat, going, files.to)
    sent()
    const isSent = await sendFiles(await recorder.message('', [note]), [note], files.send)
    if (!isSent) attached.add(chat, [note])
    goingOut.end(chat, going)
  }
}
