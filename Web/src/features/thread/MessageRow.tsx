/**
 * A message in a conversation with its actions. A bar beside its bubble or under it on hover or focus (MessageBar.tsx); the whole menu on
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
import { useLabs } from '@/model/settings/labs'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { isInWords } from '@/features/composer/selectionReply'
import { FindMarkBar } from '@/features/thread/ChatFindBars'
import { timeOf } from '@/features/thread/dateLabels'
import { barMenu, MessageActionsContext, MessageMenuContext, type MenuState, messageMenu } from '@/features/thread/messageActions'
import { swipesToReply } from '@/features/thread/sidewaysSwipe'
import { MessageBar } from '@/features/thread/MessageBar'
import { ReactionPicker, Reactions } from '@/features/thread/Reactions'

/** The message's words picked inside `element`, if the selection is there. */
export function selectionIn(element: HTMLElement | null): string {
  const selection = typeof window === 'undefined' ? null : window.getSelection()
  if (!element || !selection || selection.isCollapsed || selection.rangeCount === 0) return ''
  const range = selection.getRangeAt(0)
  return element.contains(range.commonAncestorContainer) && isInWords(selection.anchorNode) ? selection.toString() : ''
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
  hasBubble = true,
  files,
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
  /** Its words are in a bubble while replies are, so its bar goes beside it. Not a command's output or pictures alone, which take the row. */
  hasBubble?: boolean
  /** Rooms only: the files that came with it, over its bar. */
  files?: ReactNode
  children: ReactNode
}) {
  const actions = useContext(MessageActionsContext)
  const { isPhone } = useShell()
  const { replyBubbles } = useLabs()
  // Yours follows the replies, though it always has a bubble: one place for the bar in a chat.
  const beside = replyBubbles && hasBubble && !isPhone && actions !== null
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
      <MessageBar item={item} actions={actions} isMine={isMine} beside={beside} reading={canRead ? { isReading, toggle: toggleReading } : null} copy={copy} entries={barMenu(actions, menu, beside)} onMenu={opening} picking={picking} setPicking={setPicking} />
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
          className={cn('group/message relative flex w-full min-w-0 flex-col', isMine ? 'items-end' : 'items-start', isMine && !beside && (isPhone ? 'pl-12' : 'pl-[70px]'))}
        >
          {/* Here rather than in the conversation's row, which has the date and the NEW line too. */}
          <FindMarkBar item={item.id} />
          <div className={cn('flex w-full min-w-0', beside ? 'items-end gap-1.5' : 'items-center', isMine && (beside ? 'flex-row-reverse' : 'justify-end'))}>
            {/* Beside its bar it's as wide as its bubble, so the bar meets the bubble's edge. */}
            <div
              className={cn('flex min-w-0 flex-col', isMine ? 'items-end' : 'items-start', !isMine && !isPhone && !beside && 'flex-1')}
              style={beside ? { maxWidth: `calc(var(--bubble-max) + ${bubbleInset}px)` } : undefined}
            >
              <MessageMenuContext.Provider value={readMenu}>{children}</MessageMenuContext.Provider>
            </div>
            {beside && bar}
          </div>
          {files}
          {/* A phone has no bar: touch and hold opens the menu, and More Reactions opens here. */}
          {actions && isPhone && canReact && <ReactionPicker open={picking} onOpenChange={setPicking} onPick={(emoji) => actions.react(emoji, item)} picked={reactions.find((reaction) => !reaction.byAgent)?.emoji ?? null} />}
          {isReading && (
            <button
              type="button"
              onClick={stopReadAloud}
              style={{ marginLeft: isMine ? 0 : bubbleInset }}
              className="mt-1 flex items-center gap-1 rounded-full bg-selection px-2.5 py-1 text-[12px] font-medium text-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Square className="size-3 fill-current" aria-hidden="true" /> Stop Reading
            </button>
          )}
          {reactions.length > 0 && <Reactions item={item} isMine={isMine} inset={bubbleInset} />}
          {!beside && bar && <div style={{ marginLeft: isMine ? 0 : bubbleInset }}>{bar}</div>}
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

