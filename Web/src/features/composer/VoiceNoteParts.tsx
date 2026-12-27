/**
 * Port of the views in UsualUI/Thread/VoiceNotes.swift: the row while a voice note records (✕,
 * how long and how loud, Stop). The note waiting in the box is `VoiceNoteChip`.
 */
import { Square, X } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { ComposerButton } from '@/features/composer/ComposerButtons'
import { barHeight } from '@/features/voice/waveform'
import { cn } from '@/lib/utils'
import type { Attachment } from '@/model/chat/attachment'
import { profileOf } from '@/model/contact'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { voiceServices } from '@/model/voice/services'
import { noteClock, VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

/**
 * The box's recorder: one per conversation, and a recording stops when the box moves on. Notes are
 * heard by `contactId`'s Bot's speech-to-text, as its dictation is.
 */
export function useVoiceNoteRecorder(conversation: string, gatewayId: string, contactId: string | null): { recorder: VoiceNoteRecorder; start: (add: (files: Attachment[]) => void) => void } {
  // A new recorder for each conversation, so a note's transcript stays with the box it was made in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recorder = useModel(useMemo(() => new VoiceNoteRecorder(), [conversation]))
  const gateway = useGateway(gatewayId)
  useEffect(() => () => recorder.cancel(), [recorder])
  useEffect(() => {
    if (recorder.announcement) announce(recorder.announcement)
  }, [recorder.announcement])
  const start = (add: (files: Attachment[]) => void) => {
    const contact = gateway && contactId ? gateway.contact(contactId) : null
    recorder.start(gateway ? voiceServices(gateway).transcriber : null, contact && contact.kind !== 'room' ? profileOf(contact) : null, add)
  }
  return { recorder, start }
}

/** The ✕ that starts the row while a voice note records: the recording goes. */
export function VoiceNoteCancelButton({ recorder, size, done }: { recorder: VoiceNoteRecorder; size: number; done: () => void }) {
  return (
    <ComposerButton
      label="Discard voice note"
      look="take"
      size={size}
      onClick={() => {
        recorder.cancel()
        announce('Voice note discarded')
        done()
      }}
    >
      <X className="size-4" aria-hidden="true" />
    </ComposerButton>
  )
}

/** Stops the recording and puts the note in the box, to send with Send. */
export function VoiceNoteStopButton({ recorder, size, done }: { recorder: VoiceNoteRecorder; size: number; done: () => void }) {
  return (
    <ComposerButton
      label="Stop recording"
      look="take"
      size={size}
      disabled={recorder.phase !== 'recording'}
      onClick={() => {
        void recorder.finish()
        done()
      }}
    >
      <Square className="size-3 fill-current" aria-hidden="true" />
    </ComposerButton>
  )
}

/** How long the note is so far, and how loud, between the ✕ and Stop. */
export function VoiceNoteLevels({ recorder }: { recorder: VoiceNoteRecorder }) {
  const count = 40
  const shown = recorder.levels.slice(-count)
  const bars = [...new Array<number>(count - shown.length).fill(0), ...shown]
  const clock = noteClock(recorder.seconds)
  return (
    <div role="status" aria-label={`Recording a voice note, ${clock}`} className="flex min-w-0 flex-1 items-center gap-2 px-1">
      <span className={cn('size-2 shrink-0 rounded-full bg-danger', recorder.phase !== 'recording' && 'opacity-30')} aria-hidden="true" />
      <span className="text-[13px] text-ink tabular-nums" aria-hidden="true">
        {clock}
      </span>
      <span className="flex h-7 min-w-0 flex-1 items-center justify-end gap-[2.5px] overflow-hidden opacity-80 motion-reduce:invisible" aria-hidden="true">
        {bars.map((level, index) => (
          <span key={index} className="w-[3px] shrink-0 rounded-full bg-ink" style={{ height: `${Math.max(3, 26 * barHeight(level))}px` }} />
        ))}
      </span>
    </div>
  )
}

/** Why a note didn't start or wasn't kept, under the box's row. */
export function VoiceNoteProblem({ recorder }: { recorder: VoiceNoteRecorder }) {
  if (recorder.problem === null) return null
  return (
    <div role="alert" className="flex items-start gap-2 px-2 text-[12.5px] leading-snug">
      <p className="min-w-0 flex-1 py-1 text-ink">{recorder.problem}</p>
      <Button type="button" size="sm" variant="ghost" onClick={() => recorder.dismissProblem()}>
        OK
      </Button>
    </div>
  )
}
