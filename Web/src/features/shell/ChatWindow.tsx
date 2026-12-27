/**
 * Port of UsualUI/ChatWindow.swift: one chat or room in a window of its own, just the conversation
 * and the message box. It's the same chat as in the main window, so the draft is one
 * (`Drafts.follow`), and each window keeps its own place in the conversation. Everything else opens
 * in the main window (`openInMain`).
 *
 * The Mac's windows share one gateway in use. This page has its own connection, so a chat on the
 * other gateway just shows.
 */
import { LoaderCircle, type LucideIcon, MessagesSquare, XCircle } from 'lucide-react'
import { Fragment, type ReactNode, useEffect } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { AskHermesHost } from '@/features/askHermes/AskHermesSheet'
import { NotificationHost } from '@/features/notifications/NotificationHost'
import { AppLinksHost } from '@/features/shell/appLinks'
import { ChatArea } from '@/features/shell/ChatArea'
import { openInMain } from '@/features/shell/ownWindows'
import { useOwnWindowCommands } from '@/features/shell/menuCommands'
import { useShellRoute } from '@/features/shell/navigation'
import { ShellOverlays } from '@/features/shell/Overlays'
import { useChatOnScreen } from '@/features/shell/routeSync'
import { routeContactId, routeGatewayId } from '@/features/shell/routes'
import { ShellProvider, useShellState } from '@/features/shell/ShellContext'
import { useDesktopCommands, useShortcutListener, useTypingFocus } from '@/features/shell/useShortcuts'
import { currentCall } from '@/features/voice/currentCall'
import { PushToTalkHost } from '@/features/voice/PushToTalkPill'
import { appLock } from '@/lib/appLock'
import type { AppModel } from '@/model/AppModel'
import { watchAway } from '@/model/gateway/away'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { followOtherPages } from '@/model/gateway/otherPages'
import { setPageTitle } from '@/model/notifications/pageTitle'
import { useActiveGateway } from '@/model/react'
import './shell.css'

export function ChatWindow({ app }: { app: AppModel }) {
  const route = useShellRoute()
  const gateway = useActiveGateway()
  const wanted = routeGatewayId(route)
  const contactId = routeContactId(route)
  // Signed in to again in the main window, or this window's address moved to the other gateway.
  useEffect(() => {
    if (wanted !== null && wanted !== gateway?.id && app.signedIn.some((saved) => saved.id === wanted)) app.switchTo(wanted)
  }, [app, wanted, gateway])

  if (gateway && contactId !== null && wanted === gateway.id) return <Window app={app} gateway={gateway} contactId={contactId} />
  if (!app.signedIn.length || app.gateways.some((saved) => saved.id === wanted)) {
    return (
      <Unavailable icon={MessagesSquare} title="Not signed in" text="Sign in to your gateway in the main window, and this chat comes back.">
        <Button size="sm" variant="secondary" onClick={() => openInMain('/')}>
          Open Usual Bot
        </Button>
      </Unavailable>
    )
  }
  return <Unavailable icon={XCircle} title="Gateway removed" text="This chat’s gateway isn’t added here any more. Close the window." />
}

const ignore = () => undefined

function Window({ app, gateway, contactId }: { app: AppModel; gateway: GatewayModel; contactId: string }) {
  const route = useShellRoute()
  const contact = gateway.contact(contactId)
  const shellState = useShellState({ gateway, isPhone: false, isRail: false, toggleSidebar: ignore })
  useChatOnScreen({ gateway, route, isPhone: false })
  useEffect(() => currentCall.stayWith(gateway.id, contactId), [gateway, contactId])
  useEffect(() => setPageTitle(contact?.name ?? 'Chat'), [contact?.name])
  useEffect(() => {
    const away = watchAway(gateway, () => appLock.isLocked)
    const stops = [appLock.subscribe(away.look), away.stop, followOtherPages(gateway)]
    return () => stops.forEach((stop) => stop())
  }, [gateway])
  useEffect(() => {
    if (!app.problem) return
    toast.error(app.problem)
    app.clearProblem()
  }, [app, app.problem])

  useShortcutListener()
  useDesktopCommands()
  useTypingFocus()
  useOwnWindowCommands({ gateway, shell: shellState.ui, contactId })

  const isLoading = gateway.rosterReads === 0 && !gateway.isDemo
  return (
    <ShellProvider value={shellState.ui}>
      <div className="flex h-full w-full overflow-hidden bg-window">
        {contact ? (
          <ChatArea gateway={gateway} contactId={contactId} panelWidth={0} setPanelWidth={ignore} />
        ) : isLoading ? (
          <main className="grid h-full w-full place-items-center bg-pane">
            <LoaderCircle role="status" aria-label="Loading the chat" className="size-4 animate-spin text-secondary-ink" />
          </main>
        ) : (
          <Unavailable icon={MessagesSquare} title="No longer on the gateway" text="This chat was deleted or hidden. Close the window." />
        )}
      </div>
      <ShellOverlays route={route} gatewayId={gateway.id} />
      <NotificationHost />
      <AppLinksHost gateway={gateway} />
      <PushToTalkHost />
      <AskHermesHost />
      {shellState.dialogs.map((dialog) => (
        <Fragment key={dialog.id}>{dialog.render(() => shellState.closeDialog(dialog.id))}</Fragment>
      ))}
    </ShellProvider>
  )
}

/** Why there's no chat to show, and the way to one. */
function Unavailable({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text: string; children?: ReactNode }) {
  useEffect(() => setPageTitle('Chat'), [])
  return (
    <main className="flex h-full w-full flex-col items-center justify-center gap-2 bg-pane px-8 text-center text-secondary-ink">
      <Icon className="size-8 opacity-50" strokeWidth={1.5} aria-hidden="true" />
      <h1 className="m-0 text-[15px] font-medium text-ink">{title}</h1>
      <p className="m-0 text-[13px] text-pretty">{text}</p>
      {children}
    </main>
  )
}
