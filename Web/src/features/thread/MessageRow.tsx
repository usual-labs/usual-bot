/**
 * Port of UsualUI/Thread/MessageActions.swift's `MessageRow`, MessageLongPress.swift and
 * MessageMenuSheet.swift, for a page: a message in a conversation with its actions. A bar on
 * hover (or focus) with React, Reply, ⋯ and the time; the same menu on right-click and on touch
 * and hold; its reactions underneath, and Stop Reading under the message being read aloud.
 */
import { Ellipsis, Reply, Smile, Square } from 'lucide-react'
import { type ReactNode, useContext, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { readAloud, stopReadAloud, useReadAloud } from '@/features/voice/readAloud'
import { useShell } from '@/features/shell/ShellContext'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { timeOf } from '@/features/thread/dateLabels'
import { MessageActionsContext, messageMenu, moreReactions, quickReactions } from '@/features/thread/messageActions'

/** The words picked inside `element`, if the selection is there. */
export function selectionIn(element: HTMLElement | null): string {
  const selection = typeof window === 'undefined' ? null : window.getSelection()
  if (!element || !selection || selection.isCollapsed || selection.rangeCount === 0) return ''
  const range = selection.getRangeAt(0)
  return element.contains(range.commonAncestorContainer) ? selection.toString() : ''
}

export function MessageRow({
  item,
  text,
  author,
  mention = null,
  isMine,
  readsAloud = false,
  readingKey,
  bubbleInset = 0,
  children
}: {
  item: TranscriptItem
  /** The words Copy takes. */
  text: string
  /** Who wrote it, which screen readers say first: "You", the Bot or a room member. */
  author: string
  /** Rooms only: the member's handle, which a quote of its words mentions. */
  mention?: string | null
  /** Your own messages sit on the right, so their reactions do too. */
  isMine: boolean
  /** A Bot's words can be read aloud; your own messages and command output can't. */
  readsAloud?: boolean
  /** Which message Read Aloud reads, across chats. */
  readingKey: string
  /** How far the bubble starts from the row's edge: a room member's avatar sits before it. */
  bubbleInset?: number
  children: ReactNode
}) {
  const actions = useContext(MessageActionsContext)
  const { isPhone } = useShell()
  const { readingId } = useReadAloud()
  const row = useRef<HTMLElement>(null)
  const [selection, setSelection] = useState('')
  const [picking, setPicking] = useState(false)
  // The menu is worked out as it opens: what Undo or Try Again apply to changes without this row changing.
  const [, setOpenings] = useState(0)
  const opening = (open: boolean) => {
    if (!open) return
    setSelection(selectionIn(row.current))
    setOpenings((count) => count + 1)
  }
  const isReading = readsAloud && readingId === readingKey
  const time = item.date === null ? null : timeOf(item.date)

  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => announce('Copied'))
  }
  const toggleReading = () => (isReading ? stopReadAloud() : readAloud(text, readingKey))
  const entries = actions
    ? messageMenu(actions, { item, text, readsAloud: readsAloud && text.trim() !== '', isReading, selection, copy, readAloud: toggleReading, pickReaction: () => setPicking(true) })
    : []
  const canReact = actions?.canReact(item) ?? false
  const reactions = item.reactions

  return (
    <ContextMenu onOpenChange={opening}>
      <ContextMenuTrigger asChild disabled={!actions}>
        <article ref={row} aria-label={time ? `${author}, ${time}` : author} data-item-id={item.id} data-quote-author={author} data-quote-mention={mention ?? undefined} className={cn('group/message relative flex w-full min-w-0 flex-col', isMine ? 'items-end pl-16' : 'items-start')}>
          <div className={cn('flex w-full min-w-0 items-center gap-1', isMine ? 'flex-row-reverse' : 'flex-row')}>
            <div className={cn('flex min-w-0 flex-col', isMine ? 'items-end' : 'items-start')}>{children}</div>
            {actions && !isPhone && (
              <div
                className={cn(
                  'flex shrink-0 items-center gap-0.5 self-end pb-1 opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100',
                  isMine ? 'pr-1' : 'pl-1'
                )}
              >
                {time && <span className="px-1 text-[11.5px] text-secondary-ink tabular-nums">{time}</span>}
                {canReact && (
                  <ReactionPicker open={picking} onOpenChange={setPicking} onPick={(emoji) => actions.react(emoji, item)} picked={reactions.find((reaction) => !reaction.byAgent)?.emoji ?? null}>
                    <IconButton label="React" icon={Smile} look="plain" size={28} onClick={() => setPicking(true)} />
                  </ReactionPicker>
                )}
                <IconButton label="Reply" icon={Reply} look="plain" size={28} onClick={() => actions.reply(item)} />
                <DropdownMenu onOpenChange={opening}>
                  <DropdownMenuTrigger asChild>
                    <IconButton label="More" icon={Ellipsis} look="plain" size={28} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align={isMine ? 'end' : 'start'} className="min-w-52">
                    <DropdownMenuEntries entries={entries} />
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>
          {/* A phone has no bar: touch and hold opens the menu, and More Reactions opens here. */}
          {actions && isPhone && canReact && <ReactionPicker open={picking} onOpenChange={setPicking} onPick={(emoji) => actions.react(emoji, item)} picked={reactions.find((reaction) => !reaction.byAgent)?.emoji ?? null} />}
          {reactions.length > 0 && <Reactions item={item} isMine={isMine} inset={bubbleInset} />}
          {isReading && (
            <button
              type="button"
              onClick={stopReadAloud}
              title="Stop reading this message aloud"
              style={{ marginLeft: isMine ? 0 : bubbleInset }}
              className="mt-1 flex cursor-pointer items-center gap-1 rounded-full bg-selection px-2.5 py-1 text-[12px] font-medium text-ink outline-none hover:bg-bubble focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Square className="size-3 fill-current" aria-hidden="true" /> Stop Reading
            </button>
          )}
        </article>
      </ContextMenuTrigger>
      {actions && (
        <ContextMenuContent className="min-w-52">
          <ContextMenuEntries entries={entries} />
        </ContextMenuContent>
      )}
    </ContextMenu>
  )
}

/** System capsules under the message; yours on your side. Your own takes your reaction back when pressed. */
function Reactions({ item, isMine, inset }: { item: TranscriptItem; isMine: boolean; inset: number }) {
  const actions = useContext(MessageActionsContext)
  const name = actions?.agentName ?? 'The Bot'
  return (
    <div className={cn('-mt-1 flex gap-1', isMine ? 'justify-end pr-2' : 'pl-2')} style={{ marginLeft: isMine ? 0 : inset }}>
      {item.reactions.map((reaction) => {
        const said = reaction.byAgent ? `${name} reacted ${reaction.emoji}` : `You reacted ${reaction.emoji}`
        const mine = !reaction.byAgent && actions?.canReact(item)
        return (
          <Tooltip key={`${reaction.byAgent}${reaction.emoji}`}>
            <TooltipTrigger asChild>
              {mine ? (
                <button type="button" aria-label={`${said}. Remove it`} onClick={() => actions?.react(null, item)} className="cursor-pointer rounded-full border border-border bg-floating px-1.5 text-[13px] leading-6 shadow-float outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  {reaction.emoji}
                </button>
              ) : (
                <span role="img" aria-label={said} tabIndex={0} className="rounded-full border border-border bg-floating px-1.5 text-[13px] leading-6 shadow-float outline-none">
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
function ReactionPicker({ open, onOpenChange, onPick, picked, children }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (emoji: string) => void; picked: string | null; children?: ReactNode }) {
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
