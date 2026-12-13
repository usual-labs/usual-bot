/**
 * Port of the chat-handling items in ThreadPane.swift's `moreMenu` and RoomPane.swift's iPhone More
 * menu, for the phone's ⋯: Copy Link and New Chat… (Bot Chats only), then Find in Chat (or Room)
 * once the conversation has loaded. Go To… (the chat outline) isn't on the web.
 */
import { AppWindow, Link, type LucideIcon, Search, SquarePen } from 'lucide-react'
import { type MenuEntry, separator } from '@/components/menu'
import { chatLinkEntries, copyChatLink, openChatWindow } from '@/features/shell/chatLinks'
import type { ShellUI } from '@/features/shell/ShellContext'
import { type ChatFinder, useLoadedFinder } from '@/features/thread/chatFinder'
import { askNewChat } from '@/features/thread/NewChat'
import type { ChatThread } from '@/model/chat/ChatThread'
import { newChatUnavailable, offersNewChat } from '@/model/chat/freshChat'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export function useChatMoreEntries(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread | null): () => MenuEntry[] {
  const finder = useLoadedFinder(contact.id)
  return () => {
    const entries: MenuEntry[] = [...chatLinkEntries(gateway.id, contact.id)]
    if (thread && offersNewChat(contact, thread)) {
      // There, but dimmed with its reason while it can't start.
      const reason = newChatUnavailable(gateway, thread, contact.name)
      entries.push({ kind: 'item', label: 'New Chat…', icon: SquarePen, disabled: reason !== null, detail: reason ?? undefined, onSelect: () => askNewChat(shell, gateway, contact, thread) })
    }
    if (finder) {
      entries.push(separator, { kind: 'item', label: findTitle(contact), icon: Search, onSelect: () => openAfterMenu(finder) })
    }
    return entries
  }
}

function findTitle(contact: Contact): string {
  return contact.kind === 'room' ? 'Find in Room' : 'Find in Chat'
}

/** A menu or the palette gives focus back to what had it once it has gone, after its closing animation: the find field takes it after that. */
function openAfterMenu(finder: ChatFinder) {
  let frames = 0
  const wait = () => {
    // A second at most, in case something else stays open.
    if (document.querySelector('[role="menu"], [role="dialog"][data-state="open"]') && frames++ < 60) {
      requestAnimationFrame(wait)
      return
    }
    requestAnimationFrame(() => finder.open())
  }
  requestAnimationFrame(wait)
}

export interface PaletteChatAction {
  id: string
  title: string
  icon: LucideIcon
  keys?: string
  run: () => void
}

/** The palette's actions for the chat or room on screen (File ▸ New Chat, Open in New Window and Copy Link, Edit ▸ Find on the Mac). */
export function paletteChatActions(
  shell: ShellUI,
  gateway: GatewayModel,
  contact: Contact | null,
  thread: ChatThread | null,
  finder: ChatFinder | null,
  options: { wide: boolean; findKeys?: string }
): PaletteChatAction[] {
  if (!contact) return []
  const actions: PaletteChatAction[] = []
  if (thread && offersNewChat(contact, thread) && newChatUnavailable(gateway, thread, contact.name) === null) {
    actions.push({ id: 'new-chat', title: `New Chat with ${contact.name}…`, icon: SquarePen, run: () => askNewChat(shell, gateway, contact, thread) })
  }
  if (finder) actions.push({ id: 'find-in-chat', title: findTitle(contact), icon: Search, keys: options.findKeys, run: () => openAfterMenu(finder) })
  if (options.wide) actions.push({ id: 'open-window', title: 'Open in New Window', icon: AppWindow, run: () => openChatWindow(gateway.id, contact.id) })
  actions.push({ id: 'copy-link', title: contact.kind === 'room' ? 'Copy Link to Room' : 'Copy Link to Chat', icon: Link, run: () => copyChatLink(gateway.id, contact.id) })
  return actions
}
