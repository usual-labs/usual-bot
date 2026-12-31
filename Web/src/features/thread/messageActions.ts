/**
 * What you can do to a message. Set by the chat or room; reactions exist only in chats with one Bot (rooms
 * have no reaction call). One menu, two ways in: right-click (or touch and hold) and the ⋯ on the bar.
 */
import { Copy, EyeOff, Link, MessageSquareQuote, MessagesSquare, Pencil, Pin, PinOff, Reply, RotateCw, Square, Undo2, Volume2 } from 'lucide-react'
import { createContext } from 'react'
import { announce } from '@/components/announce'
import { type MenuEntry, separator, tidy } from '@/components/menu'
import { dateText } from '@/features/thread/dateLabels'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isLinkable } from '@/model/links/messageRef'

/** The quick reactions, as in Messages and Grok, and the rest behind More Reactions. */
export const quickReactions = ['👍', '👎', '❤️', '😂', '🎉']
export const moreReactions = ['🙏', '👀', '🔥', '✅', '💯', '🤔', '😮', '😢', '👏', '🚀', '💡', '⚠️', '🙌', '😅', '🤝', '⭐️', '🧐', '❌']

export interface MessageActions {
  /** Who a conversation's messages are with, for quotes and screen readers. */
  agentName: string
  canReact: (item: TranscriptItem) => boolean
  react: (emoji: string | null, item: TranscriptItem) => void
  reply: (item: TranscriptItem) => void
  /** Quotes the words you selected in a message in your next one. */
  quote: (item: TranscriptItem, words: string) => void
  /** Chats only: a message of yours, which can be edited. */
  canEdit: (item: TranscriptItem) => boolean
  /** Chats only: the Bot's last reply, which can be asked again. */
  canRetry: (item: TranscriptItem) => boolean
  /** Chats only: your last message, which can be taken back. */
  canRewind: (item: TranscriptItem) => boolean
  /** Why those can't run on this message right now; they show greyed out with it. */
  rewindUnavailable: (item: TranscriptItem) => string | null
  edit: (item: TranscriptItem) => void
  retry: (item: TranscriptItem) => void
  undo: (item: TranscriptItem) => void
  /** Chats only: Mark as Unread from this message, which opening the chat again goes back to. `null` hides it. */
  markUnread: ((item: TranscriptItem) => void) | null
  /** Take This Aside: a side chat that starts with this message; absent hides it. */
  takeAside?: ((item: TranscriptItem) => void) | null
  /** Pin and Unpin, kept in this app (`messagePins`); absent hides them. */
  pins?: MessagePins | null
  /** Copy Link: the page's address for the message (`chatLinks.ts`); absent hides it. */
  copyLink?: ((item: TranscriptItem) => void) | null
}

/** Pin and Unpin in a message's menu. Kept in this app with the chat's draft: Hermes has no pins, so another device doesn't see them. */
export interface MessagePins {
  canPin: (item: TranscriptItem) => boolean
  isPinned: (item: TranscriptItem) => boolean
  toggle: (item: TranscriptItem) => void
}

/** The menu of the message something in it belongs to, for that thing's own menu to end with (a table's card). */
export const MessageMenuContext = createContext<(() => MenuEntry[]) | null>(null)

export const MessageActionsContext = createContext<MessageActions | null>(null)

export interface MenuState {
  item: TranscriptItem
  /** The words Copy takes. */
  text: string
  /** A Bot's words can be read aloud; your own messages and command output can't. */
  readsAloud: boolean
  isReading: boolean
  /** Words picked in this message, which Reply to Selection quotes. */
  selection: string
  copy: () => void
  readAloud: () => void
  /** More Reactions: every emoji. */
  pickReaction: () => void
}

/**
 * The message's whole menu, on right-click and on touch and hold: a row of reactions, then Reply,
 * Copy, Copy Link, Read Aloud, Mark as Unread and Pin; then Edit, Try Again and Undo. A phone groups
 * them as the iPhone app's sheet does: what you do in the chat first, then what you do with the words.
 */
export function messageMenu(actions: MessageActions, state: MenuState, phone: boolean): MenuEntry[] {
  const { item } = state
  const entries: MenuEntry[] = []
  if (actions.canReact(item)) {
    const mine = item.reactions.find((reaction) => !reaction.byAgent)?.emoji
    entries.push(
      {
        kind: 'palette',
        items: [
          ...quickReactions.map((emoji) => ({ glyph: emoji, label: `React ${emoji}`, checked: emoji === mine, onSelect: () => actions.react(emoji, item) })),
          { glyph: '+', label: 'More Reactions', onSelect: state.pickReaction }
        ]
      },
      separator
    )
  }
  if (state.selection.trim() !== '') entries.push({ kind: 'item', label: 'Reply to Selection', icon: MessageSquareQuote, onSelect: () => actions.quote(item, state.selection) })
  entries.push({ kind: 'item', label: 'Reply', icon: Reply, onSelect: () => actions.reply(item) }, ...asideEntry(actions, item))
  const keeping = [...unreadEntry(actions, item), ...pinEntry(actions, item)]
  if (phone) entries.push(...keeping, separator)
  entries.push(copyEntry(state), ...linkEntry(actions, item), ...readEntry(state))
  if (!phone) entries.push(...keeping)
  else entries.push(separator)
  return tidy([...entries, ...rewindEntries(actions, item)])
}

/** What ⋯ on the hover bar holds. Beside a bubble that's also the time, Copy and Read Aloud, which are on the bar itself under a message. */
export function barMenu(actions: MessageActions, state: MenuState, beside: boolean): MenuEntry[] {
  const { item } = state
  const moved: MenuEntry[] = beside ? [...(item.date === null ? [] : [{ kind: 'note' as const, label: dateText(new Date(item.date)) }]), copyEntry(state), ...readEntry(state), separator] : []
  return tidy([...moved, ...asideEntry(actions, item), ...linkEntry(actions, item), ...unreadEntry(actions, item), ...pinEntry(actions, item), separator, ...rewindEntries(actions, item)])
}

function asideEntry({ takeAside }: MessageActions, item: TranscriptItem): MenuEntry[] {
  return takeAside ? [{ kind: 'item', label: 'Take This Aside', icon: MessagesSquare, onSelect: () => takeAside(item) }] : []
}

const copyEntry = (state: MenuState): MenuEntry => ({ kind: 'item', label: 'Copy', icon: Copy, onSelect: state.copy })

function linkEntry(actions: MessageActions, item: TranscriptItem): MenuEntry[] {
  const { copyLink } = actions
  return copyLink && isLinkable(item) ? [{ kind: 'item', label: 'Copy Link', icon: Link, onSelect: () => copyLink(item) }] : []
}

function readEntry(state: MenuState): MenuEntry[] {
  return state.readsAloud ? [{ kind: 'item', label: state.isReading ? 'Stop Reading' : 'Read Aloud', icon: state.isReading ? Square : Volume2, onSelect: state.readAloud }] : []
}

function unreadEntry(actions: MessageActions, item: TranscriptItem): MenuEntry[] {
  const { markUnread } = actions
  if (!markUnread) return []
  return [
    {
      kind: 'item',
      label: 'Mark as Unread',
      icon: EyeOff,
      onSelect: () => {
        markUnread(item)
        announce('Marked as unread')
      }
    }
  ]
}

function pinEntry(actions: MessageActions, item: TranscriptItem): MenuEntry[] {
  const { pins } = actions
  if (!pins?.canPin(item)) return []
  const pinned = pins.isPinned(item)
  return [{ kind: 'item', label: pinned ? 'Unpin' : 'Pin', icon: pinned ? PinOff : Pin, onSelect: () => pins.toggle(item) }]
}

/** Edit, Try Again and Undo, greyed out with the reason when they can't run. */
function rewindEntries(actions: MessageActions, item: TranscriptItem): MenuEntry[] {
  const reason = actions.rewindUnavailable(item)
  const disabled = reason !== null
  const entries: MenuEntry[] = []
  if (actions.canEdit(item)) entries.push({ kind: 'item', label: 'Edit', icon: Pencil, disabled, onSelect: () => actions.edit(item) })
  if (actions.canRetry(item)) entries.push({ kind: 'item', label: 'Try Again', icon: RotateCw, disabled, onSelect: () => actions.retry(item) })
  if (actions.canRewind(item)) entries.push({ kind: 'item', label: 'Undo', icon: Undo2, destructive: true, disabled, onSelect: () => actions.undo(item) })
  if (entries.length > 0 && reason) entries.push({ kind: 'note', label: reason })
  return entries
}
