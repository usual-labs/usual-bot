/**
 * Port of the chat's bar in UsualUI/Thread/ThreadPane.swift (`NamePill`, `namePill`, `moreMenu`,
 * the computer, browser and terminal buttons) and UsualUI/Thread/LiveButton.swift, for Bots and
 * rooms alike (RoomPane.swift uses the same bar).
 *
 * The name in the middle opens the profile or the room's details (⌃⌘I); under it, the link's state
 * once it has held a moment. On the right a Bot's browser, computer and terminal, each with a dot
 * while the Bot uses it. On a phone, Back to the list on the left and ⋯ on the right.
 */
import { ChevronLeft, Ellipsis, Globe, Monitor, SquareTerminal, UserRound, AudioLines } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { type LinkNote, linkNote } from '@/gateway/linkStatus'
import { chatLinkEntries } from '@/features/shell/chatLinks'
import { withShortcut } from '@/features/shell/keyboard'
import { LinkNoteLine, useDelayedNote } from '@/features/shell/LinkNotes'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { useScreenButtons } from '@/features/screen/ScreenView'
import { useTerminalButton } from '@/features/terminal/TerminalDrawer'
import { useChatMoreEntries } from '@/features/thread/chatMore'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useThread } from '@/model/react'
import { cn } from '@/lib/utils'

/** The bar's buttons and the name are this tall on a wide page, level with the sidebar's. */
export const barItemHeight = 36

export function ChatHeader({ gateway, contact, members, panelShown }: { gateway: GatewayModel; contact: Contact; members: Contact[]; panelShown: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  const note = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  const isBot = contact.kind === 'agent'
  const detailsLabel = isBot ? (panelShown ? 'Hide Profile' : 'Show Profile') : panelShown ? 'Hide Room Details' : 'Show Room Details'

  if (shell.isPhone) {
    return (
      // The name between Back and the buttons, centred in the room they leave.
      <header className="desktop-drag flex h-[60px] shrink-0 items-center gap-2 bg-pane px-3">
        <IconButton label="Chats" tip="Back to Chats" icon={ChevronLeft} size={44} onClick={() => navigation.closeChat()} />
        <div className="flex min-w-0 flex-1 justify-center">
          <NamePill contact={contact} members={members} note={note} phone onClick={() => navigation.toggleDetails()} hint={isBot ? 'Shows routines and details' : 'Shows who’s in the room'} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isBot && <ScreenButtons gateway={gateway} contact={contact} size={44} />}
          <PhoneMore gateway={gateway} contact={contact} canCall={isBot && thread?.phase === 'ready' && shell.calling !== contact.id} />
        </div>
      </header>
    )
  }

  return (
    <header className="desktop-drag relative flex h-[54px] shrink-0 items-center justify-center bg-pane px-[9px]">
      {/* Right-click the name: Open in New Window and Copy Link, as on its sidebar row. */}
      <ContextMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <ContextMenuTrigger asChild>
              <NamePill contact={contact} members={members} note={note} onClick={() => navigation.toggleDetails()} pressed={panelShown} hint={isBot ? 'Shows routines and details' : 'Shows who’s in the room'} />
            </ContextMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">{withShortcut(detailsLabel, 'details')}</TooltipContent>
        </Tooltip>
        <ContextMenuContent className="min-w-52 bg-floating shadow-float">
          <ContextMenuEntries entries={chatLinkEntries(gateway.id, contact.id)} />
        </ContextMenuContent>
      </ContextMenu>
      {isBot && (
        <div className="absolute top-0 right-[9px] flex h-full items-center gap-2">
          <ScreenButtons gateway={gateway} contact={contact} size={barItemHeight} />
          <TerminalButton gateway={gateway} contact={contact} />
        </div>
      )}
    </header>
  )
}

/** Avatar and name in a capsule; a button that opens the profile or the room's details. */
export function NamePill({
  contact,
  members,
  note,
  phone = false,
  pressed,
  hint,
  onClick,
  ...rest
}: {
  contact: Contact
  members: Contact[]
  note: LinkNote | null
  phone?: boolean
  pressed?: boolean
  hint?: string
  onClick: () => void
} & React.ComponentProps<'button'>) {
  const avatar = phone ? 32 : 26
  return (
    <button
      type="button"
      {...rest}
      onClick={onClick}
      aria-expanded={pressed}
      aria-description={hint}
      className={cn(
        'flex min-w-0 cursor-pointer items-center gap-2 rounded-full bg-floating text-left shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50',
        phone ? 'h-11 max-w-full pr-[18px] pl-1.5' : 'h-9 max-w-[min(420px,60%)] pr-4 pl-[5px]'
      )}
    >
      <ContactAvatar contact={contact} members={members} size={avatar} />
      <span className="flex min-w-0 flex-col">
        <span role="heading" aria-level={1} className={cn('truncate text-ink', phone ? 'text-[17px] font-semibold' : 'text-[14px] font-medium')}>
          {contact.name}
        </span>
        {note && <LinkNoteLine note={note} className={phone ? 'text-[12px]' : undefined} />}
      </span>
    </button>
  )
}

/** A round button for something the Bot has, with the online dot while the Bot is using it. */
function LiveButton({ label, tip, icon, working, isOn, size, onClick }: { label: string; tip: string; icon: LucideIcon; working: boolean; isOn?: boolean; size: number; onClick: () => void }) {
  return (
    <IconButton
      label={label}
      tip={tip}
      icon={icon}
      size={size}
      pressed={isOn}
      onClick={onClick}
      className={cn(isOn && 'ring-[1.5px] ring-ink/35 ring-inset')}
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

/** The terminal drawer's button (⌃`): open for every Bot's chat until you hide it. Not on a phone, as on iPhone. */
function TerminalButton({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const shell = useShell()
  const terminal = useTerminalButton(gateway.id, contact.id)
  if (!terminal) return null
  const shown = shell.terminalShown
  return (
    <LiveButton
      label={`${contact.name}’s Terminal`}
      tip={withShortcut(terminal.working ? `${contact.name} is running a command` : shown ? 'Hide Terminal' : 'Show Terminal', 'terminal')}
      icon={SquareTerminal}
      working={terminal.working}
      isOn={shown}
      size={barItemHeight}
      onClick={() => shell.setTerminalShown(!shown)}
    />
  )
}

/** The phone's ⋯: the chat's other ways in. The message box has the call too. */
function PhoneMore({ gateway, contact, canCall }: { gateway: GatewayModel; contact: Contact; canCall: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const isBot = contact.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const more = useChatMoreEntries(shell, gateway, contact, thread)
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
