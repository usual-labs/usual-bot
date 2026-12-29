/**
 * A message in a conversation with its actions. A bar on hover or focus (MessageBar.tsx); the whole menu on
 * right-click and on touch and hold; its reactions underneath, and Stop Reading under the message being
 * read aloud.
 */
import { ExternalLink, Link as LinkIcon, Square } from 'lucide-react'
import { type ReactNode, useContext, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { ContextMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { hasSpokenWords } from '@/model/voice/spokenReply'
import { readAloud, stopReadAloud, useReadAloud } from '@/features/voice/readAloud'
import { openOwnLink } from '@/features/shell/appLinks'
import { useShell } from '@/features/shell/ShellContext'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { FindMarkBar } from '@/features/thread/ChatFindBars'
import { timeOf } from '@/features/thread/dateLabels'
import { barMenu, MessageActionsContext, MessageMenuContext, type MenuState, messageMenu } from '@/features/thread/messageActions'
import { swipesToReply } from '@/features/thread/sidewaysSwipe'
import { MessageBar } from '@/features/thread/MessageBar'
import { ReactionPicker, Reactions } from '@/features/thread/Reactions'

/** The words picked inside `element`, if the selection is there. */
export function selectionIn(element: HTMLElement | null): string {
  const selection = typeof window === 'undefined' ? null : window.getSelection()
  if (!element || !selection || selection.isCollapsed || selection.rangeCount === 0) return ''
  const range = selection.getRangeAt(0)
  return element.contains(range.commonAncestorContainer) ? selection.toString() : ''
}

/** A link's own choices, over the message's. */
function linkEntries(href: string | null): MenuEntry[] {
  if (!href) return []
  return [
    { kind: 'item', label: 'Open Link', icon: ExternalLink, onSelect: () => void (openOwnLink(href, 'message') || window.open(href, '_blank', 'noopener,noreferrer')) },
    { kind: 'item', label: 'Copy Link', icon: LinkIcon, onSelect: () => void navigator.clipboard?.writeText(href).then(() => announce('Copied')) },
    separator
  ]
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
  const { readingId, inCall } = useReadAloud()
  const row = useRef<HTMLElement>(null)
  const [selection, setSelection] = useState('')
  const [picking, setPicking] = useState(false)
  /** The link the menu opened on. */
  const [onLink, setOnLink] = useState<string | null>(null)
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
  // Not a reply that's only code or a file, and not during a call, which speaks for itself.
  const canRead = readsAloud && (isReading || (!inCall && hasSpokenWords(text)))
  const menu: MenuState = { item, text, readsAloud: canRead, isReading, selection, copy, readAloud: toggleReading, pickReaction: () => setPicking(true) }
  const entries = actions ? [...linkEntries(onLink), ...messageMenu(actions, menu, isPhone)] : []
  const ownMenu = useRef<() => MenuEntry[]>(() => [])
  ownMenu.current = () => (actions ? messageMenu(actions, menu, isPhone) : [])
  const [readMenu] = useState(() => () => ownMenu.current())
  const canReact = actions?.canReact(item) ?? false
  const reactions = item.reactions
  const bar =
    actions && !isPhone ? (
      <MessageBar item={item} actions={actions} isMine={isMine} reading={canRead ? { isReading, toggle: toggleReading } : null} copy={copy} entries={barMenu(actions, menu, isMine)} onMenu={opening} picking={picking} setPicking={setPicking} />
    ) : null

  return (
    <ContextMenu onOpenChange={opening}>
      <ContextMenuTrigger asChild disabled={!actions}>
        <article
          ref={row}
          onContextMenuCapture={(event) => setOnLink((event.target as Element).closest<HTMLAnchorElement>('a[href]')?.href ?? null)}
          aria-label={time ? `${author}, ${time}` : author}
          data-item-id={item.id}
          data-mine={isMine || undefined}
          data-swipe-reply={(actions && swipesToReply(item, isPhone)) || undefined}
          data-quote-author={author}
          data-quote-mention={mention ?? undefined}
          className={cn('group/message relative flex w-full min-w-0 flex-col', isMine ? 'items-end' : 'items-start', isMine && (isPhone ? 'pl-12' : 'pl-[70px]'))}
        >
          {/* Here rather than in the conversation's row, which has the date and the NEW line too. */}
          <FindMarkBar item={item.id} />
          {/* For a swipe to the left (messageSwipes.ts): at the column's edge, level with the first line, and on a phone just past the screen's. The menu and the bar say it otherwise. */}
          {time && (
            <span data-message-time="" aria-hidden="true" className={cn('pointer-events-none absolute text-[11.5px] whitespace-nowrap text-secondary-ink tabular-nums opacity-0 select-none', isPhone ? 'top-1/2 left-full ml-3 -translate-y-1/2' : isMine ? 'top-2.5 -right-16 w-16 text-right' : 'top-0.5 right-0 bg-pane pl-2')}>
              {time}
            </span>
          )}
          <div className={cn('flex w-full min-w-0 items-center gap-1.5', isMine && 'justify-end')}>
            {isMine && bar}
            <div className={cn('flex min-w-0 flex-col', isMine ? 'items-end' : 'items-start', !isMine && !isPhone && 'flex-1')}>
              <MessageMenuContext.Provider value={readMenu}>{children}</MessageMenuContext.Provider>
            </div>
          </div>
          {/* A phone has no bar: touch and hold opens the menu, and More Reactions opens here. */}
          {actions && isPhone && canReact && <ReactionPicker open={picking} onOpenChange={setPicking} onPick={(emoji) => actions.react(emoji, item)} picked={reactions.find((reaction) => !reaction.byAgent)?.emoji ?? null} />}
          {isReading && (
            <button
              type="button"
              onClick={stopReadAloud}
              style={{ marginLeft: isMine ? 0 : bubbleInset }}
              className="mt-1 flex cursor-pointer items-center gap-1 rounded-full bg-selection px-2.5 py-1 text-[12px] font-medium text-ink outline-none hover:bg-bubble focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Square className="size-3 fill-current" aria-hidden="true" /> Stop Reading
            </button>
          )}
          {reactions.length > 0 && <Reactions item={item} isMine={isMine} inset={bubbleInset} />}
          {!isMine && bar && <div style={{ marginLeft: bubbleInset }}>{bar}</div>}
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

