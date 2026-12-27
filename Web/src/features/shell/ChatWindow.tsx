/**
 * Port of UsualUI/ChatWindow.swift: one chat or room in a window of its own, just the conversation
 * and the message box. It's the same chat as in the main window, so the draft is one
 * (`Drafts.follow`), and each window keeps its own place in the conversation. Everything else opens
 * in the main window (`openInMain`).
 *
 * In Usual Bot Desktop a Bot's computer and its browser are such windows too (`BotScreenWindow`,
 * `BotBrowserWindow`): `screen` says which, and there's no chat in it.
 *
 * The Mac's windows share one gateway in use. This page has its own connection, so a chat on the
 * other gateway just shows.
 */
import { Globe, LoaderCircle, type LucideIcon, MessagesSquare, Monitor, XCircle } from 'lucide-react'
import { Fragment, type ReactNode, useEffect } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { AskHermesHost } from '@/features/askHermes/AskHermesSheet'
import { BotScreen } from '@/features/screen/BotScreen'
import { NotificationHost } from '@/features/notifications/NotificationHost'
import { AppLinksHost } from '@/features/shell/appLinks'
import { ChatArea } from '@/features/shell/ChatArea'
import { openInMain } from '@/features/shell/ownWindows'
import { useOwnWindowCommands } from '@/features/shell/menuCommands'
import { useShellRoute } from '@/features/shell/navigation'
import { ShellOverlays } from '@/features/shell/Overlays'
import { useChatOnScreen } from '@/features/shell/routeSync'
import { routeContactId, routeGatewayId, type ScreenKind } from '@/features/shell/routes'
import { ShellProvider, useShellState } from '@/features/shell/ShellContext'
import { useDesktopCommands, useShortcutListener, useTypingFocus } from '@/features/shell/useShortcuts'
import { currentCall } from '@/features/voice/currentCall'
import { PushToTalkHost } from '@/features/voice/PushToTalkPill'
import { appLock } from '@/lib/appLock'
import { ownWindowKind } from '@/lib/ownWindow'
import type { AppModel } from '@/model/AppModel'
import { watchAway } from '@/model/gateway/away'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { followOtherPages } from '@/model/gateway/otherPages'
import { setPageTitle } from '@/model/notifications/pageTitle'
import { useActiveGateway } from '@/model/react'
import './shell.css'

/** What each window calls itself, and what it says when it has nothing to show. */
const words = {
  chat: { icon: MessagesSquare, title: 'Chat', what: 'this chat' },
  computer: { icon: Monitor, title: 'Computer', what: 'the computer' },
  browser: { icon: Globe, title: 'Browser', what: 'the browser' }
}

export function ChatWindow({ app }: { app: AppModel }) {
  const route = useShellRoute()
  const gateway = useActiveGateway()
  const wanted = routeGatewayId(route)
  const contactId = routeContactId(route)
  const kind = ownWindowKind() ?? 'chat'
  const { icon, title, what } = words[kind]
  // Signed in to again in the main window, or this window's address moved to the other gateway.
  useEffect(() => {
    if (wanted !== null && wanted !== gateway?.id && app.signedIn.some((saved) => saved.id === wanted)) app.switchTo(wanted)
  }, [app, wanted, gateway])

  if (gateway && contactId !== null && wanted === gateway.id) return <Window app={app} gateway={gateway} contactId={contactId} screen={kind === 'chat' ? null : kind} />
  if (!app.signedIn.length || app.gateways.some((saved) => saved.id === wanted)) {
    return (
      <Unavailable window={title} icon={icon} title="Not signed in" text={`Sign in to your gateway in the main window, and ${what} comes back.`}>
        <Button size="sm" variant="secondary" onClick={() => openInMain('/')}>
          Open Usual Bot
        </Button>
      </Unavailable>
    )
  }
  return <Unavailable window={title} icon={XCircle} title="Gateway removed" text="The gateway isn’t added here any more. Close the window." />
}

const ignore = () => undefined

function Window({ app, gateway, contactId, screen }: { app: AppModel; gateway: GatewayModel; contactId: string; screen: ScreenKind | null }) {
  const route = useShellRoute()
  const contact = gateway.contact(contactId)
  const shellState = useShellState({ gateway, isPhone: false, isRail: false, toggleSidebar: ignore })
  useChatOnScreen({ gateway, route, isPhone: false })
  useEffect(() => currentCall.stayWith(gateway.id, contactId), [gateway, contactId])
  const { title } = words[screen ?? 'chat']
  useEffect(() => setPageTitle(!contact ? title : screen ? `${contact.name}’s ${title}` : contact.name), [contact, contact?.name, screen, title])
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
  useOwnWindowCommands({ gateway, shell: shellState.ui, contactId, showsChat: !screen })

  const isLoading = gateway.rosterReads === 0 && !gateway.isDemo
  return (
    <ShellProvider value={shellState.ui}>
      <div className="flex h-full w-full overflow-hidden bg-window">
        {contact && screen ? (
          <main className="h-full w-full">
            <BotScreen gatewayId={gateway.id} contactId={contactId} kind={screen} />
          </main>
        ) : contact ? (
          <ChatArea gateway={gateway} contactId={contactId} panelWidth={0} setPanelWidth={ignore} />
        ) : isLoading ? (
          <main className="grid h-full w-full place-items-center bg-pane">
            <LoaderCircle role="status" aria-label={screen ? 'Loading' : 'Loading the chat'} className="size-4 animate-spin text-secondary-ink" />
          </main>
        ) : (
          <Unavailable window={title} icon={words[screen ?? 'chat'].icon} title="No longer on the gateway" text={`This ${screen ? 'Bot' : 'chat'} was deleted or hidden. Close the window.`} />
        )}
      </div>
      {/* While you're in control of a Bot's computer, every key goes to it: there's nobody to talk to here. */}
      {!screen && (
        <>
          <ShellOverlays route={route} gatewayId={gateway.id} />
          <PushToTalkHost />
        </>
      )}
      <NotificationHost />
      <AppLinksHost gateway={gateway} />
      <AskHermesHost />
      {shellState.dialogs.map((dialog) => (
        <Fragment key={dialog.id}>{dialog.render(() => shellState.closeDialog(dialog.id))}</Fragment>
      ))}
    </ShellProvider>
  )
}

/** Why there's no chat to show, and the way to one. */
function Unavailable({ window: name, icon: Icon, title, text, children }: { window: string; icon: LucideIcon; title: string; text: string; children?: ReactNode }) {
  useEffect(() => setPageTitle(name), [name])
  return (
    <main className="flex h-full w-full flex-col items-center justify-center gap-2 bg-pane px-8 text-center text-secondary-ink">
      <Icon className="size-8 opacity-50" strokeWidth={1.5} aria-hidden="true" />
      <h1 className="m-0 text-[15px] font-medium text-ink">{title}</h1>
      <p className="m-0 text-[13px] text-pretty">{text}</p>
      {children}
    </main>
  )
}
