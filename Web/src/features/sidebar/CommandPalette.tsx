/**
 * Port of UsualUI/Contacts/CommandPalette.swift: find a chat or a message, or run an action, from
 * the keyboard (⌘K, or the sidebar's Search). Chats by their newest message, then the few actions,
 * then the messages that match (`SearchResults`), so a long list of messages doesn't push the
 * actions out of sight. The web's own actions: Keyboard Shortcuts, the other gateway, Add Gateway,
 * the sidebar, a voice call with the open chat's Bot, and Routines (the Mac's ⇧⌘R, which a browser
 * keeps for reloading).
 */
import { Command as CommandPrimitive } from 'cmdk'
import {
  AudioLines,
  Clock,
  Contrast,
  Keyboard,
  LibraryBig,
  ListFilter,
  MailOpen,
  Moon,
  Search,
  PanelLeft,
  Plus,
  Server,
  Settings,
  Sun,
  UserPlus,
  type LucideIcon
} from 'lucide-react'
import { useRef, useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { Command, CommandGroup, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { formatCombo, isAppleKeyboard, type ShortcutId, shortcutLabels, shortcuts } from '@/features/shell/keyboard'
import { openLibrary } from '@/features/library/LibraryView'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { routeContactId } from '@/features/shell/routes'
import { useShell } from '@/features/shell/ShellContext'
import { SearchResults } from '@/features/search/SearchResults'
import { contactMatches } from '@/features/sidebar/chatOrder'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { paletteChatActions } from '@/features/thread/chatMore'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import type { AppModel } from '@/model/AppModel'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useScrollCue } from '@/lib/scrollCue'
import { useEndOnPartRow } from '@/lib/partRow'
import { useThread } from '@/model/react'
import { markAllRead, unreadOnly } from '@/model/sidebar/unread'
import { appearance, type Appearance, setAppearance } from '@/theme/appearance'

interface Action {
  id: string
  title: string
  detail?: string
  icon: LucideIcon
  keys?: string
  run: () => void
}

/** The chats a palette search lists: newest first, by name or last message. */
export function paletteChats(contacts: Contact[], query: string): Contact[] {
  return contacts.filter((contact) => contactMatches(contact, query)).sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0))
}

/** Actions whose title has the search in it; all of them with none. */
export function matchingActions<T extends { title: string }>(actions: T[], query: string): T[] {
  const term = query.trim().toLocaleLowerCase()
  return term ? actions.filter((action) => action.title.toLocaleLowerCase().includes(term)) : actions
}

export function CommandPalette({ app, gateway, numbers }: { app: AppModel; gateway: GatewayModel; numbers: Map<string, number> }) {
  const shell = useShell()
  return (
    <Dialog open={shell.palette} onOpenChange={shell.setPalette}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[88px] w-[574px] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden rounded-[20px] border-0 bg-floating p-0 shadow-float sm:max-w-[574px]"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Search chats, messages and actions</DialogDescription>
        {shell.palette && <PaletteBody app={app} gateway={gateway} numbers={numbers} close={() => shell.setPalette(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function PaletteBody({ app, gateway, numbers, close }: { app: AppModel; gateway: GatewayModel; numbers: Map<string, number> } & { close: () => void }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const route = useShellRoute()
  const [query, setQuery] = useState('')
  const list = useRef<HTMLDivElement>(null)
  useScrollCue(list)
  useEndOnPartRow(list, '[cmdk-item]', 400)
  const apple = isAppleKeyboard()
  const openId = routeContactId(route)
  const open = openId ? gateway.contact(openId) : null
  const thread = useThread(open?.kind === 'agent' ? open.id : null)
  const finder = useLoadedFinder(open?.id ?? null)
  const contacts = gateway.sidebarContacts
  const byId = new Map([...gateway.hiddenBots, ...contacts].map((contact) => [contact.id, contact]))
  const membersOf = (contact: Contact) => contact.memberIds.flatMap((id) => byId.get(id) ?? [])
  const bots = contacts.filter((contact) => contact.kind === 'agent').length + gateway.hiddenBots.length
  const keys = (id: ShortcutId) => shortcutLabels(shortcuts[id], apple)[0]
  const current = appearance()
  const theme = (value: Appearance, title: string, icon: LucideIcon): Action => ({
    id: `theme-${value}`,
    title,
    detail: current === value ? 'Current' : undefined,
    icon,
    run: () => setAppearance(value)
  })

  const actions: Action[] = [
    { id: 'new-bot', title: 'New Bot', icon: UserPlus, keys: keys('newBot'), run: shell.newBot },
    ...(bots >= 2 ? [{ id: 'new-room', title: 'New Room', icon: Plus, keys: keys('newRoom'), run: shell.newRoom }] : []),
    { id: 'library', title: 'Library', detail: 'Files, images and links', icon: LibraryBig, keys: keys('library'), run: () => openLibrary(shell, gateway) },
    ...(contacts.some(hasUnread) ? [{ id: 'mark-all-read', title: 'Mark All as Read', icon: MailOpen, run: () => markAllRead(gateway) }] : []),
    { id: 'unread-only', title: unreadOnly.on ? 'Show All Chats' : 'Show Unread Only', icon: ListFilter, run: () => unreadOnly.toggle() },
    { id: 'settings', title: 'Settings', icon: Settings, keys: keys('settings'), run: () => navigation.openSettings() },
    { id: 'routines', title: 'Routines', icon: Clock, run: () => navigation.openRoutines() },
    { id: 'shortcuts', title: 'Keyboard Shortcuts', icon: Keyboard, keys: keys('keyboardShortcuts'), run: () => shell.setShortcutsSheet(true) },
    theme('system', 'Theme: System', Contrast),
    theme('light', 'Theme: Light', Sun),
    theme('dark', 'Theme: Dark', Moon),
    ...app.signedIn
      .filter((summary) => summary.id !== gateway.id)
      .map((summary) => ({
        id: `gateway-${summary.id}`,
        title: `Switch to ${gatewayName(summary)}`,
        detail: app.gatewaysWithNews.has(summary.id) ? 'New notifications' : undefined,
        icon: Server,
        run: () => navigation.openGateway(summary.id)
      })),
    ...(app.canAddGateway ? [{ id: 'add-gateway', title: 'Add Gateway…', icon: Plus, run: () => app.addGateway() }] : []),
    ...(shell.isPhone ? [] : [{ id: 'sidebar', title: shell.isRail ? 'Expand Sidebar' : 'Collapse Sidebar', icon: PanelLeft, keys: keys('toggleSidebar'), run: shell.toggleSidebar }]),
    ...(open?.kind === 'agent' && thread?.phase === 'ready' && shell.calling !== open.id
      ? [{ id: 'call', title: `Voice Call with ${open.name}`, icon: AudioLines, run: () => shell.startCall(open.id) }]
      : []),
    ...paletteChatActions(shell, gateway, open, thread, finder, { wide: !shell.isPhone, findKeys: keys('findInChat'), exportKeys: keys('exportChat') })
  ]

  const chats = paletteChats(contacts, query)
  const shownActions = matchingActions(actions, query)
  const term = query.trim()
  const run = (action: () => void) => {
    close()
    action()
  }

  return (
    <Command shouldFilter={false} loop className="rounded-none bg-transparent">
      <div className="flex h-[52px] items-center gap-2.5 border-b border-border px-[18px]">
        <Search className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
        <CommandPrimitive.Input
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder="Search chats, messages and actions"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-secondary-ink"
        />
      </div>
      <div className="scroll-cue-y [--cue-bg:var(--floating)]">
      <CommandList ref={list} className="max-h-[400px] p-2">
        {chats.length > 0 && (
          <CommandGroup heading={term ? 'Chats' : undefined} className="p-0">
            {chats.map((contact) => (
              <CommandItem key={contact.id} value={`chat:${contact.id}`} onSelect={() => run(() => navigation.openContact(contact.id))} className="h-[50px] gap-3 rounded-[12px] px-2.5">
                <ContactAvatar contact={contact} members={membersOf(contact)} size={32} showsStatus={false} />
                <Row title={contact.name} detail={contact.preview} />
                {numbers.has(contact.id) && <CommandShortcut>{formatCombo({ key: String(numbers.get(contact.id)), alt: true }, apple)}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {shownActions.length > 0 && (
          <CommandGroup heading={term ? 'Actions' : undefined} className="p-0">
            {shownActions.map((action) => (
              <CommandItem key={action.id} value={action.id} onSelect={() => run(action.run)} className="h-[50px] gap-3 rounded-[12px] px-2.5">
                <span className="grid size-8 shrink-0 place-items-center text-secondary-ink">
                  <action.icon className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <Row title={action.title} detail={action.detail} />
                {action.keys && <CommandShortcut className="tracking-normal">{action.keys}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {/* It also says when nothing matches at all, as only it knows whether messages do. */}
        <SearchResults gatewayId={gateway.id} query={query} variant="palette" onOpen={close} nothingElse={!chats.length && !shownActions.length} />
      </CommandList>
      </div>
    </Command>
  )
}

function Row({ title, detail }: { title: string; detail?: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-px">
      <span className="truncate text-[14px] font-medium text-ink">{title}</span>
      {detail && <span className="truncate text-[12.5px] text-secondary-ink">{detail}</span>}
    </span>
  )
}
