/**
 * Port of the parts of UsualUI/Call/CallView.swift inside the call bar: `VoiceDots`,
 * `CallBarButton`, `CallSettingsPanel` and `TranscriptPanel`.
 */
import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SettingsPicker } from '@/features/voice/SettingsParts'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import { voicePreferences, type CallEngineChoice } from '@/model/voice/callSettings'
import type { CallLine } from '@/model/voice/callThread'
import type { VoiceLiveStatus } from '@/model/voice/voiceLive'

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true)
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!query) return
    const update = () => setReduced(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return reduced
}

/**
 * The voice as a row of dots: your loudness while listening, a gentle wave while the Bot talks.
 * Under Reduce Motion the wave is a still raised row.
 */
export function VoiceDots({ levels, speaking, tint }: { levels: readonly number[]; speaking: boolean; tint: string }) {
  const reduced = useReducedMotion()
  const [clock, setClock] = useState(0)
  const frame = useRef<number | null>(null)
  useEffect(() => {
    if (!speaking || reduced) return
    let last = 0
    const tick = (time: number) => {
      // About 15 frames a second is enough for a wave.
      if (time - last > 66) {
        last = time
        setClock(time / 1000)
      }
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    }
  }, [speaking, reduced])
  const height = (level: number, index: number) => {
    if (speaking) return reduced ? 4 + 14 * 0.6 : 4 + 14 * (0.5 + 0.5 * Math.sin(clock * 6 + index * 0.7))
    return 4 + 22 * level
  }
  return (
    <div className="flex h-[26px] items-center gap-1" aria-hidden="true">
      {levels.map((level, index) => {
        const value = height(level, index)
        return (
          <span
            key={index}
            className={cn('w-1 rounded-full', !reduced && !speaking && 'transition-[height] duration-100 ease-out')}
            style={{ height: value, backgroundColor: tint, opacity: value > 4 ? 1 : 0.55 }}
          />
        )
      })}
    </div>
  )
}

/** The call's round buttons. One that's on (an open panel, mute) is filled with ink; End is red. */
export function CallButton({
  icon: Icon,
  label,
  tip,
  active = false,
  destructive = false,
  onClick
}: {
  icon: LucideIcon
  label: string
  tip?: string
  active?: boolean
  destructive?: boolean
  onClick: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={destructive ? undefined : active}
          onClick={onClick}
          className={cn(
            'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:size-10',
            destructive ? 'bg-danger text-pane hover:opacity-90' : active ? 'bg-primary text-primary-foreground' : 'bg-bubble text-ink hover:bg-selection'
          )}
        >
          <Icon className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{tip ?? label}</TooltipContent>
    </Tooltip>
  )
}

/** The engine, kept between calls. Gateway and GPT-Live voices are set on the gateway; Read Aloud's are in Settings › Voice. */
export function CallSettingsPanel({ engine, liveStatus, onEngineChange }: { engine: 'gateway' | 'gptLive' | 'demo' | null; liveStatus: VoiceLiveStatus | null; onEngineChange: () => void }) {
  const preferences = useModel(voicePreferences)
  return (
    <div className="flex flex-col gap-1 px-4 py-2.5">
      <div className="-mx-3.5">
        <SettingsPicker
          label="Engine"
          value={preferences.engine}
          onChange={(value) => {
            preferences.engine = value as CallEngineChoice
            onEngineChange()
          }}
          choices={[
            { value: '', label: 'Automatic' },
            { value: 'gateway', label: 'Gateway' },
            { value: 'gpt-live', label: 'GPT-Live' }
          ]}
        />
      </div>
      {engine === 'gptLive' ? (
        <>
          <div className="flex min-h-10 items-center text-[14.5px] text-ink">
            <span className="flex-1">Voice</span>
            <span className="text-[13.5px] text-secondary-ink">{liveStatus ? `${liveStatus.voice} · ${liveStatus.model}` : ''}</span>
          </div>
          <p className="pb-1 text-[12px] leading-snug text-secondary-ink">GPT-Live’s voice is set on the gateway. OpenAI bills the call’s minutes.</p>
        </>
      ) : (
        <p className="py-1 text-[12px] leading-snug text-secondary-ink">
          Voice, speed and language are set on your gateway in Hermes. Your voice goes to the gateway’s speech providers, which may bill for it. This browser has no speech recognition of its own for calls.
        </p>
      )}
    </div>
  )
}

/** What was said in this call, newest at the bottom, with your words still being recognised. */
export function TranscriptPanel({ transcript, heard, botName }: { transcript: readonly CallLine[]; heard: string; botName: string }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [transcript, heard])
  if (!transcript.length && !heard) return <p className="py-[18px] text-center text-[14px] text-secondary-ink">No speech transcribed yet</p>
  return (
    <div className="max-h-[220px] overflow-y-auto px-[18px] py-3" role="log" aria-label="Call transcript">
      <div className="flex flex-col gap-2.5">
        {transcript.map((line) => (
          <Line key={line.id} who={line.fromYou ? 'You' : botName} text={line.text} />
        ))}
        {heard && <Line who="You" text={heard} faint />}
      </div>
      <div ref={end} />
    </div>
  )
}

function Line({ who, text, faint = false }: { who: string; text: string; faint?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-0.5', faint && 'opacity-60')}>
      <span className="text-[12px] font-semibold text-secondary-ink">{who}</span>
      <span className="text-[14px] whitespace-pre-wrap text-ink">{text}</span>
    </div>
  )
}
