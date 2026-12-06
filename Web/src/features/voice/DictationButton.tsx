/**
 * Port of UsualUI/Thread/DictationControls.swift (`MicButton`, `DictationCancelButton`,
 * `DictationWaveform`) and DictateKey.swift, for gateway dictation, the only kind on the web.
 *
 * The mic in the message box: press it to dictate and again to stop. While you talk a ✕ and a
 * waveform sit beside it; in the last 15 seconds a ring runs down around Stop; while the gateway
 * transcribes, a spinner takes its place. ⌃⌘M (Ctrl+Alt+M elsewhere; the browser keeps ⌘D) does
 * the same: press it, or hold it while you talk and let go to stop.
 *
 * With `text` and `onChange` the words go into the box as you speak, after what's there, and typing
 * stops dictation rather than be written over. With `onText` alone, the words arrive when you stop.
 */
import { LoaderCircle, Mic, Square, X } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { isAppleKeyboard, withShortcut } from '@/features/shell/keyboard'
import { useShortcut } from '@/features/shell/useShortcuts'
import { cn } from '@/lib/utils'
import { profileOf } from '@/model/contact'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { Dictation } from '@/model/voice/dictation'
import { voiceServices } from '@/model/voice/services'

/** Held longer than this, letting go of the key stops; a shorter press leaves dictation listening. */
const holdMs = 400

export function DictationButton(props: {
  gatewayId: string
  /** The words heard, once you stop (with `text` and `onChange`: the box's whole text). */
  onText: (text: string) => void
  disabled?: boolean
  /** The Bot whose speech-to-text hears you; the chat on screen when left out, the gateway's own in a room. */
  contactId?: string | null
  /** The box's text, for live words. */
  text?: string
  /** Writes the box's whole text as words arrive. */
  onChange?: (text: string) => void
  /** Listening or transcribing: the box shouldn't send yet. */
  onActiveChange?: (active: boolean) => void
}) {
  const { gatewayId, onText, disabled, contactId, text, onChange, onActiveChange } = props
  const gateway = useGateway(gatewayId)
  const dictation = useModel(useMemo(() => new Dictation(() => (gateway ? voiceServices(gateway).transcriber : null)), [gateway]))
  const live = text !== undefined && onChange !== undefined
  const latest = useRef({ text: text ?? '', onText, onChange, shadow: '' })
  latest.current.text = text ?? latest.current.text
  latest.current.onText = onText
  latest.current.onChange = onChange
  const pressedAt = useRef<number | null>(null)
  const { state } = dictation

  // Leaving the box: words still to come land where they were going.
  useEffect(() => () => dictation.leave(), [dictation])
  // Typing in the box stops dictation rather than be written over.
  useEffect(() => {
    if (live && text !== undefined) dictation.boxChanged(text)
  }, [dictation, live, text])
  useEffect(() => onActiveChange?.(dictation.isActive), [dictation.isActive, onActiveChange])
  useEffect(() => {
    if (dictation.announcement) announce(dictation.announcement)
  }, [dictation.announcement])
  // Without a box to write into, the words go out once they're final.
  const wasActive = useRef(false)
  useEffect(() => {
    if (wasActive.current && state.kind === 'idle' && !live && latest.current.shadow) onText(latest.current.shadow)
    if (state.kind === 'idle' || !dictation.isActive) latest.current.shadow = ''
    wasActive.current = dictation.isActive
  }, [state.kind, dictation.isActive, live, onText])
  useEffect(() => {
    if (state.kind === 'listening') announce('Listening')
    else if (state.kind === 'transcribing') announce('Transcribing')
  }, [state.kind])

  const profile = (() => {
    if (!gateway) return null
    const id = contactId === undefined ? gateway.visibleContactId : contactId
    const contact = id ? gateway.contact(id) : null
    return contact && contact.kind !== 'room' ? profileOf(contact) : null
  })()

  const start = () => {
    if (disabled || !gateway) return
    if (live) {
      dictation.start(
        latest.current.text,
        profile,
        () => latest.current.text,
        (next) => {
          latest.current.text = next
          latest.current.onChange?.(next)
        }
      )
    } else {
      dictation.start(
        '',
        profile,
        () => latest.current.shadow,
        (next) => (latest.current.shadow = next)
      )
    }
  }

  useShortcut(
    'dictate',
    (event) => {
      if (event.repeat) return
      if (dictation.isListening) {
        pressedAt.current = null
        return dictation.stop()
      }
      if (dictation.isActive) return
      pressedAt.current = performance.now()
      start()
      const up = (release: KeyboardEvent) => {
        if (release.code !== event.code) return
        window.removeEventListener('keyup', up)
        const at = pressedAt.current
        pressedAt.current = null
        if (at !== null && performance.now() - at >= holdMs && dictation.isListening) dictation.stop()
      }
      window.addEventListener('keyup', up)
    },
    !disabled && !!gateway
  )

  const problem = state.kind === 'denied' || state.kind === 'failed' ? state.message : null
  const listening = dictation.isListening
  const transcribing = state.kind === 'transcribing'
  const label = listening ? 'Stop dictation' : 'Dictate through your gateway'

  return (
    <Popover open={!!problem} onOpenChange={(open) => !open && dictation.dismissProblem()}>
      <PopoverAnchor asChild>
        <div className="flex min-w-0 items-center gap-1.5" data-slot="dictation">
          {dictation.isActive && (
            <>
              <RoundButton label={transcribing ? 'Cancel transcription' : 'Cancel dictation'} onClick={() => dictation.cancel()}>
                <X className="size-4" aria-hidden="true" />
              </RoundButton>
              <Waveform levels={dictation.levels} transcribing={transcribing} />
            </>
          )}
          {transcribing ? (
            <span className="inline-flex size-9 items-center justify-center" role="status" aria-label="Transcribing">
              <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
            </span>
          ) : (
            <span className="relative inline-flex">
              <RoundButton
                label={label}
                tip={withShortcut(label, 'dictate')}
                pressed={listening}
                disabled={(disabled || !gateway) && !listening}
                onClick={() => (listening ? dictation.stop() : start())}
                aria-keyshortcuts={isAppleKeyboard() ? 'Control+Meta+M' : 'Control+Alt+M'}
              >
                {listening ? <Square className="size-3 fill-current" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
              </RoundButton>
              {dictation.secondsLeft !== null && <CountdownRing fraction={dictation.secondsLeft / Dictation.countdown} />}
            </span>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent side="top" align="end" className="w-72 text-[13px] leading-snug" role="alert">
        <p className="text-ink">{problem}</p>
        <div className="mt-2 flex justify-end">
          <Button type="button" size="sm" variant="ghost" onClick={() => dictation.dismissProblem()}>
            OK
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function RoundButton({
  label,
  tip,
  pressed,
  className,
  children,
  ...props
}: React.ComponentProps<'button'> & { label: string; tip?: string; pressed?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          className={cn(
            'inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-floating text-ink shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50',
            pressed && 'bg-primary text-primary-foreground hover:bg-primary',
            className
          )}
          {...props}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{tip ?? label}</TooltipContent>
    </Tooltip>
  )
}

/** In dictation's last 15 seconds, a ring around Stop runs down. */
function CountdownRing({ fraction }: { fraction: number }) {
  const radius = 20
  const length = 2 * Math.PI * radius
  return (
    <svg className="pointer-events-none absolute -inset-[3px] size-[42px] -rotate-90" viewBox="0 0 42 42" aria-hidden="true">
      <circle cx="21" cy="21" r={radius} fill="none" stroke="currentColor" strokeOpacity={0.6} strokeWidth={2} strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - Math.max(0, Math.min(1, fraction)))} className="text-ink transition-[stroke-dashoffset] duration-250 ease-linear" />
    </svg>
  )
}

/** Levels at or below this are room noise: a dot. */
const quiet = 0.12
/** Levels from this up fill the height. */
const loud = 0.55

/**
 * A bar's share of the height for a microphone level. Speech mostly sits low on that scale, so the
 * range between `quiet` and `loud` is stretched over the whole height, and the square root lifts
 * soft speech clear of the dots.
 */
export function barHeight(level: number): number {
  return Math.sqrt((Math.min(Math.max(level, quiet), loud) - quiet) / (loud - quiet))
}

/** How loud you are, newest on the right, quiet as a row of dots. It holds still and fades while the recording turns into words. */
function Waveform({ levels, transcribing }: { levels: readonly number[]; transcribing: boolean }) {
  const count = 28
  const shown = levels.slice(-count)
  const bars = [...new Array<number>(count - shown.length).fill(0), ...shown]
  return (
    <div
      role="img"
      aria-label={transcribing ? 'Transcribing' : 'Listening'}
      className={cn('flex h-9 min-w-0 flex-1 items-center justify-end gap-[2.5px] overflow-hidden transition-opacity', transcribing ? 'opacity-30' : 'opacity-80')}
    >
      {bars.map((level, index) => (
        <span key={index} className="w-[3px] shrink-0 rounded-full bg-ink" style={{ height: `${Math.max(3, 36 * barHeight(level))}px` }} />
      ))}
    </div>
  )
}
