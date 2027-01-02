/**
 * While you dictate, ✕ takes `+`'s place and Stop the mic's, and Send stays: it stops and sends
 * what you said. A wide page says how long and how loud beside Stop; a phone fills the row with it.
 */
import { AudioLines, LoaderCircle, Mic, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ComposerButton } from '@/features/composer/ComposerButtons'
import { shortcutLabels, shortcuts, withShortcut } from '@/features/shell/keyboard'
import { barHeight } from '@/features/voice/waveform'
import { cn } from '@/lib/utils'
import { Dictation } from '@/model/voice/dictation'
import { macSpeech } from '@/model/voice/macSpeech'
import { noteClock } from '@/model/voice/voiceNoteRecorder'

/** Pressed this long, the mic opens its menu, as a toolbar's buttons do on the Mac. */
const holdMs = 450

/**
 * The mic; Stop while it listens, and a spinner while the recording turns into words. A click dictates.
 * A right-click or a long press has the voice note too (`voiceNote`), so there's one button for talking.
 */
export function MicButton({ dictation, start, size, voiceNote = null }: { dictation: Dictation; start: () => void; size: number; voiceNote?: (() => void) | null }) {
  const [menu, setMenu] = useState(false)
  const holding = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const wasHeld = useRef(false)
  /** Run once the menu has gone: until then it keeps the keyboard, which the box is to have. */
  const chosen = useRef<(() => void) | null>(null)
  useEffect(() => () => clearTimeout(holding.current), [])
  const sending = dictation.sending !== null
  if (dictation.state.kind === 'transcribing' && !sending) {
    return (
      <span className="grid shrink-0 place-items-center rounded-full bg-take-button" style={{ width: size, height: size }} role="status" aria-label="Transcribing">
        <LoaderCircle className="size-4 animate-spin text-ink" aria-hidden="true" />
      </span>
    )
  }
  const stops = dictation.isListening || sending
  const hasMenu = voiceNote !== null && !stops
  return (
    <span
      className="relative inline-flex"
      onContextMenu={(event) => {
        if (!hasMenu) return
        event.preventDefault()
        clearTimeout(holding.current)
        setMenu(true)
      }}
      onPointerDown={(event) => {
        wasHeld.current = false
        if (!hasMenu || event.button !== 0 || event.ctrlKey) return
        holding.current = setTimeout(() => {
          wasHeld.current = true
          setMenu(true)
        }, holdMs)
      }}
      onPointerUp={() => clearTimeout(holding.current)}
      onPointerLeave={() => clearTimeout(holding.current)}
      onClickCapture={(event) => {
        // The long press's own click.
        if (!wasHeld.current) return
        wasHeld.current = false
        event.stopPropagation()
      }}
    >
      {hasMenu && (
        <DropdownMenu open={menu} onOpenChange={setMenu}>
          <DropdownMenuTrigger asChild>
            <span className="pointer-events-none absolute inset-0" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="end"
            onCloseAutoFocus={(event) => {
              const run = chosen.current
              if (!run) return
              chosen.current = null
              event.preventDefault()
              run()
            }}
          >
            <DropdownMenuItem onSelect={() => (chosen.current = start)}>
              <Mic aria-hidden="true" />
              Dictate
              <DropdownMenuShortcut>{shortcutLabels(shortcuts.dictate)[0]}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => (chosen.current = voiceNote)}>
              <AudioLines aria-hidden="true" />
              Record Voice Note
              <DropdownMenuShortcut>{shortcutLabels(shortcuts.voiceNote)[0]}</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <ComposerButton
        label={stops ? 'Stop dictation' : dictation.ears ? 'Dictate' : 'Dictate with your gateway'}
        tip={menu ? null : withShortcut(stops ? 'Stop dictation' : 'Dictate', 'dictate') + (hasMenu ? ` · ${withShortcut('Voice note', 'voiceNote')}` : '')}
        description={hasMenu ? 'Right-click to record a voice note' : undefined}
        look={stops ? 'take' : 'plain'}
        size={size}
        disabled={sending}
        onClick={() => (dictation.isListening ? dictation.stop() : start())}
      >
        {stops ? <Square className="size-3 fill-current" aria-hidden="true" /> : <Mic className="size-[17px]" aria-hidden="true" />}
      </ComposerButton>
      {dictation.secondsLeft !== null && <CountdownRing fraction={dictation.secondsLeft / Dictation.countdown} size={size} />}
    </span>
  )
}

/** ✕, in `+`'s place: the recording goes, with its words, and nothing waiting on it sends. */
export function DictationCancelButton({ dictation, size, done }: { dictation: Dictation; size: number; done: () => void }) {
  return (
    <ComposerButton
      label={dictation.state.kind === 'transcribing' ? 'Cancel transcription' : 'Cancel dictation'}
      look="take"
      size={size}
      onClick={() => {
        dictation.cancel()
        done()
      }}
    >
      <X className="size-4" strokeWidth={2.25} aria-hidden="true" />
    </ComposerButton>
  )
}

/** In dictation's last 15 seconds, a ring around Stop runs down. */
function CountdownRing({ fraction, size }: { fraction: number; size: number }) {
  const side = size + 6
  const radius = side / 2 - 1
  const length = 2 * Math.PI * radius
  return (
    <svg className="pointer-events-none absolute -inset-[3px] -rotate-90" width={side} height={side} viewBox={`0 0 ${side} ${side}`} aria-hidden="true">
      <circle
        cx={side / 2}
        cy={side / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.6}
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - Math.max(0, Math.min(1, fraction)))}
        className="text-ink transition-[stroke-dashoffset] duration-250 ease-linear"
      />
    </svg>
  )
}

/** How long and how loud a take is, beside Stop on a wide page. */
export function DictationStatus({ dictation }: { dictation: Dictation }) {
  const clock = useListened(dictation)
  const sending = dictation.sending !== null
  // ellipsis: under way, nothing to press
  const label = sending ? 'Sending…' : clock === null ? 'Preparing…' : null
  return (
    <span role="status" aria-label={sending ? 'Sending' : clock === null ? 'Preparing' : `Recording, ${clock}`} className="flex min-w-0 items-center gap-2 pr-0.5 text-[13px] text-secondary-ink">
      {label ?? (
        <>
          <span aria-hidden="true" className="tabular-nums">
            {clock}
          </span>
          <Waveform levels={dictation.levels} faint={dictation.state.kind === 'transcribing'} count={12} height={20} className="w-[68px]" />
        </>
      )}
    </span>
  )
}

/** The same across a phone's row, between ✕ and Stop. */
export function DictationFill({ dictation }: { dictation: Dictation }) {
  const clock = useListened(dictation)
  return (
    <span role="status" aria-label={dictation.sending !== null ? 'Sending' : clock === null ? 'Preparing' : `Recording, ${clock}`} className="flex min-w-0 flex-1 items-center">
      <Waveform levels={dictation.levels} faint={dictation.state.kind === 'transcribing'} count={60} height={28} className="flex-1" />
    </span>
  )
}

/** `0:12` since listening began; still once it stopped, `null` before. */
function useListened(dictation: Dictation): string | null {
  const [, tick] = useState(0)
  const running = dictation.state.kind === 'listening'
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => tick((count) => count + 1), 250)
    return () => clearInterval(timer)
  }, [running])
  const seconds = dictation.listened()
  return seconds === null ? null : noteClock(seconds)
}

/** How loud you are, newest on the right, quiet as a row of dots. It holds still and fades while the recording turns into words. */
function Waveform({ levels, faint, count, height, className }: { levels: readonly number[]; faint: boolean; count: number; height: number; className?: string }) {
  const shown = levels.slice(-count)
  const bars = [...new Array<number>(count - shown.length).fill(0), ...shown]
  return (
    <span aria-hidden="true" className={cn('flex min-w-0 items-center justify-end gap-[2.5px] overflow-hidden transition-opacity', faint ? 'opacity-30' : 'opacity-80', className)} style={{ height }}>
      {bars.map((level, index) => (
        <span key={index} className="w-[3px] shrink-0 rounded-full bg-ink" style={{ height: Math.max(3, height * barHeight(level)) }} />
      ))}
    </span>
  )
}

/** Why dictation didn't start or gave no words, under the box's row. */
export function DictationProblem({ dictation }: { dictation: Dictation }) {
  const { state } = dictation
  if (state.kind !== 'denied' && state.kind !== 'failed') return null
  const off = state.kind === 'denied' ? state.off : undefined
  return (
    <div role="alert" className="flex items-center gap-2.5 px-2 text-[13px] leading-snug text-secondary-ink">
      <p className="min-w-0 flex-1 py-1">{state.message}</p>
      {off && macSpeech && (
        <Button type="button" size="sm" variant="outline" onClick={() => macSpeech?.openSettings(off)}>
          Open Settings
        </Button>
      )}
      {dictation.retriable && (
        <Button type="button" size="sm" variant="outline" aria-description="Sends the recording to your gateway again" onClick={() => dictation.transcribeAgain()}>
          Try Again
        </Button>
      )}
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => dictation.dismissProblem()}>
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}
