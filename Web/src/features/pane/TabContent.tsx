/** What a tab shows, in the side pane or in a window of its own. */
import { ArtifactTab } from '@/features/artifacts/ArtifactTab'
import { FileViewer } from '@/features/files/FileViewer'
import { SpaceView } from '@/features/pane/SpaceView'
import { BotProfile } from '@/features/profile/BotProfile'
import { RoomInfoPanel } from '@/features/rooms/RoomInfoPanel'
import { BotScreen } from '@/features/screen/BotScreen'
import { useShellNavigation } from '@/features/shell/navigation'
import { CommandsTab, ShellTab } from '@/features/terminal/TerminalTabs'
import { SideChatTab } from '@/features/sideChats/SideChatTab'
import { WidgetTab } from '@/features/thread/WidgetTab'
import { isOwnWindow } from '@/lib/ownWindow'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { PaneTab } from '@/model/pane/tabs'
import { roomIdOf } from '@/model/rooms/room'

export function TabContent({ gateway, contact, tab }: { gateway: GatewayModel; contact: Contact; tab: PaneTab }) {
  const navigation = useShellNavigation()
  switch (tab.kind) {
    case 'space':
      return <SpaceView gateway={gateway} contact={contact} />
    case 'profile': {
      const roomId = roomIdOf(contact.id)
      if (roomId) {
        return (
          <div className="thin-scroll h-full overflow-x-hidden overflow-y-auto bg-pane [--avatar-edge:var(--pane)]">
            <RoomInfoPanel gatewayId={gateway.id} roomId={roomId} />
          </div>
        )
      }
      // In a window of its own it keeps its page itself.
      const paged = isOwnWindow() ? {} : { page: tab.page, onPageChange: navigation.openProfile }
      return <BotProfile gatewayId={gateway.id} contactId={contact.id} layout="panel" {...paged} onRemoved={() => navigation.closeChat()} />
    }
    case 'browser':
    case 'computer':
      return <BotScreen gatewayId={gateway.id} contactId={contact.id} kind={tab.kind} />
    case 'commands':
      return <CommandsTab contact={contact} />
    case 'terminal':
      return <ShellTab gateway={gateway} contact={contact} id={tab.id} />
    case 'sideChat':
      return <SideChatTab gateway={gateway} contact={contact} id={tab.id} />
    case 'artifact':
      return <ArtifactTab key={`${tab.profile ?? ''}:${tab.id}`} gateway={gateway} contact={contact} tab={tab} />
    case 'widget':
      return <WidgetTab key={`${tab.profile ?? ''}:${tab.path}`} gateway={gateway} contact={contact} tab={tab} />
    case 'file':
    case 'roomFile':
      return <FileViewer gatewayId={gateway.id} contactId={contact.id} file={tab} />
  }
}
