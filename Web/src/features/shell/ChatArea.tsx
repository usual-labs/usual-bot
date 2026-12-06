/**
 * Port of the chat side of UsualUI/RootView.swift (`detailPane`, the profile's `sidePanel`) and the
 * room's in UsualUI/Room/RoomPane.swift (its details panel).
 *
 * The open chat or room: the shell's bar on top, the call under it, the conversation (ThreadPane or
 * RoomPane, one per chat), the terminal drawer under a Bot's chat, and the profile or the room's
 * details beside it on a wide page, over it on a phone.
 */
import { MessageCircle } from 'lucide-react'
import { ComingSoon } from '@/components/ComingSoon'
import { Button } from '@/components/ui/button'
import { ChatHeader } from '@/features/shell/ChatHeader'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { routeHasPanel } from '@/features/shell/routes'
import { useShell } from '@/features/shell/ShellContext'
import { type PanelSpec, PhonePage, profilePanel, roomPanel, SidePanel } from '@/features/shell/SidePanel'
import { ProfilePanel } from '@/features/profile/ProfilePanel'
import { RoomInfoPanel } from '@/features/rooms/RoomInfoPanel'
import { RoomPane } from '@/features/rooms/RoomPane'
import { FindingNotice } from '@/features/search/FindingNotice'
import { TerminalDrawer, useTerminalButton } from '@/features/terminal/TerminalDrawer'
import { ThreadPane } from '@/features/thread/ThreadPane'
import { CallView } from '@/features/voice/CallView'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { roomIdOf } from '@/model/rooms/room'

/** The side panel the open chat shows, if any: its spec, for the sidebar to leave room for it. */
export function panelSpecOf(contactId: string | null): PanelSpec | null {
  if (contactId === null) return null
  return roomIdOf(contactId) ? roomPanel : profilePanel
}

export function ChatArea({ gateway, contactId, panelWidth, setPanelWidth }: { gateway: GatewayModel; contactId: string; panelWidth: number; setPanelWidth: (width: number) => void }) {
  const shell = useShell()
  const route = useShellRoute()
  const navigation = useShellNavigation()
  const contact = gateway.contact(contactId)
  const panelShown = routeHasPanel(route)

  if (!contact) return <MissingChat gateway={gateway} contactId={contactId} />

  const members = contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const roomId = roomIdOf(contact.id)
  const spec = roomId ? roomPanel : profilePanel
  const panel = roomId ? <RoomInfoPanel gatewayId={gateway.id} roomId={roomId} /> : <ProfilePanel gatewayId={gateway.id} contactId={contact.id} />

  return (
    <div className="relative flex h-full min-w-0 flex-1 bg-pane">
      <main aria-label={contact.name} className="flex h-full min-w-0 flex-1 flex-col">
        <ChatHeader gateway={gateway} contact={contact} members={members} panelShown={panelShown} />
        {shell.calling === contact.id && (
          <div className="shrink-0 px-4 pt-1 pb-2">
            <CallView gatewayId={gateway.id} contactId={contact.id} onEnd={shell.endCall} />
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          {roomId ? <RoomPane key={contact.id} gatewayId={gateway.id} roomId={roomId} /> : <ThreadPane key={contact.id} gatewayId={gateway.id} contactId={contact.id} />}
          {/* While search loads this chat to find a message the gateway found. */}
          <FindingNotice gatewayId={gateway.id} contactId={contact.id} />
        </div>
        {!roomId && !shell.isPhone && <Terminal gateway={gateway} contact={contact} />}
      </main>
      {panelShown &&
        (shell.isPhone ? (
          <PhonePage label={roomId ? 'Room Details' : `${contact.name}’s Profile`} backLabel={`Back to ${contact.name}`} onBack={() => navigation.closeDetails()} bare={!roomId}>
            {panel}
          </PhonePage>
        ) : (
          <SidePanel spec={spec} width={panelWidth} setWidth={setPanelWidth} label={roomId ? 'Room Details' : `${contact.name}’s Profile`} onClose={() => navigation.closeDetails()}>
            {panel}
          </SidePanel>
        ))}
    </div>
  )
}

/** The terminal drawer under a Bot's chat while it's shown and the Bot has one. */
function Terminal({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const shell = useShell()
  const terminal = useTerminalButton(gateway.id, contact.id)
  if (!terminal || !shell.terminalShown) return null
  return <TerminalDrawer gatewayId={gateway.id} contactId={contact.id} onClose={() => shell.setTerminalShown(false)} />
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
      <p className="text-[13px]">{empty ? 'Your Bots show in the list once the gateway lists them.' : 'Pick a Bot or a room from the list.'}</p>
    </main>
  )
}
