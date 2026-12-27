/**
 * Port of the reactions in UsualUI/Thread/MessageActions.swift (`reactionPills`, `ReactionPicker`):
 * the capsules under a message, and the emoji to pick from.
 */
import { type ReactNode, useContext, useState } from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { MessageActionsContext, moreReactions, quickReactions } from '@/features/thread/messageActions'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'

/** Capsules under the message, on your side for yours. Your own reaction is ringed, and pressing it takes it back. */
export function Reactions({ item, isMine, inset }: { item: TranscriptItem; isMine: boolean; inset: number }) {
  const actions = useContext(MessageActionsContext)
  const name = actions?.agentName ?? 'The Bot'
  const look = 'flex h-6 items-center rounded-full bg-bubble px-2 text-[14px] outline-none'
  return (
    <div className={cn('mt-1 flex gap-1', isMine && 'justify-end')} style={{ marginLeft: isMine ? 0 : inset }}>
      {item.reactions.map((reaction) => {
        const said = reaction.byAgent ? `${name} reacted ${reaction.emoji}` : `You reacted ${reaction.emoji}`
        const mine = !reaction.byAgent && actions?.canReact(item)
        return (
          <Tooltip key={`${reaction.byAgent}${reaction.emoji}`}>
            <TooltipTrigger asChild>
              {mine ? (
                <button type="button" aria-label={`${said}. Remove it`} onClick={() => actions?.react(null, item)} className={cn(look, 'cursor-pointer ring-[1.5px] ring-ink/60 ring-inset focus-visible:ring-[3px] focus-visible:ring-ring/50')}>
                  {reaction.emoji}
                </button>
              ) : (
                <span role="img" aria-label={said} tabIndex={0} className={cn(look, !reaction.byAgent && 'ring-[1.5px] ring-ink/60 ring-inset')}>
                  {reaction.emoji}
                </span>
              )}
            </TooltipTrigger>
            <TooltipContent>{reaction.byAgent ? `From ${name}` : 'Your reaction'}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

/** Five quick reactions and more behind +, or all of them at once. */
export function ReactionPicker({ open, onOpenChange, onPick, picked, children }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (emoji: string) => void; picked: string | null; children?: ReactNode }) {
  const [more, setMore] = useState(false)
  const emoji = more ? [...quickReactions, ...moreReactions] : quickReactions
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        onOpenChange(value)
        if (!value) setMore(false)
      }}
    >
      <PopoverAnchor asChild>{children ?? <span />}</PopoverAnchor>
      <PopoverContent className="w-auto max-w-72 rounded-[18px] p-1.5" side="top" aria-label="Reactions">
        <div className="flex flex-wrap gap-0.5">
          {emoji.map((value) => (
            <button
              key={value}
              type="button"
              aria-label={`React ${value}`}
              aria-pressed={picked === value}
              onClick={() => {
                onPick(value)
                onOpenChange(false)
              }}
              className={cn('flex size-9 cursor-pointer items-center justify-center rounded-full text-[19px] outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50', picked === value && 'bg-selection')}
            >
              {value}
            </button>
          ))}
          <button type="button" aria-label={more ? 'Fewer reactions' : 'More reactions'} title={more ? 'Fewer' : 'More reactions'} onClick={() => setMore(!more)} className="flex size-9 cursor-pointer items-center justify-center rounded-full text-[17px] text-secondary-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
            {more ? '−' : '+'}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
