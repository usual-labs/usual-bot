/**
 * The open chat or room: its header (over the conversation on a wide page), the conversation (ThreadPane or
 * RoomPane, one per chat), and the chat's side pane beside it. On the phone's layout the profile or the
 * room's details cover it instead.
 */
import { MessageCircle } from 'lucide-react'
import { ComingSoon } from '@/components/ComingSoon'
import { Button } from '@/components/ui/button'
import { ChatHeader } from '@/features/shell/ChatHeader'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { routeHasPanel } from '@/features/shell/routes'
import { useShell } from '@/features/shell/ShellContext'
import { PhonePage } from '@/features/shell/PhonePage'
import { SidePane } from '@/features/pane/SidePane'
import { ProfilePanel } from '@/features/profile/ProfilePanel'
import { RoomInfoPanel } from '@/features/rooms/RoomInfoPanel'
import { RoomPane } from '@/features/rooms/RoomPane'
import { FindingNotice } from '@/features/search/FindingNotice'
import { ThreadPane } from '@/features/thread/ThreadPane'
import { isOwnWindow } from '@/lib/ownWindow'
import { cn } from '@/lib/utils'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { roomIdOf } from '@/model/rooms/room'
import { useLabs } from '@/model/settings/labs'

/** `paneWidth`: the side pane's, or `null` when it covers the chat. */
export function ChatArea({ gateway, contactId, paneWidth = null }: { gateway: GatewayModel; contactId: string; paneWidth?: number | null }) {
  const shell = useShell()
  const route = useShellRoute()
  const navigation = useShellNavigation()
  const { hasNameLine } = useLabs()
  const contact = gateway.contact(contactId)
  const panes = useModel(panesOf(gateway))
  /** Beside the chat, or over it. A phone's page and a chat's own window have no side pane. */
  const hasPane = !shell.isPhone && !isOwnWindow()
  const isCovered = hasPane && paneWidth === null && panes.of(contactId).isOpen

  if (!contact) return <MissingChat gateway={gateway} contactId={contactId} />

  const members = contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const roomId = roomIdOf(contact.id)
  const header = <ChatHeader gateway={gateway} contact={contact} members={members} profileShown={shell.isPhone ? routeHasPanel(route) : panes.shows(contact.id, 'profile')} />
  // Wide, it floats over the conversation, which scrolls under it.
  const over = shell.isPhone ? null : header

  return (
    <div className="relative flex h-full min-w-0 flex-1 bg-pane">
      <main aria-label={contact.name} inert={isCovered} className={cn('flex h-full min-w-0 flex-1 flex-col', !shell.isPhone && 'chat-under-header', !shell.isPhone && !hasNameLine && 'chat-under-one-line')}>
        {shell.isPhone && header}
        <div className="relative min-h-0 flex-1">
          {roomId ? <RoomPane key={contact.id} gatewayId={gateway.id} roomId={roomId} header={over} /> : <ThreadPane key={contact.id} gatewayId={gateway.id} contactId={contact.id} header={over} />}
          {/* While search loads this chat to find a message the gateway found. */}
          <FindingNotice gatewayId={gateway.id} contactId={contact.id} />
        </div>
      </main>
      {hasPane && <SidePane gateway={gateway} contact={contact} width={paneWidth} />}
      {shell.isPhone && routeHasPanel(route) && (
        <PhonePage label={roomId ? 'Room Details' : `${contact.name}’s Profile`} backLabel={`Back to ${contact.name}`} onBack={() => navigation.closeDetails()} bare={!roomId}>
          {roomId ? <RoomInfoPanel gatewayId={gateway.id} roomId={roomId} /> : <ProfilePanel gatewayId={gateway.id} contactId={contact.id} />}
        </PhonePage>
      )}
    </div>
  )
}

/**
 * The address names a chat the gateway doesn't list: before its Bots are read, while they load; after,
 * a Bot deleted or renamed elsewhere, or a link from another gateway.
 */
function MissingChat({ gateway, contactId }: { gateway: GatewayModel; contactId: string }) {
  const navigation = useShellNavigation()
  const isRoom = roomIdOf(contactId) !== null
  const known = gateway.rosterReads > 0 || gateway.isDemo
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-pane">
      <div className="flex h-[54px] shrink-0 items-center px-3">{/* Room for the phone's Back, level with a chat's. */}</div>
      {known ? (
        <ComingSoon title={isRoom ? 'This room isn’t on this gateway anymore.' : 'This Bot isn’t on this gateway anymore.'}>
          <span className="flex flex-col items-center gap-3">
            <span>It may have been deleted or renamed. Pick a chat from the list.</span>
            <Button size="sm" variant="secondary" onClick={() => navigation.closeChat()}>
              Show Chats
            </Button>
          </span>
        </ComingSoon>
      ) : (
        <p role="status" className="m-auto text-[13px] text-secondary-ink">
          Opening this chat…
        </p>
      )}
    </main>
  )
}

/** A wide page with no chat open. */
export function NoChat({ gateway }: { gateway: GatewayModel }) {
  const empty = gateway.sidebarContacts.length === 0
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-2 bg-pane text-center text-secondary-ink">
      <MessageCircle className="size-8 opacity-50" strokeWidth={1.5} aria-hidden="true" />
      <p className="text-[15px] font-medium text-ink">No chat selected</p>
      <p className="text-[13px]">{empty ? 'Your Bots show in the list once the gateway lists them.' : 'Pick one from the list.'}</p>
    </main>
  )
}
