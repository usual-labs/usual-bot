/** One tab of a chat's side pane in a window of its own: its name, the way back to the pane, and what it shows. */
import { PanelRight } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { TabContent } from '@/features/pane/TabContent'
import { tabWindowTitle } from '@/features/pane/tabWords'
import { useTabNames } from '@/features/pane/useTabNames'
import { BotEditorHost } from '@/features/profile/BotEditing'
import { RoomEditorHost } from '@/features/rooms/RoomEditing'
import { tabPath } from '@/features/shell/navigation'
import { moveBackToPane } from '@/features/shell/ownWindows'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { setPageTitle } from '@/model/notifications/pageTitle'
import type { PaneTab } from '@/model/pane/tabs'
import { useRoom } from '@/model/react'

export function TabWindow({ gateway, contact, tab }: { gateway: GatewayModel; contact: Contact; tab: PaneTab }) {
  const title = tabWindowTitle(tab, contact, useTabNames(gateway, contact, [tab]))
  useEffect(() => setPageTitle(title), [title])
  // In the main window the conversation beside it reads the room.
  const room = useRoom(contact.id)
  useEffect(() => room?.watch(), [room])
  return (
    <main className="flex h-full w-full flex-col bg-window">
      <header className="desktop-lights-row desktop-drag flex h-[44px] shrink-0 items-center gap-2 border-b border-border px-3.5">
        <h1 className="m-0 min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{title}</h1>
        <Button type="button" variant="ghost" size="sm" onClick={() => moveBackToPane(tabPath(gateway.id, contact.id, tab))}>
          <PanelRight aria-hidden="true" />
          Move Back to Pane
        </Button>
      </header>
      <div className="min-h-0 flex-1">
        <TabContent gateway={gateway} contact={contact} tab={tab} />
      </div>
      {/* The sheets a profile's and a room's details open. */}
      {tab.kind === 'profile' && (
        <>
          <BotEditorHost />
          <RoomEditorHost />
        </>
      )}
    </main>
  )
}
