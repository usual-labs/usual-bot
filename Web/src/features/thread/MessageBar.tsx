/**
 * Bare icons and the time a message was sent, shown while you point at it.
 *
 * Under every message, in the gap to what comes next, so it never sits on words: React, Reply, Copy,
 * Read Aloud (a Bot's words only), ⋯ and the time. Yours is its mirror image, from the right edge in,
 * as in other messengers: React stays by the edge, and ⋯ and the time are innermost.
 */
import { Check, CircleStop, Copy, Ellipsis, type LucideIcon, Reply, Smile, Volume2 } from 'lucide-react'
import { type ComponentProps, useEffect, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { timeOf } from '@/features/thread/dateLabels'
import type { MessageActions } from '@/features/thread/messageActions'
import { ReactionPicker } from '@/features/thread/Reactions'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'

export function MessageBar({
  item,
  actions,
  isMine,
  reading,
  copy,
  entries,
  onMenu,
  picking,
  setPicking
}: {
  item: TranscriptItem
  actions: MessageActions
  isMine: boolean
  /** Read Aloud, for a Bot's words; `null` where there are none to read. */
  reading: { isReading: boolean; toggle: () => void } | null
  copy: () => void
  /** What ⋯ holds, worked out as it opens. */
  entries: MenuEntry[]
  onMenu: (open: boolean) => void
  picking: boolean
  setPicking: (open: boolean) => void
}) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  const time = item.date !== null && <SentTime date={item.date} />
  return (
    <div
      className={cn(
        // It goes a moment after the pointer leaves, so the pointer can cross the gap to it.
        'message-bar flex select-none shrink-0 items-center gap-0.5 opacity-0 transition-opacity delay-250 duration-120 group-hover/message:opacity-100 group-hover/message:delay-0 focus-within:opacity-100 focus-within:delay-0 has-[[data-state=open]]:opacity-100',
        // The outermost icon stands on the message's edge. A room's message on its way leaves the same height (RoomPane.tsx).
        '-mb-0.5 mt-[7.5px] h-5',
        isMine ? '-mr-[7px] flex-row-reverse' : '-ml-[7px]'
      )}
    >
      {actions.canReact(item) && (
        <ReactionPicker open={picking} onOpenChange={setPicking} onPick={(emoji) => actions.react(emoji, item)} picked={item.reactions.find((reaction) => !reaction.byAgent)?.emoji ?? null}>
          <BarButton label="React" icon={Smile} onClick={() => setPicking(true)} />
        </ReactionPicker>
      )}
      <BarButton label="Reply" icon={Reply} onClick={() => actions.reply(item)} />
      <BarButton
        label={copied ? 'Copied' : 'Copy'}
        icon={copied ? Check : Copy}
        onClick={() => {
          copy()
          setCopied(true)
        }}
      />
      {reading && <BarButton label={reading.isReading ? 'Stop Reading' : 'Read Aloud'} icon={reading.isReading ? CircleStop : Volume2} onClick={reading.toggle} />}
      <DropdownMenu onOpenChange={onMenu}>
        <DropdownMenuTrigger asChild>
          <BarButton label="More" icon={Ellipsis} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align={isMine ? 'end' : 'start'} className="min-w-52">
          <DropdownMenuEntries entries={entries} />
        </DropdownMenuContent>
      </DropdownMenu>
      {time}
    </div>
  )
}

/** Bare, as circles beside every message read as clutter. */
function BarButton(props: { label: string; icon: LucideIcon } & Omit<ComponentProps<'button'>, 'children'>) {
  return <IconButton {...props} look="plain" style={{ width: 28, height: 20 }} className="rounded-md [&_svg]:size-3.5" />
}

function SentTime({ date }: { date: number }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="px-1 text-[12px] whitespace-nowrap text-secondary-ink tabular-nums">{timeOf(date)}</span>
      </TooltipTrigger>
      <TooltipContent>{new Date(date).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}</TooltipContent>
    </Tooltip>
  )
}
