/**
 * Port of UsualUI/Thread/MessageActions.swift's `MessageActions` and its menu: what you can do to a
 * message. Set by the chat or room; reactions exist only in chats with one Bot (rooms have no
 * reaction call). One menu, two ways in: right-click (or touch and hold) and the ⋯ on the bar.
 */
import { Copy, EyeOff, Link, MessageSquareQuote, Pencil, Pin, PinOff, Reply, RotateCw, Smile, Square, Undo2, Volume2 } from 'lucide-react'
import { createContext } from 'react'
import { announce } from '@/components/announce'
import { type MenuEntry, separator, tidy } from '@/components/menu'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isLinkable } from '@/features/shell/messageRef'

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
  /** Pin and Unpin, kept in this browser (`messagePins`); absent hides them. */
  pins?: MessagePins | null
  /** Copy Link: the page's address for the message (`chatLinks.ts`); absent hides it. */
  copyLink?: ((item: TranscriptItem) => void) | null
}

/** Pin and Unpin in a message's menu. Kept in this browser with the chat's draft: Hermes has no pins, so another browser or device doesn't see them. */
export interface MessagePins {
  canPin: (item: TranscriptItem) => boolean
  isPinned: (item: TranscriptItem) => boolean
  toggle: (item: TranscriptItem) => void
}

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
  /** More Reactions…: the whole palette. */
  pickReaction: () => void
}

/** The message's menu: reactions, then Reply, Mark as Unread and Pin, as Grok groups them; Copy, Copy Link and Read Aloud; then Edit, Try Again and Undo, greyed out with the reason when they can't run. */
export function messageMenu(actions: MessageActions, state: MenuState): MenuEntry[] {
  const { item } = state
  const entries: MenuEntry[] = []
  if (actions.canReact(item)) {
    entries.push({
      kind: 'sub',
      label: 'React',
      icon: Smile,
      entries: [
        ...quickReactions.map((emoji): MenuEntry => ({ kind: 'item', label: emoji, onSelect: () => actions.react(emoji, item), checked: item.reactions.some((reaction) => !reaction.byAgent && reaction.emoji === emoji) })),
        separator,
        { kind: 'item', label: 'More Reactions…', onSelect: state.pickReaction }
      ]
    })
  }
  if (state.selection.trim() !== '') entries.push({ kind: 'item', label: 'Reply to Selection', icon: MessageSquareQuote, onSelect: () => actions.quote(item, state.selection) })
  entries.push({ kind: 'item', label: 'Reply', icon: Reply, onSelect: () => actions.reply(item) })
  if (actions.markUnread) {
    const mark = actions.markUnread
    entries.push({
      kind: 'item',
      label: 'Mark as Unread',
      icon: EyeOff,
      onSelect: () => {
        mark(item)
        announce('Marked as unread')
      }
    })
  }
  if (actions.pins?.canPin(item)) {
    const pins = actions.pins
    const pinned = pins.isPinned(item)
    entries.push({ kind: 'item', label: pinned ? 'Unpin' : 'Pin', icon: pinned ? PinOff : Pin, onSelect: () => pins.toggle(item) })
  }
  entries.push(separator, { kind: 'item', label: 'Copy', icon: Copy, onSelect: state.copy })
  if (actions.copyLink && isLinkable(item)) {
    const copyLink = actions.copyLink
    entries.push({ kind: 'item', label: 'Copy Link', icon: Link, onSelect: () => copyLink(item) })
  }
  if (state.readsAloud) entries.push({ kind: 'item', label: state.isReading ? 'Stop Reading' : 'Read Aloud', icon: state.isReading ? Square : Volume2, onSelect: state.readAloud })
  const canEdit = actions.canEdit(item)
  const canRetry = actions.canRetry(item)
  const canUndo = actions.canRewind(item)
  if (canEdit || canRetry || canUndo) {
    const reason = actions.rewindUnavailable(item)
    entries.push(separator)
    if (canEdit) entries.push({ kind: 'item', label: 'Edit', icon: Pencil, disabled: reason !== null, onSelect: () => actions.edit(item) })
    if (canRetry) entries.push({ kind: 'item', label: 'Try Again', icon: RotateCw, disabled: reason !== null, onSelect: () => actions.retry(item) })
    if (canUndo) entries.push({ kind: 'item', label: 'Undo', icon: Undo2, destructive: true, disabled: reason !== null, onSelect: () => actions.undo(item) })
    if (reason) entries.push({ kind: 'note', label: reason })
  }
  return tidy(entries)
}
