/** A Bot's side chats in its Space, newest first. A click opens one as a tab; right-click or ⋯ has the rest. */
import { AppWindowMac, Ellipsis, MessagesSquare, PanelRight, Trash2 } from 'lucide-react'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { tabPath, useShellNavigation } from '@/features/shell/navigation'
import { openInOwnWindow } from '@/features/shell/ownWindows'
import { useShell } from '@/features/shell/ShellContext'
import { sideChatFailed } from '@/features/sideChats/startSideChat'
import { stamp } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { shownName, type SideChat } from '@/model/sideChats/sideChat'

export function SideChatRows({ gateway, contact, chats }: { gateway: GatewayModel; contact: Contact; chats: SideChat[] }) {
  const navigation = useShellNavigation()
  const shell = useShell()
  return (
    <ul aria-label="Side Chats" className="m-0 flex list-none flex-col px-1 py-1">
      {chats.map((chat) => {
        const tab = { kind: 'sideChat', id: chat.id } as const
        const open = () => navigation.openTab(tab)
        const entries: MenuEntry[] = [
          { kind: 'item', label: 'Open', icon: PanelRight, onSelect: open },
          { kind: 'item', label: 'Open in New Window', icon: AppWindowMac, onSelect: () => openInOwnWindow(tabPath(gateway.id, contact.id, tab)) },
          separator,
          { kind: 'item', label: 'Delete…', icon: Trash2, destructive: true, onSelect: () => shell.showDialog((close) => <DeleteSideChat gateway={gateway} chat={chat} close={close} />) }
        ]
        return <SideChatRow key={chat.id} chat={chat} entries={entries} open={open} />
      })}
    </ul>
  )
}

function SideChatRow({ chat, entries, open }: { chat: SideChat; entries: MenuEntry[]; open: () => void }) {
  const name = shownName(chat)
  const line = chat.addedAt !== undefined ? 'Added to the main chat' : (chat.line ?? 'No reply yet')
  const time = stamp(chat.lastActive ?? chat.startedAt)
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <li className="flex items-center gap-1 px-2">
          <button
            type="button"
            onClick={open}
            aria-label={`Side chat, ${name}, ${line}, ${time}`}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[10px] px-2 py-1.5 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-selection text-secondary-ink">
              <MessagesSquare className="size-[18px]" strokeWidth={1.75} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-medium text-ink">{name}</span>
              <span className="truncate text-[12.5px] text-secondary-ink">{line}</span>
            </span>
            <span className="shrink-0 text-[12px] text-secondary-ink">{time}</span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={`More for ${name}`} className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <Ellipsis className="size-4" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44 bg-floating shadow-float">
              <DropdownMenuEntries entries={entries} />
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-44 bg-floating shadow-float">
        <ContextMenuEntries entries={entries} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

function DeleteSideChat({ gateway, chat, close }: { gateway: GatewayModel; chat: SideChat; close: () => void }) {
  return (
    <AlertDialog open onOpenChange={(isOpen) => !isOpen && close()}>
      <AlertDialogContent className="bg-floating shadow-float">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{shownName(chat)}”?</AlertDialogTitle>
          <AlertDialogDescription>It’s deleted from your gateway, on every device. The main chat stays as it is.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void gateway.sideChats.remove(chat.id).catch(sideChatFailed('Couldn’t delete the side chat'))}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
