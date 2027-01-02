/**
 * The row while a voice note records: the bin, how long and how loud, Pause and Send. Paused, it plays.
 * One waiting in the box is `VoiceNoteChip`.
 */
import { ArrowUp, Mic, Pause, Play, Square, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ComposerButton } from '@/features/composer/ComposerButtons'
import { barHeight } from '@/features/voice/waveform'
import { setMacBusy } from '@/lib/macBusy'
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
  const { isRecording } = recorder
  useEffect(() => {
    setMacBusy(recorder, isRecording)
    return () => setMacBusy(recorder, false)
  }, [recorder, isRecording])
  const start = (add: (files: Attachment[]) => void) => {
    const contact = gateway && contactId ? gateway.contact(contactId) : null
    recorder.start(gateway ? voiceServices(gateway).transcriber : null, contact && contact.kind !== 'room' ? profileOf(contact) : null, add)
  }
  return { recorder, start }
}

/** The bin that starts the row: the only thing that throws the recording away. */
export function VoiceNoteDeleteButton({ recorder, size, done }: { recorder: VoiceNoteRecorder; size: number; done: () => void }) {
  return (
    <ComposerButton
      label="Delete voice note"
      tip="Delete"
      size={size}
      onClick={() => {
        recorder.cancel()
        announce('Voice note deleted')
        done()
      }}
    >
      <Trash2 className="size-[17px]" aria-hidden="true" />
    </ComposerButton>
  )
}

/** Pause, or the mic to go on, and Send, which sends the note alone. */
export function VoiceNoteButtons({ recorder, size, accent, send }: { recorder: VoiceNoteRecorder; size: number; accent: string | null; send: () => void }) {
  const isPaused = recorder.phase === 'paused'
  return (
    <>
      <ComposerButton label={isPaused ? 'Go on recording' : 'Pause'} tip={isPaused ? 'Go on' : 'Pause (Esc)'} size={size} disabled={recorder.phase === 'starting'} onClick={() => (isPaused ? recorder.resume() : recorder.pause())}>
        {isPaused ? <Mic className="size-[17px]" aria-hidden="true" /> : <Pause className="size-[17px] fill-current" strokeWidth={1.5} aria-hidden="true" />}
      </ComposerButton>
      <ComposerButton label="Send voice note" tip="Send" look="prominent" accent={accent} size={size} disabled={recorder.phase === 'starting'} onClick={send}>
        <ArrowUp className="size-[18px]" strokeWidth={2.5} aria-hidden="true" />
      </ComposerButton>
    </>
  )
}

/** How long the note is so far, and how loud, between the bin and Pause. */
export function VoiceNoteLevels({ recorder }: { recorder: VoiceNoteRecorder }) {
  const count = 120
  const shown = recorder.levels.slice(-count)
  const bars = [...new Array<number>(count - shown.length).fill(0), ...shown]
  const isPaused = recorder.phase === 'paused'
  const clock = noteClock(recorder.seconds)
  return (
    <div className="flex h-[34px] min-w-0 flex-1 items-center gap-2 rounded-full bg-ink/8 pr-3 pl-1">
      {isPaused ? <PlaySoFar recorder={recorder} /> : <span className={cn('mx-2 size-2 shrink-0 rounded-full bg-danger', recorder.phase !== 'recording' && 'opacity-30')} aria-hidden="true" />}
      <span className="flex h-7 min-w-0 flex-1 items-center justify-end gap-[2.5px] overflow-hidden opacity-80 motion-reduce:invisible" aria-hidden="true">
        {bars.map((level, index) => (
          <span key={index} className="w-[3px] shrink-0 rounded-full bg-ink" style={{ height: `${Math.max(3, 24 * barHeight(level))}px` }} />
        ))}
      </span>
      <span role="status" aria-label={`${isPaused ? 'Voice note paused' : 'Recording a voice note'}, ${clock}`} className="text-[13px] text-ink tabular-nums">
        {clock}
      </span>
    </div>
  )
}

/** Listens to what's recorded so far. Going on, sending and deleting all take it away, which stops it. */
function PlaySoFar({ recorder }: { recorder: VoiceNoteRecorder }) {
  const [isPlaying, setPlaying] = useState(false)
  const sound = useRef<{ audio: HTMLAudioElement; url: string } | null>(null)
  const isHere = useRef(true)
  const stop = () => {
    sound.current?.audio.pause()
    if (sound.current) URL.revokeObjectURL(sound.current.url)
    sound.current = null
  }
  useEffect(() => {
    isHere.current = true
    return () => {
      isHere.current = false
      stop()
    }
  }, [])
  const toggle = async () => {
    if (isPlaying) {
      stop()
      return setPlaying(false)
    }
    setPlaying(true)
    const recorded = await recorder.soFar()
    if (!isHere.current) return
    if (!recorded) return setPlaying(false)
    const url = URL.createObjectURL(recorded)
    const audio = new Audio(url)
    sound.current = { audio, url }
    const ended = () => {
      if (sound.current?.audio !== audio) return
      stop()
      setPlaying(false)
    }
    audio.onended = ended
    audio.onerror = ended
    audio.play().catch(ended)
  }
  const label = isPlaying ? 'Stop playing' : 'Play'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void toggle()}
          className="grid size-[26px] shrink-0 place-items-center rounded-full text-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {isPlaying ? <Square className="size-3 fill-current" aria-hidden="true" /> : <Play className="size-3.5 fill-current" aria-hidden="true" />}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Why a note didn't start or wasn't kept, under the box's row. */
export function VoiceNoteProblem({ recorder }: { recorder: VoiceNoteRecorder }) {
  if (recorder.problem === null) return null
  return (
    <div role="alert" className="flex items-start gap-2 px-2 text-[13px] leading-snug">
      <p className="min-w-0 flex-1 py-1 text-ink">{recorder.problem}</p>
      <Button type="button" size="sm" variant="ghost" onClick={() => recorder.dismissProblem()}>
        OK
      </Button>
    </div>
  )
}
