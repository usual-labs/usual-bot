/** What you can do to a chat's or a room's messages, as the web's `useChatActions` and `useRoomActions` have it. */
import { useMemo } from 'react'
import { composerState } from '@/features/composer/composerState'
import { quoted, quoteOfMessage, quoteOfSelection } from '@/features/composer/quotes'
import type { MessageActions } from '@/features/thread/messageActions'
import { messagePins } from '@/features/thread/messagePins'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { replyWith } from '../composer/asked'
import { copyLink } from '../list/menus'
import type { AuthorOf } from './rows'

/** Made again only when what they decide on changes: every message holds them. */
export function useChatActions(gateway: GatewayModel, contact: Contact, thread: ChatThread): MessageActions {
  const { id, name } = contact
  const decides = [thread.lastSent?.id, thread.retryReply?.id, thread.rewindUnavailable, thread.tryAgainUnavailable, thread.isAttached, thread.phase].join('|')
  return useMemo<MessageActions>(() => {
    const composer = () => composerState(gateway.id, id)
    return {
      agentName: name,
      canReact: (item) => thread.canReact(item),
      react: (emoji, item) => thread.react(emoji, item),
      reply: (item) => {
        const quote = quoted(item, name)
        if (quote) replyWith(gateway, id, quoteOfMessage(quote.author, quote.text))
      },
      quote: (item, words) => replyWith(gateway, id, quoteOfSelection(quoted(item, name)?.author ?? name, words)),
      // Hermes can't go back to one it has summed up.
      canEdit: (item) => item.content.kind === 'user' && item.id >= 0,
      canRetry: (item) => item.id === thread.retryReply?.id,
      canRewind: (item) => item.id === thread.lastSent?.id,
      rewindUnavailable: (item) => (item.id === thread.retryReply?.id ? thread.tryAgainUnavailable : thread.rewindUnavailable),
      edit: (item) => composer().startEditing(gateway.drafts, item),
      retry: () => composer().tryAgain(thread),
      undo: () => composer().undo(thread),
      markUnread: (item) => {
        const now = gateway.contact(id)
        if (now) gateway.markUnread(now, thread.readableItem(item.id))
      },
      pins: messagePins(gateway, id, (item) => (item.content.kind === 'user' ? 'You' : name)),
      copyLink: (item) => void copyLink(gateway, id, item)
    }
    // `decides` stands for what the menu's choices read from the chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, id, name, thread, decides])
}

/** Rooms have no reactions, edits or read marks. Answering a Bot sends your message to that Bot only. */
export function useRoomActions(gateway: GatewayModel, contact: Contact, room: RoomThread, authorOf: AuthorOf): MessageActions {
  const { id, name } = contact
  return useMemo<MessageActions>(() => {
    const sender = (item: TranscriptItem) => {
      if (item.content.kind !== 'member') return { author: 'You', mention: null }
      const handle = room.state.anyMember(item.content.id)?.handle ?? null
      return { author: authorOf(item.content.id)?.name ?? handle ?? item.content.id, mention: handle }
    }
    const never = () => false
    const nothing = () => undefined
    return {
      agentName: name,
      canReact: never,
      react: nothing,
      reply: (item) => {
        if (item.content.kind !== 'user' && item.content.kind !== 'member') return
        const { author, mention } = sender(item)
        replyWith(gateway, id, quoteOfMessage(author, item.content.text, mention))
      },
      quote: (item, words) => {
        const { author, mention } = sender(item)
        replyWith(gateway, id, quoteOfSelection(author, words, mention))
      },
      canEdit: never,
      canRetry: never,
      canRewind: never,
      rewindUnavailable: () => null,
      edit: nothing,
      retry: nothing,
      undo: nothing,
      markUnread: null,
      pins: messagePins(gateway, id, (item) => (item.content.kind === 'member' ? sender(item).author : item.content.kind === 'user' ? 'You' : name)),
      copyLink: (item) => void copyLink(gateway, id, item)
    }
  }, [gateway, id, name, room, authorOf])
}
