/**
 * Port of the chat's bar in UsualUI/Thread/ThreadPane.swift (`NamePill`, `ChatMoreItems`), for Bots
 * and rooms alike (RoomPane.swift uses the same bar).
 *
 * On a wide page the bar holds only who the chat is with: the picture, the name and what's going on
 * (`NameLine`), which opens the profile or the room's details (⌘I). A call, Find, the Bot's
 * computer, browser and terminal are in its menu and at the top of the profile (`botActions`). On a
 * phone the name is a pill between Back and the Bot's screens and ⋯.
 */
import { AudioLines, ChevronLeft, Ellipsis, Globe, type LucideIcon, Monitor, ShieldCheck, UserRound } from 'lucide-react'
import { useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { linkNote } from '@/gateway/linkStatus'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { botActionEntries, useBotActions } from '@/features/shell/botActions'
import { withShortcut } from '@/features/shell/keyboard'
import { useDelayedNote } from '@/features/shell/LinkNotes'
import { nameLineFor, NameLineView } from '@/features/shell/NameLine'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { useScreenButtons } from '@/features/screen/ScreenView'
import { allowedTitle, chatCopyEntries, useChatMoreEntries } from '@/features/thread/chatMore'
import type { NameLine } from '@/model/chat/nameLine'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useThread } from '@/model/react'
import { isOwnWindow } from '@/lib/ownWindow'
import { cn } from '@/lib/utils'

export function ChatHeader({ gateway, contact, members, panelShown }: { gateway: GatewayModel; contact: Contact; members: Contact[]; panelShown: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const isBot = contact.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const { advancedView } = useChatPreferences()
  const note = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  const line = nameLineFor({ contact, members: members.length, thread, note, advanced: advancedView, phone: shell.isPhone })
  const name = { contact, members, line, onClick: () => navigation.toggleDetails(), hint: isBot ? 'Shows routines and details' : 'Shows who’s in the room' }

  if (shell.isPhone) {
    return (
      // The name between Back and the buttons, centred in the room they leave.
      <header className="desktop-drag flex h-[60px] shrink-0 items-center gap-2 bg-pane px-3">
        <IconButton label="Chats" tip="Back to Chats" icon={ChevronLeft} size={44} onClick={() => navigation.closeChat()} />
        <div className="flex min-w-0 flex-1 justify-center">
          <NamePill {...name} phone />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isBot && <ScreenButtons gateway={gateway} contact={contact} size={44} />}
          <PhoneMore gateway={gateway} contact={contact} canCall={isBot && thread?.phase === 'ready' && shell.calling === null} />
        </div>
      </header>
    )
  }

  // A chat's own window has no profile beside it: a click on the name is its menu.
  if (isOwnWindow()) return <OwnWindowHeader gateway={gateway} contact={contact} members={members} line={line} />

  const detailsLabel = isBot ? (panelShown ? 'Hide Profile' : 'Show Profile') : panelShown ? 'Hide Room Details' : 'Show Room Details'
  return (
    <header className="desktop-drag flex h-[60px] shrink-0 items-center bg-pane px-4">
      <ContextMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <ContextMenuTrigger asChild>
              <NamePill {...name} pressed={panelShown} />
            </ContextMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">{withShortcut(detailsLabel, 'details')}</TooltipContent>
        </Tooltip>
        <ContextMenuContent className="min-w-52 bg-floating shadow-float">
          <NameMenu gateway={gateway} contact={contact} />
        </ContextMenuContent>
      </ContextMenu>
    </header>
  )
}

function OwnWindowHeader({ gateway, contact, members, line }: { gateway: GatewayModel; contact: Contact; members: Contact[]; line: NameLine | null }) {
  const [open, setOpen] = useState(false)
  return (
    <header className="desktop-drag desktop-lights-row flex h-[60px] shrink-0 items-center bg-pane px-4">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <NamePill
            contact={contact}
            members={members}
            line={line}
            onContextMenu={(event) => {
              event.preventDefault()
              setOpen(true)
            }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-52 bg-floating shadow-float">
          <OwnWindowMenu gateway={gateway} contact={contact} />
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}

/** The name's menu: what you can do with the Bot, then the chat's notifications, rules, link and export. Built only while it's open. */
function useNameMenu(gateway: GatewayModel, contact: Contact): MenuEntry[] {
  const shell = useShell()
  const navigation = useShellNavigation()
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  const actions = useBotActions(gateway, contact)
  const allowed: MenuEntry[] = thread ? [{ kind: 'item', label: allowedTitle, icon: ShieldCheck, onSelect: () => navigation.openProfile('allowed') }] : []
  return [...botActionEntries(actions), separator, ...alertMenuEntries(gateway, contact), ...allowed, separator, ...chatCopyEntries(shell, gateway, contact, thread)]
}

function NameMenu({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  return <ContextMenuEntries entries={useNameMenu(gateway, contact)} />
}

function OwnWindowMenu({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  return <DropdownMenuEntries entries={useNameMenu(gateway, contact)} />
}

/** The picture, the name and its line; a button that opens the profile or the room's details. A capsule on a phone. */
export function NamePill({
  contact,
  members,
  line,
  phone = false,
  pressed,
  hint,
  onClick,
  ...rest
}: {
  contact: Contact
  members: Contact[]
  line: NameLine | null
  phone?: boolean
  pressed?: boolean
  hint?: string
  onClick?: () => void
} & React.ComponentProps<'button'>) {
  // The picture's badge, unless it only repeats the line beside it. A room's line never says a Bot
  // is replying, so on a wide page its picture keeps every mark.
  const quiet = contact.activity === 'working' && (contact.kind === 'agent' || phone)
  return (
    <button
      type="button"
      {...rest}
      data-slot="chat-name"
      onClick={onClick}
      aria-expanded={pressed}
      aria-description={hint}
      className={cn(
        'flex min-w-0 cursor-pointer items-center gap-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        phone ? 'h-11 max-w-full rounded-full bg-floating pr-[18px] pl-1.5 shadow-float hover:bg-selection' : 'h-11 rounded-lg'
      )}
    >
      <ContactAvatar contact={quiet ? { ...contact, activity: 'idle' } : contact} members={members} size={32} />
      <span className="flex min-w-0 flex-col items-stretch">
        <span role="heading" aria-level={1} className={cn('truncate leading-5 font-semibold text-ink', phone ? 'text-[17px]' : 'text-[16px]')}>
          {contact.name}
        </span>
        {line && <NameLineView line={line} kind={contact.kind} phone={phone} />}
      </span>
    </button>
  )
}

/** A round button for something the Bot has, with the online dot while the Bot is using it. */
function LiveButton({ label, tip, icon, working, size, onClick }: { label: string; tip: string; icon: LucideIcon; working: boolean; size: number; onClick: () => void }) {
  return (
    <IconButton
      label={label}
      tip={tip}
      icon={icon}
      size={size}
      onClick={onClick}
      badge={working ? <span aria-hidden="true" className="absolute right-0.5 bottom-0.5 size-[9px] rounded-full bg-online" /> : undefined}
      aria-description={working ? 'In use' : undefined}
    />
  )
}

function ScreenButtons({ gateway, contact, size }: { gateway: GatewayModel; contact: Contact; size: number }) {
  const navigation = useShellNavigation()
  const { computer, browser } = useScreenButtons(gateway.id, contact.id)
  return (
    <>
      {browser && (
        <LiveButton
          label={`${contact.name}’s Browser`}
          tip={browser.working ? `${contact.name} is browsing` : `${contact.name}’s browser`}
          icon={Globe}
          working={browser.working}
          size={size}
          onClick={() => navigation.openScreen('browser')}
        />
      )}
      {computer && (
        <LiveButton
          label={`${contact.name}’s Computer`}
          tip={computer.working ? `${contact.name} is using its computer` : `${contact.name}’s computer`}
          icon={Monitor}
          working={computer.working}
          size={size}
          onClick={() => navigation.openScreen('computer')}
        />
      )}
    </>
  )
}

/** The phone's ⋯: the chat's other ways in. The message box has the call too. */
function PhoneMore({ gateway, contact, canCall }: { gateway: GatewayModel; contact: Contact; canCall: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const isBot = contact.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const more = useChatMoreEntries(shell, gateway, contact, thread, () => navigation.openProfile('allowed'))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More"
          className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-floating text-ink shadow-float outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Ellipsis className="size-5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48 bg-floating shadow-float">
        <DropdownMenuItem onSelect={() => navigation.toggleDetails()}>
          <UserRound aria-hidden="true" />
          {isBot ? 'View Profile' : 'Room Details'}
        </DropdownMenuItem>
        {canCall && (
          <DropdownMenuItem onSelect={() => shell.startCall(contact.id)}>
            <AudioLines aria-hidden="true" />
            Voice Call
          </DropdownMenuItem>
        )}
        <DropdownMenuEntries entries={more()} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
