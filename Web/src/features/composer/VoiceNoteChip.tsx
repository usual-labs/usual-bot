/**
 * Port of `VoiceNoteTile` in UsualUI/Thread/VoiceNotes.swift: a voice note waiting in the box, with
 * what the Bot's speech-to-text heard in it.
 */
import { AudioLines } from 'lucide-react'
import type { Attachment } from '@/model/chat/attachment'
import { noteClock, transcriptLine, type VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

/** A voice note waiting in the box: its length, and what the Bot's speech-to-text heard in it. */
export function VoiceNoteChip({ attachment, recorder }: { attachment: Attachment; recorder: VoiceNoteRecorder | null }) {
  const length = recorder?.durations.get(attachment.id)
  const title = length === undefined ? 'Voice note' : `Voice note, ${noteClock(length)}`
  const line = transcriptLine(recorder?.transcripts.get(attachment.id))
  return (
    <span role="img" aria-label={line ? `${title}. ${line}` : title} className="flex min-h-10 items-center gap-2 rounded-[12px] bg-ink/8 py-1.5 pr-5 pl-3">
      <AudioLines className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
      <span className="flex max-w-[220px] min-w-0 flex-col">
        <span className="truncate text-[13px] text-ink">{title}</span>
        {line && <span className="line-clamp-2 text-[11px] text-secondary-ink">{line}</span>}
      </span>
    </span>
  )
}
