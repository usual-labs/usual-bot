/**
 * A chat's header. On a wide page it floats over the conversation, as wide as the message box: who the chat is
 * with (the picture and the name, and what's going on if Settings › Labs has it there, `NameLine`), which opens the profile or the room's details
 * (⌘I) and held down opens Find, for a Bot a call, and the side pane. The name's menu has that,
 * Find, its computer, browser and terminal (`botActions`), as its profile does. On a phone the name is a pill between Back and the Bot's screens and ⋯.
 */
import { AudioLines, ChevronLeft, Ellipsis, PanelRight, ShieldCheck, UserRound } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { linkNote } from '@/gateway/linkStatus'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { type BotAction, botActionEntries, useBotActions } from '@/features/shell/botActions'
import { withShortcut } from '@/features/shell/keyboard'
import { useDelayedNote } from '@/features/shell/LinkNotes'
import { useWorkingTabs } from '@/features/pane/useWorkingTabs'
import { nameLineFor, NameLineView } from '@/features/shell/NameLine'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { ConnectionMark } from '@/features/sidebar/GatewayCards'
import { RunningButton } from '@/features/status/RunningButton'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { allowedTitle, chatCopyEntries, useChatMoreEntries } from '@/features/thread/chatMore'
import type { NameLine } from '@/model/chat/nameLine'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { useThread } from '@/model/react'
import { useLabs } from '@/model/settings/labs'
import { isOwnWindow } from '@/lib/ownWindow'
import { useHold } from '@/lib/useHold'
import { cn } from '@/lib/utils'

export function ChatHeader({ gateway, contact, members, profileShown }: { gateway: GatewayModel; contact: Contact; members: Contact[]; profileShown: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const isBot = contact.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const finder = useLoadedFinder(contact.id)
  const hold = useHold(finder && (() => finder.open()))
  const note = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  const { hasNameLine } = useLabs()
  // The chat or the capsule says it instead. A phone's header is as tall without it, so a room keeps its own there.
  const line = !hasNameLine && (isBot || !shell.isPhone) ? null : nameLineFor({ contact, members: members.length, thread, note, phone: shell.isPhone })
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
          <ConnectionMark gateway={gateway} size={44} />
          {isBot && <RunningButton contact={contact} size={44} isNarrow />}
          {isBot && <ScreenButtons gateway={gateway} contact={contact} size={44} />}
          <PhoneMore gateway={gateway} contact={contact} canCall={isBot && thread?.phase === 'ready' && shell.calling === null} />
        </div>
      </header>
    )
  }

  // A chat's own window has no profile beside it: a click on the name is its menu.
  if (isOwnWindow()) return <OwnWindowHeader gateway={gateway} contact={contact} members={members} line={line} hold={hold} />

  const detailsLabel = isBot ? (profileShown ? 'Hide Profile' : 'Show Profile') : profileShown ? 'Hide Room Details' : 'Show Room Details'
  return (
    <FloatingHeader gateway={gateway} contact={contact}>
      <ContextMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <ContextMenuTrigger asChild>
              <NamePill {...name} {...hold} pressed={profileShown} />
            </ContextMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">{withShortcut(detailsLabel, 'details')}</TooltipContent>
        </Tooltip>
        <ContextMenuContent className="min-w-52 bg-floating shadow-float">
          <NameMenu gateway={gateway} contact={contact} />
        </ContextMenuContent>
      </ContextMenu>
    </FloatingHeader>
  )
}

const floatingButton = 'border border-border'

/** The name (`children`), and at the other end a Bot's call and the side pane, each a round button. The words under it fade away behind the name (`--chat-fade`). */
function FloatingHeader({ gateway, contact, own = false, children }: { gateway: GatewayModel; contact: Contact; own?: boolean; children: ReactNode }) {
  const { hasNameLine } = useLabs()
  return (
    // The strip moves the window, so what shows beside them can't be clicked.
    <header className={cn('desktop-drag absolute inset-x-0 top-0 z-20 h-(--chat-top) px-5 pt-(--chat-header-gap)', own && 'own-window-header')}>
      <div className="chat-header-column flex h-(--chat-header-height) items-center justify-between gap-2">
        {/* With a line, as wide as the longest usual one, so it keeps its size as the line under the name changes. The name fills it, so all of it can be pressed. */}
        <div className={cn('flex h-full w-fit rounded-full *:w-full', contact.kind !== 'agent' || !hasNameLine ? 'min-w-0' : own ? 'min-w-[min(256px,100%-52px)]' : 'min-w-[min(256px,100%-104px)]')}>{children}</div>
        <div className="flex shrink-0 items-center gap-2">
          {own && <ConnectionMark gateway={gateway} size={hasNameLine ? 44 : 36} className={floatingButton} />}
          {contact.kind === 'agent' && <RunningButton contact={contact} size={hasNameLine ? 44 : 36} className={floatingButton} />}
          {contact.kind === 'agent' && <CallButton gateway={gateway} contact={contact} />}
          {!own && <PaneButton gateway={gateway} contact={contact} />}
        </div>
      </div>
    </header>
  )
}

function CallButton({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const actions = useBotActions(gateway, contact)
  const { hasNameLine } = useLabs()
  return actions.filter(({ id }) => id === 'call').map((action) => <LiveButton key={action.id} action={action} size={hasNameLine ? 44 : 36} look="round" className={floatingButton} />)
}

/** Shows or hides the side pane. While it's hidden, a green dot says the Bot is using its browser or computer, and a blue one that it opened a tab there. */
function PaneButton({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const panes = useModel(panesOf(gateway))
  const working = useWorkingTabs(contact)
  const { hasNameLine } = useLabs()
  const { isOpen, unseen } = panes.of(contact.id)
  const inUse = !isOpen && (working.browser || working.computer)
  const hasNew = !isOpen && unseen !== undefined
  const label = isOpen ? 'Hide Side Pane' : 'Show Side Pane'
  return (
    <IconButton
      label={label}
      tip={withShortcut(label, 'togglePane')}
      icon={PanelRight}
      size={hasNameLine ? 44 : 36}
      className={cn(floatingButton, isOpen && 'bg-[color-mix(in_srgb,var(--ink)_9%,var(--floating))]')}
      aria-expanded={isOpen}
      aria-description={[inUse && `${contact.name} is using its ${working.browser ? 'browser' : 'computer'}`, hasNew && `${contact.name} opened something in it`].filter(Boolean).join('. ') || undefined}
      badge={
        <>
          {inUse && <span aria-hidden="true" className="absolute right-0.5 bottom-0.5 size-[9px] rounded-full bg-online" />}
          {hasNew && <span aria-hidden="true" className="absolute top-0.5 right-0.5 size-[9px] rounded-full bg-new-line" />}
        </>
      }
      onClick={() => panes.setOpen(contact.id, !isOpen)}
    />
  )
}

function OwnWindowHeader({ gateway, contact, members, line, hold }: { gateway: GatewayModel; contact: Contact; members: Contact[]; line: NameLine | null; hold: ReturnType<typeof useHold> }) {
  const [open, setOpen] = useState(false)
  return (
    <FloatingHeader gateway={gateway} contact={contact} own>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <NamePill
            contact={contact}
            members={members}
            line={line}
            {...hold}
            // The menu waits for the click, as a press held down is Find.
            onPointerDown={(event) => {
              hold.onPointerDown(event)
              event.preventDefault()
            }}
            onClick={() => setOpen(true)}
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
    </FloatingHeader>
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

/** The picture, the name and its line; a button that opens the profile or the room's details. A capsule on a phone only. */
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
  const { hasNameLine } = useLabs()
  const isOneLine = !phone && !hasNameLine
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
        'flex min-w-0 items-center text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        phone ? 'h-11 max-w-full gap-2 rounded-full bg-floating pr-[18px] pl-1.5 shadow-float hover-fill' : 'h-full gap-2.5 rounded-full pr-2'
      )}
    >
      <ContactAvatar contact={quiet ? { ...contact, activity: 'idle' } : contact} members={members} size={phone ? 32 : isOneLine ? 30 : 34} />
      <span className="flex min-w-0 flex-col items-stretch">
        <span role="heading" aria-level={1} className={cn('truncate font-semibold text-ink', phone ? 'text-[17px] leading-5' : 'text-[18px] leading-6')}>
          {contact.name}
        </span>
        {line && <NameLineView line={line} kind={contact.kind} phone={phone} />}
      </span>
    </button>
  )
}

/** A button for something the Bot has, with the online dot while the Bot is using it. */
function LiveButton({ action, size, look, className }: { action: BotAction; size: number; look?: 'round' | 'plain'; className?: string }) {
  return (
    <IconButton
      label={action.name}
      tip={action.working ?? action.tip}
      icon={action.icon}
      size={size}
      look={look}
      className={className}
      disabled={!action.isEnabled}
      onClick={action.run}
      badge={action.working ? <span aria-hidden="true" className="absolute right-0.5 bottom-0.5 size-[9px] rounded-full bg-online" /> : undefined}
      aria-description={action.working ? 'In use' : undefined}
    />
  )
}

/** The phone has the call in ⋯ and in the message box. */
function ScreenButtons({ gateway, contact, size }: { gateway: GatewayModel; contact: Contact; size: number }) {
  const actions = useBotActions(gateway, contact)
  return actions.filter(({ id }) => id === 'computer' || id === 'browser').map((action) => <LiveButton key={action.id} action={action} size={size} />)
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
          className="inline-flex size-11 items-center justify-center rounded-full bg-floating hover-fill text-ink shadow-float outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
