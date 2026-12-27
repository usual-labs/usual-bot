/**
 * Port of the Mac's hover bar in UsualUI/Thread/MessageActions.swift (`bar`, `barIcon`, `sentTime`)
 * and MessageBarItems.swift: bare icons and the time a message was sent, shown while you point at it.
 *
 * Beside your bubble, level with its middle: React, Reply and ⋯, in room that's always there. Under a
 * reply, which has the column's full width: React, Reply, Copy, Read Aloud and ⋯, in the gap to what
 * comes next, so it never sits on words.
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
        'message-bar flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity delay-250 duration-120 group-hover/message:opacity-100 group-hover/message:delay-0 focus-within:opacity-100 focus-within:delay-0 has-[[data-state=open]]:opacity-100',
        // The times a swipe shows would lie over it.
        'group-data-[times]/conversation:invisible',
        // The first icon stands on the words' edge; the bar's bottom clears the next message (`Theme.replyBarClearance`).
        isMine ? 'h-7 w-[164px] justify-end' : '-mb-0.5 -ml-[7px] mt-[7.5px] h-5'
      )}
    >
      {isMine && time}
      {actions.canReact(item) && (
        <ReactionPicker open={picking} onOpenChange={setPicking} onPick={(emoji) => actions.react(emoji, item)} picked={item.reactions.find((reaction) => !reaction.byAgent)?.emoji ?? null}>
          <BarButton label="React" icon={Smile} tall={isMine} onClick={() => setPicking(true)} />
        </ReactionPicker>
      )}
      <BarButton label="Reply" icon={Reply} tall={isMine} onClick={() => actions.reply(item)} />
      {!isMine && (
        <BarButton
          label={copied ? 'Copied' : 'Copy'}
          icon={copied ? Check : Copy}
          onClick={() => {
            copy()
            setCopied(true)
          }}
        />
      )}
      {!isMine && reading && <BarButton label={reading.isReading ? 'Stop Reading' : 'Read Aloud'} icon={reading.isReading ? CircleStop : Volume2} onClick={reading.toggle} />}
      <DropdownMenu onOpenChange={onMenu}>
        <DropdownMenuTrigger asChild>
          <BarButton label="More" icon={Ellipsis} tall={isMine} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align={isMine ? 'end' : 'start'} className="min-w-52">
          <DropdownMenuEntries entries={entries} />
        </DropdownMenuContent>
      </DropdownMenu>
      {!isMine && time}
    </div>
  )
}

/** Bare, as circles beside every message read as clutter. */
function BarButton({ tall = false, ...props }: { label: string; icon: LucideIcon; tall?: boolean } & Omit<ComponentProps<'button'>, 'children'>) {
  return <IconButton {...props} look="plain" style={{ width: 28, height: tall ? 28 : 20 }} className="rounded-md [&_svg]:size-3.5" />
}

function SentTime({ date }: { date: number }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="px-1 text-[11.5px] whitespace-nowrap text-secondary-ink tabular-nums">{timeOf(date)}</span>
      </TooltipTrigger>
      <TooltipContent>{new Date(date).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}</TooltipContent>
    </Tooltip>
  )
}
