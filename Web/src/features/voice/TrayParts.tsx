/** Port of UsualUI/Call/CallTrayParts.swift: the tray's voice, clock and round buttons. */
import type { LucideIcon } from 'lucide-react'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useReducedMotion } from '@/features/shell/navigation'
import { barCount, barPitch, barWidth, trayBarHeight, trayClock, type VoiceLook, voiceLook, voiceTints } from '@/features/voice/trayLook'
import { cn } from '@/lib/utils'
import type { CallSession } from '@/model/voice/callSession'

/**
 * The voice across the tray, newest at the right: your loudness as bars, the Bot's voice as bars,
 * dots while quiet or thinking, grey dots when muted or failed, and a sweep while it connects.
 */
export function TrayVoice({ session, contact }: { session: CallSession; contact: { id: string; tint?: string } }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useReducedMotion()
  const look = voiceLook(session)
  const heard = useRef<number[]>([])
  const levels = session.call?.levels
  // Your loudness, newest last, as many as the row could show.
  useEffect(() => {
    if (!levels) return
    heard.current = [...heard.current, look === 'listening' ? (levels.at(-1) ?? 0) : 0].slice(-300)
    // One bar each time the call hears a level, not when the look changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levels])

  const moves = !still && (look === 'connecting' || look === 'speaking')
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let frame = 0
    let last = 0
    const paint = () => draw(element, look, heard.current, still)
    const tick = (time: number) => {
      // The Bot's voice steps 12 times a second; the sweep needs 30 frames.
      if (time - last >= (look === 'connecting' ? 33 : 66)) {
        last = time
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    paint()
    if (moves) frame = requestAnimationFrame(tick)
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(paint)
    resized?.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      resized?.disconnect()
    }
  }, [look, moves, still, levels])

  const tints = voiceTints(contact.id, contact.tint)
  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className={cn('block h-[26px] w-full', look === 'muted' || look === 'flat' ? 'text-tray-grey' : 'text-(--tint-light) dark:text-(--tint-dark)')}
      style={{ '--tint-light': tints.light, '--tint-dark': tints.dark } as CSSProperties}
    />
  )
}

function draw(element: HTMLCanvasElement, look: VoiceLook, heard: readonly number[], still: boolean) {
  const context = element.getContext('2d')
  if (!context) return
  const scale = window.devicePixelRatio || 1
  const { clientWidth: width, clientHeight: height } = element
  if (element.width !== Math.round(width * scale) || element.height !== Math.round(height * scale)) {
    element.width = Math.round(width * scale)
    element.height = Math.round(height * scale)
  }
  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.clearRect(0, 0, width, height)
  const style = getComputedStyle(element)
  const pill = (x: number, y: number, w: number, h: number) => {
    context.beginPath()
    context.roundRect(x, y, w, h, Math.min(w, h) / 2)
    context.fill()
  }
  if (look === 'connecting') {
    context.fillStyle = style.getPropertyValue('--border')
    pill(0, height / 2 - 1, width, 2)
    const segment = Math.min(96, width)
    const x = still ? (width - segment) / 2 : ((performance.now() % 1200) / 1200) * (width + segment) - segment
    context.fillStyle = style.color
    context.shadowColor = style.color
    context.shadowBlur = 4 * scale
    pill(x, height / 2 - 1.5, segment, 3)
    context.shadowBlur = 0
    return
  }
  context.fillStyle = style.color
  const step = Math.floor((performance.now() / 1000) * 12)
  for (let age = 0; age < barCount(width); age++) {
    const tall = trayBarHeight(look, age, { heard, step, still })
    pill(width - barWidth - age * barPitch, (height - tall) / 2, barWidth, tall)
  }
}

/** The call's time in a capsule as wide as "Connecting…", so nothing moves when the call comes up. */
export function TrayTimer({ session, size, fontSize }: { session: CallSession; size: number; fontSize: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((count) => count + 1), 500)
    return () => clearInterval(timer)
  }, [])
  const clock = trayClock(session)
  return (
    <span role="timer" aria-live="off" aria-label={clock.spoken} className="relative flex shrink-0 items-center justify-center rounded-full bg-box-button px-3 font-medium whitespace-nowrap tabular-nums" style={{ height: size, fontSize }}>
      <span aria-hidden="true" className="invisible @max-[340px]:hidden">
        Connecting…
      </span>
      <span aria-hidden="true" className={cn('absolute inset-0 flex items-center justify-center @max-[340px]:static', clock.faint ? 'text-secondary-ink' : 'text-ink')}>
        {clock.text}
      </span>
    </span>
  )
}

export type TrayButtonLook = 'plain' | 'selected' | 'on' | 'end'

/** The tray's round buttons: the box's grey disc, darker while the settings are open, filled with ink while on (mute), and End in a red white reads on. */
export function TrayButton({
  icon: Icon,
  label,
  tip,
  look,
  size,
  ...props
}: Omit<React.ComponentProps<'button'>, 'children'> & { icon: LucideIcon; label: string; tip?: string; look: TrayButtonLook; size: number }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          {...props}
          className={cn(
            'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:text-secondary-ink/50',
            look === 'end' ? 'bg-call-end text-on-color hover:brightness-110' : look === 'on' ? 'bg-primary text-primary-foreground' : look === 'selected' ? 'bg-box-button-selected text-ink' : 'bg-box-button text-ink hover:brightness-95 dark:hover:brightness-110'
          )}
          style={{ width: size, height: size }}
        >
          {/* The handset laid down: Lucide's phone turned over. */}
          <Icon className={look === 'end' ? 'size-[19px] rotate-[135deg] fill-current' : 'size-[17px]'} strokeWidth={look === 'end' ? 1.25 : 2} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{tip ?? label}</TooltipContent>
    </Tooltip>
  )
}
