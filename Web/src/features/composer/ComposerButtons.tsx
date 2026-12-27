/**
 * Port of the buttons in UsualUI/Thread/MessageBox.swift (`sendButton`, `RoundButton`,
 * `CallStartButton`) and UsualUI/Thread/ComposerGlass.swift, without the glass: the prominent one
 * (Send, a call, and Stop on a phone) is a solid circle in the Bot's colour, or ink in a room; the
 * rest are icons on a grey disc, so each reads as a button beside the box's text.
 */
import { ArrowUp, AudioLines, ListEnd, LoaderCircle, Square } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export interface SendState {
  isUploading: boolean
  isRunning: boolean
  /** No words of yours, in the box or under a quote. */
  hasNothingToSay: boolean
  hasAttachments: boolean
  dictating: boolean
  inCall: boolean
  /** A phone's chat, while a call can start: rooms, a chat not attached and a wide page have no call here. */
  canCall: boolean
  /** Where there's a queue, while a reply runs. */
  canQueue: boolean
  /** A wide page's chat: while a reply runs, Stop holds the box's corner, and what you'd send sits left of it. */
  stopsInCorner?: boolean
}

export type SendButtonKind = 'uploading' | 'stop' | 'call' | 'none' | 'send' | 'queue' | 'queueAndSend'

export interface CornerButtons {
  kind: SendButtonKind
  /** Stop in the corner, whatever else shows. */
  stop: boolean
}

/**
 * Which of Stop, the call, Queue and Send the box shows. Kept apart so it can be tested.
 * Elsewhere than a wide page's chat, Stop shows while a reply runs and there's nothing to send; the
 * call holds Send's spot until there is; with files during a reply there's no steering, so Queue is
 * the one way they go. Where nothing shows, the mic holds the spot.
 */
export function cornerButtons(state: SendState): CornerButtons {
  const stop = !!state.stopsInCorner && state.isRunning
  if (state.isUploading) return { kind: 'uploading', stop }
  const idle = state.hasNothingToSay && !state.hasAttachments && !state.dictating
  const submits: SendButtonKind = !state.canQueue ? 'send' : state.isRunning && state.hasAttachments ? 'queue' : 'queueAndSend'
  if (stop) return { kind: idle ? 'none' : submits, stop }
  if (state.isRunning && idle) return { kind: 'stop', stop }
  if (!state.inCall && idle) return { kind: state.canCall && !state.isRunning ? 'call' : 'none', stop }
  return { kind: submits, stop }
}

/** `plain`: an icon on grey. `prominent`: the Bot's colour, or ink in a room. `ink`: Stop on a wide page. `take`: ✕ and Stop while you dictate, a clear step from the box. */
export type ComposerButtonLook = 'plain' | 'prominent' | 'ink' | 'take'

export const composerButtonLooks: Record<ComposerButtonLook, string> = {
  plain: 'bg-box-button text-secondary-ink hover:text-ink',
  prominent: 'text-user-bubble-ink hover:brightness-110',
  ink: 'bg-primary text-primary-foreground hover:opacity-90',
  take: 'bg-take-button text-ink'
}

/** The box's round button, for the ones with more to them than `ComposerButton` (the + menu's). */
export const roundButton =
  'relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40'

export function ComposerButton({
  label,
  tip,
  description,
  look = 'plain',
  accent = null,
  size,
  disabled,
  onClick,
  children
}: {
  label: string
  tip?: string
  /** More than its name, for a screen reader. */
  description?: string
  look?: ComposerButtonLook
  /** The Bot's colour, on a prominent button; `null` in a room, which is ink. */
  accent?: string | null
  size: number
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  const style: CSSProperties = { width: size, height: size }
  if (look === 'prominent' && accent) style.backgroundColor = accent
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-description={description}
          // Greyed but still there to point at, so its tooltip can say why.
          aria-disabled={disabled || undefined}
          onClick={() => !disabled && onClick()}
          // Keeps the box's focus, so typing goes on after clicking Queue or Send.
          onMouseDown={(event) => event.preventDefault()}
          className={cn(roundButton, composerButtonLooks[look === 'prominent' && !accent ? 'ink' : look], disabled && 'cursor-default opacity-40')}
          style={style}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{tip ?? label}</TooltipContent>
    </Tooltip>
  )
}

export function SendButtons({
  buttons,
  accent,
  phone,
  size,
  canSubmit,
  cantSend,
  sending = null,
  dictating = false,
  stopLabel,
  stopTip,
  queueTip,
  onStop,
  onCall,
  onSend,
  onQueue
}: {
  buttons: CornerButtons
  accent: string | null
  phone: boolean
  size: number
  canSubmit: boolean
  /** Why Send is greyed, in words, for its tooltip; `null` when it isn't. */
  cantSend: string | null
  /** Pressed while dictating: a spinner until the words are in; `true` for Queue. */
  sending?: boolean | null
  dictating?: boolean
  stopLabel: string
  stopTip: string
  queueTip: string
  onStop: () => void
  onCall: () => void
  onSend: () => void
  onQueue: () => void
}) {
  const icon = 'size-[18px]'
  const { kind } = buttons
  const spinner = <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
  const main = () => {
    switch (kind) {
      case 'uploading':
        return (
          <span className="grid shrink-0 place-items-center text-secondary-ink" style={{ width: size, height: size }} role="status" aria-label="Uploading">
            {spinner}
          </span>
        )
      case 'stop':
        // A phone's one thing to press while a reply runs, so in the Bot's colour.
        return (
          <ComposerButton label={stopLabel} tip={stopTip} look={phone ? 'prominent' : 'plain'} accent={accent} size={size} onClick={onStop}>
            <Square className="size-3 fill-current" aria-hidden="true" />
          </ComposerButton>
        )
      case 'call':
        return (
          <ComposerButton label="Voice Call" look="prominent" accent={accent} size={size} onClick={onCall}>
            <AudioLines className={icon} strokeWidth={2.25} aria-hidden="true" />
          </ComposerButton>
        )
      case 'none':
        return null
      default: {
        const queuesOnly = kind === 'queue'
        return (
          <>
            {kind !== 'send' && (
              <ComposerButton
                label="Queue"
                tip={dictating ? 'Stops dictation, then queues your message for when this reply ends' : queueTip}
                look={queuesOnly ? 'prominent' : 'plain'}
                accent={accent}
                size={size}
                disabled={!canSubmit}
                onClick={onQueue}
              >
                {sending === true ? spinner : <ListEnd className={icon} strokeWidth={2.25} aria-hidden="true" />}
              </ComposerButton>
            )}
            {!queuesOnly && (
              <ComposerButton
                label="Send"
                tip={dictating ? 'Stops dictation and sends what you said' : canSubmit ? undefined : (cantSend ?? undefined)}
                look="prominent"
                accent={accent}
                size={size}
                disabled={!canSubmit}
                onClick={onSend}
              >
                {sending === false ? spinner : <ArrowUp className={icon} strokeWidth={2.5} aria-hidden="true" />}
              </ComposerButton>
            )}
          </>
        )
      }
    }
  }
  return (
    <>
      {main()}
      {buttons.stop && (
        <ComposerButton label="Stop" tip={stopTip} description={stopLabel} look="ink" size={size} onClick={onStop}>
          <Square className="size-[13px] fill-current" aria-hidden="true" />
        </ComposerButton>
      )}
    </>
  )
}
