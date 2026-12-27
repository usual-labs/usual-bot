/**
 * Port of `ChatMoreItems` and `ChatCopyItems` in ThreadPane.swift and RoomPane.swift's iPhone More
 * menu: what a chat's menus hold about the chat itself. `useChatMoreEntries` is the phone's ⋯ after
 * View Profile and Voice Call; a wide page's menu on the name is ChatHeader.tsx's.
 */
import { AppWindow, Link, ListTree, type LucideIcon, Search, Share, ShieldCheck } from 'lucide-react'
import { type MenuEntry, separator } from '@/components/menu'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { chatLinkEntries, copyChatLink, openChatWindow } from '@/features/shell/chatLinks'
import type { ShellUI } from '@/features/shell/ShellContext'
import { type ChatFinder, useLoadedFinder } from '@/features/thread/chatFinder'
import { askExportChat } from '@/features/thread/ExportChatSheet'
import { askGoTo } from '@/features/thread/GoToSheet'
import type { ChatThread } from '@/model/chat/ChatThread'
import { offersExport } from '@/model/chat/chatExport'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** Open in New Window (wide only), Copy Link and Export Chat (Bot Chats only): `ChatCopyItems`. */
export function chatCopyEntries(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread | null): MenuEntry[] {
  const entries: MenuEntry[] = [...chatLinkEntries(gateway.id, contact.id)]
  if (contact.kind === 'agent' && offersExport(gateway, thread)) {
    entries.push({ kind: 'item', label: 'Export Chat', icon: Share, onSelect: () => askExportChat(shell, gateway, contact, thread) })
  }
  return entries
}

export function useChatMoreEntries(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread | null, openAllowed: () => void): () => MenuEntry[] {
  const finder = useLoadedFinder(contact.id)
  return () => {
    const entries: MenuEntry[] = [...alertMenuEntries(gateway, contact), ...chatCopyEntries(shell, gateway, contact, thread)]
    if (contact.kind === 'agent' && thread) entries.push({ kind: 'item', label: allowedTitle, icon: ShieldCheck, onSelect: openAllowed })
    if (finder) {
      entries.push(
        separator,
        { kind: 'item', label: findTitle(contact), icon: Search, onSelect: () => openAfterMenu(finder) },
        { kind: 'item', label: 'Go To', icon: ListTree, onSelect: () => askGoTo(shell, finder) }
      )
    }
    return entries
  }
}

/** What a Bot may do without asking, a page of its profile. */
export const allowedTitle = 'What You’ve Allowed'

function findTitle(contact: Contact): string {
  return contact.kind === 'room' ? 'Find in Room' : 'Find in Chat'
}

/** A menu or the palette gives focus back to what had it once it has gone, after its closing animation: the find field takes it after that. */
export function openAfterMenu(finder: ChatFinder) {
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

/** The palette's actions for the chat or room on screen (File ▸ Open in New Window and Copy Link, Edit ▸ Find on the Mac). */
export function paletteChatActions(
  shell: ShellUI,
  gateway: GatewayModel,
  contact: Contact | null,
  thread: ChatThread | null,
  finder: ChatFinder | null,
  options: { wide: boolean; findKeys?: string; exportKeys?: string }
): PaletteChatAction[] {
  if (!contact) return []
  const actions: PaletteChatAction[] = []
  if (contact.kind === 'agent' && offersExport(gateway, thread)) {
    actions.push({ id: 'export-chat', title: 'Export Chat', icon: Share, keys: options.exportKeys, run: () => askExportChat(shell, gateway, contact, thread) })
  }
  if (finder) actions.push({ id: 'find-in-chat', title: findTitle(contact), icon: Search, keys: options.findKeys, run: () => openAfterMenu(finder) })
  if (options.wide) actions.push({ id: 'open-window', title: 'Open in New Window', icon: AppWindow, run: () => openChatWindow(gateway.id, contact.id) })
  actions.push({ id: 'copy-link', title: contact.kind === 'room' ? 'Copy Link to Room' : 'Copy Link to Chat', icon: Link, run: () => copyChatLink(gateway.id, contact.id) })
  return actions
}
