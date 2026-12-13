/**
 * Port of the buttons in UsualUI/Thread/MessageBox.swift (`sendButton`, `RoundButton`,
 * `CallStartButton`) and UsualUI/Thread/ComposerGlass.swift, without the glass: the prominent one
 * (Send, a call, and Stop on a phone) is a solid circle in the Bot's colour, or ink in a room; the
 * rest are bare icons on the Mac and grey discs on a phone.
 */
import { ArrowUp, AudioLines, ListEnd, LoaderCircle, Square } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { roundButton } from '@/features/composer/AttachmentChips'

export interface SendState {
  isUploading: boolean
  isRunning: boolean
  /** No words of yours, in the box or under a quote. */
  hasNothingToSay: boolean
  hasAttachments: boolean
  dictating: boolean
  inCall: boolean
  /** A chat's call, while it can start: rooms and a chat not attached have none. */
  canCall: boolean
  /** Where there's a queue, while a reply runs. */
  canQueue: boolean
  canSubmit: boolean
}

export type SendButtonKind = 'uploading' | 'stop' | 'call' | 'none' | 'send' | 'queue' | 'queueAndSend'

/**
 * Which of Stop, the call, Queue and Send the box shows. Kept apart so it can be tested.
 * Stop while a reply runs and there's nothing to send; the call holds Send's spot until there is;
 * with files during a reply there's no steering, so Queue is the one way they go.
 */
export function sendButtonKind(state: SendState): SendButtonKind {
  if (state.isUploading) return 'uploading'
  const idle = state.hasNothingToSay && !state.hasAttachments && !state.dictating
  if (state.isRunning && idle) return 'stop'
  if (!state.inCall && idle) return state.canCall && !state.isRunning ? 'call' : 'none'
  if (!state.canQueue) return 'send'
  return state.isRunning && state.hasAttachments ? 'queue' : 'queueAndSend'
}

export function ComposerButton({
  label,
  tip,
  prominent,
  accent,
  phone,
  size,
  disabled,
  onClick,
  children
}: {
  label: string
  tip?: string
  prominent: boolean
  /** The Bot's colour; `null` in a room, which is ink. */
  accent: string | null
  phone: boolean
  size: number
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  const style: CSSProperties = { width: size, height: size }
  if (prominent && accent) style.backgroundColor = accent
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          // Greyed but still there to point at, so its tooltip can say why.
          aria-disabled={disabled || undefined}
          onClick={() => !disabled && onClick()}
          // Keeps the box's focus, so typing goes on after clicking Queue or Send.
          onMouseDown={(event) => event.preventDefault()}
          className={cn(
            roundButton,
            disabled && 'cursor-default opacity-40',
            prominent
              ? cn('hover:brightness-110', accent ? 'text-user-bubble-ink' : 'bg-primary text-primary-foreground')
              : phone
                ? 'bg-ink/8 text-ink'
                : 'text-secondary-ink hover:bg-ink/8 hover:text-ink'
          )}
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
  kind,
  accent,
  phone,
  size,
  canSubmit,
  cantSend,
  stopLabel,
  stopTip,
  queueTip,
  onStop,
  onCall,
  onSend,
  onQueue
}: {
  kind: SendButtonKind
  accent: string | null
  phone: boolean
  size: number
  canSubmit: boolean
  /** Why Send is greyed, in words, for its tooltip; `null` when it isn't. */
  cantSend: string | null
  stopLabel: string
  stopTip: string
  queueTip: string
  onStop: () => void
  onCall: () => void
  onSend: () => void
  onQueue: () => void
}) {
  const icon = phone ? 'size-[18px]' : 'size-4'
  switch (kind) {
    case 'uploading':
      return (
        <span className="grid shrink-0 place-items-center" style={{ width: size, height: size }} role="status" aria-label="Uploading">
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </span>
      )
    case 'stop':
      // A phone's one thing to press while a reply runs, so in the Bot's colour.
      return (
        <ComposerButton label={stopLabel} tip={stopTip} prominent={phone} accent={accent} phone={phone} size={size} onClick={onStop}>
          <Square className="size-3 fill-current" aria-hidden="true" />
        </ComposerButton>
      )
    case 'call':
      return (
        <ComposerButton label="Start a voice call" prominent accent={accent} phone={phone} size={size} onClick={onCall}>
          <AudioLines className={icon} strokeWidth={2.25} aria-hidden="true" />
        </ComposerButton>
      )
    case 'none':
      return null
    default: {
      const queuesOnly = kind === 'queue'
      return (
        <span className="flex items-center gap-1.5">
          {kind !== 'send' && (
            <ComposerButton label="Queue" tip={queueTip} prominent={queuesOnly} accent={accent} phone={phone} size={size} disabled={!canSubmit} onClick={onQueue}>
              <ListEnd className={icon} strokeWidth={2.25} aria-hidden="true" />
            </ComposerButton>
          )}
          {!queuesOnly && (
            <ComposerButton label="Send" tip={canSubmit ? undefined : (cantSend ?? undefined)} prominent accent={accent} phone={phone} size={size} disabled={!canSubmit} onClick={onSend}>
              <ArrowUp className={icon} strokeWidth={2.5} aria-hidden="true" />
            </ComposerButton>
          )}
        </span>
      )
    }
  }
}
