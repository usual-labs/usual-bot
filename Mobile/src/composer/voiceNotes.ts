/** Voice notes: recorded with the phone's microphone, kept as a file, and heard by the Bot's own speech-to-text (`VoiceNoteRecorder`). */
import { useEffect, useMemo } from 'react'
import { AppState } from 'react-native'
import { announce } from '@/components/announce'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { voiceServices } from '@/model/voice/services'
import { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { watch } from '@/model/watch/watch'
import { calls } from '../call/current'
import { PhoneMicrophone } from '../phone/microphone'
import { openPhoneSocket } from '../phone/openSocket'
import { attached, madeFile } from './attached'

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

  const start = () =>
    recorder.start(voiceServices(gateway, openPhoneSocket).transcriber, profile, (notes) => {
      for (const { id, name, data } of notes) {
        void data.arrayBuffer().then((bytes) => {
          watch('voice_note.made', { kb: Math.round(bytes.byteLength / 1024), seconds: Math.round(recorder.durations.get(id) ?? 0) })
          attached.add(chat, [madeFile(name, new Uint8Array(bytes), id)])
        })
      }
    })
  return { recorder, start }
}
