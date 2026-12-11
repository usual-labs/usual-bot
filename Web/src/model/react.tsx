/**
 * How views reach the model: `AppProvider` at the top (App.tsx), and hooks that re-render when the
 * part they read changes (`useModel` on each `Observable`). Views read the model and call its
 * methods; they don't keep copies of its state.
 */
import { createContext, useContext } from 'react'
import type { AppModel } from '@/model/AppModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { DraftEntry } from '@/model/drafts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import type { RoomThread } from '@/model/rooms/RoomThread'
import type { SidebarSections } from '@/model/sidebar/SidebarSections'

const AppContext = createContext<AppModel | null>(null)

export function AppProvider({ app, children }: { app: AppModel; children: React.ReactNode }) {
  return <AppContext.Provider value={app}>{children}</AppContext.Provider>
}

/** The app model; re-renders when gateways, the one in use or the connect screen change. */
export function useApp(): AppModel {
  const app = useContext(AppContext)
  if (!app) throw new Error('useApp needs an AppProvider above it.')
  return useModel(app)
}

/** The gateway in use; re-renders when anything the sidebar shows changes. `null` while none is. */
export function useActiveGateway(): GatewayModel | null {
  return useModel(useApp().active)
}

/** A gateway's model while it's the one in use, else `null` (only the gateway in use has one). */
export function useGateway(id: string | null | undefined): GatewayModel | null {
  const active = useActiveGateway()
  return id && active?.id === id ? active : null
}

/**
 * A Bot's chat on the gateway in use, once it has one; re-renders as it changes. A chat is made when
 * it comes on screen (`GatewayModel.setVisibleContact`) or has a Bot Chat, never by rendering.
 */
export function useThread(contactId: string | null | undefined): ChatThread | null {
  const gateway = useActiveGateway()
  return useModel(contactId ? (gateway?.existingThread(contactId) ?? null) : null)
}

/** A room on the gateway in use; re-renders as it changes. */
export function useRoom(contactId: string | null | undefined): RoomThread | null {
  const gateway = useActiveGateway()
  return useModel(contactId ? (gateway?.room(contactId) ?? null) : null)
}

/** The draft of a chat or room on the gateway in use; re-renders only as it changes. */
export function useDraft(contactId: string | null | undefined): DraftEntry | null {
  const gateway = useActiveGateway()
  return useModel(contactId && gateway ? gateway.drafts.entry(contactId) : null)
}

/** The sidebar's sections, pins and folding on the gateway in use. */
export function useSections(): SidebarSections | null {
  const gateway = useActiveGateway()
  return useModel(gateway?.sections ?? null)
}
