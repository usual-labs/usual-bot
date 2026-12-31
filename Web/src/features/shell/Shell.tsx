/**
 * The app once a gateway is signed in.
 *
 * A wide page has the sidebar, the chat, and the chat's side pane beside it. Narrower than
 * 700 px (a small window, or a zoomed one) it's the list, then a chat on its own with Back. The
 * address says which chat is open (`routes.ts`); this file draws it and owns the keys.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { AskHermesHost } from '@/features/askHermes/AskHermesSheet'
import { BringOverHost } from '@/features/bringOver/BringOverHost'
import { ChatArea, NoChat } from '@/features/shell/ChatArea'
import { numberKeyLabel } from '@/features/shell/keyboard'
import { AppLinksHost } from '@/features/shell/appLinks'
import { openChatWindow } from '@/features/shell/chatLinks'
import { useIsPhone, useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { ShellOverlays } from '@/features/shell/Overlays'
import { useRouteSync } from '@/features/shell/routeSync'
import { contactPath, parseRoute, routeContactId, routeGatewayId, routeTab, type ShellRoute } from '@/features/shell/routes'
import { ShellProvider, useShellState } from '@/features/shell/ShellContext'
import { ShortcutsSheet } from '@/features/shell/ShortcutsSheet'
import { useMenuCommands } from '@/features/shell/menuCommands'
import { useDesktopCommands, useCommandHeld, useShortcut, useShortcutListener, useTypingFocus } from '@/features/shell/useShortcuts'
import { BotEditorHost } from '@/features/profile/BotEditing'
import { openLibrary } from '@/features/library/LibraryView'
import { NewBotDialog } from '@/features/profile/NewBotDialog'
import { NotificationHost } from '@/features/notifications/NotificationHost'
import { KeptPluginNote } from '@/features/shell/KeptPluginNote'
import { currentCall } from '@/features/voice/currentCall'
import { PushToTalkHost } from '@/features/voice/PushToTalkPill'
import { NewRoomDialog } from '@/features/rooms/NewRoomDialog'
import { RoomEditorHost } from '@/features/rooms/RoomEditing'
import { ShellStartHosts } from '@/features/connect/StartHosts'
import { AllRoutinesPage } from '@/features/routines/AllRoutinesPage'
import { RoutineCalendarPage } from '@/features/routines/RoutineCalendarPage'
// The Bot profile's Vault page registers itself when this loads.
import '@/features/vault/VaultPage'
// And the Allowed page.
import '@/features/profile/AllowedPage'
import { chatNumber } from '@/features/shell/keyboard'
import { numberedChats, sidebarOrder, stepChat } from '@/features/sidebar/chatOrder'
import { CommandPalette } from '@/features/sidebar/CommandPalette'
import { PhoneList } from '@/features/sidebar/PhoneList'
import { Sidebar } from '@/features/sidebar/Sidebar'
import { useSidebarSize, useWindowWidth } from '@/features/sidebar/useSidebarSize'
import { paneWidth, shownPaneWidth } from '@/features/pane/paneWidth'
import { useOpenedTabs } from '@/features/pane/useOpenedTabs'
import { unreadFilterShows, useUnreadOnly } from '@/model/sidebar/unread'
import { appLock } from '@/lib/appLock'
import type { AppModel } from '@/model/AppModel'
import { watchAway } from '@/model/gateway/away'
import { followOtherPages, otherPages } from '@/model/gateway/otherPages'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { useActiveGateway, useApp } from '@/model/react'
import { useLabs } from '@/model/settings/labs'
import './shell.css'

const noNumbers = new Map<string, number>()

/** What shows under Settings: the page it was opened from. */
function underneath(route: ShellRoute, state: unknown): ShellRoute {
  if (route.kind !== 'settings') return route
  const from = (state as { from?: string } | null)?.from
  return from ? parseRoute(from.split('?')[0]) : { kind: 'home' }
}

export function Shell() {
  const app = useApp()
  const gateway = useActiveGateway()
  if (!gateway) return null
  return <ShellFor app={app} gateway={gateway} />
}

function ShellFor({ app, gateway }: { app: AppModel; gateway: GatewayModel }) {
  const route = useShellRoute()
  const location = useLocation()
  const isPhone = useIsPhone()
  const navigation = useShellNavigation()
  const base = underneath(route, location.state)
  const onGateway = routeGatewayId(base) === gateway.id
  const RoutinesPage = useLabs().routineCalendar ? RoutineCalendarPage : AllRoutinesPage
  const routines = onGateway && base.kind === 'routines' ? <RoutinesPage gateway={gateway} isPhone={isPhone} /> : null
  const contactId = onGateway ? routeContactId(base) : route.kind === 'settings' && !isPhone ? gateway.lastChat : null
  const panes = useModel(panesOf(gateway))
  const hasPane = !isPhone && contactId !== null && panes.of(contactId).isOpen
  const beside = shownPaneWidth(useModel(paneWidth).wanted, useWindowWidth())
  const isCovered = hasPane && beside === null

  useOpenedTabs(gateway, isPhone, beside !== null)
  useRouteSync({ app, gateway, route, isPhone, isCovered })
  useAskedTab(gateway, route, isPhone)
  // A message to go to is under a pane that covers the chat.
  useEffect(() => {
    if (isCovered && contactId !== null && route.messageId !== null) panes.setOpen(contactId, false)
  }, [isCovered, contactId, route.messageId, panes])

  // The app lock covers the page: nothing beneath it counts as read.
  useEffect(() => {
    const away = watchAway(gateway, () => appLock.isLocked)
    const stops = [appLock.subscribe(away.look), away.stop, followOtherPages(gateway)]
    return () => stops.forEach((stop) => stop())
  }, [gateway])

  const size = useSidebarSize(hasPane ? (beside ?? 0) : 0)
  const shellState = useShellState({ gateway, isPhone, isRail: !isPhone && size.isRail, toggleSidebar: size.toggle })
  const shell = shellState.ui
  // Another chat, or none, ends the call: the box that shows it is gone.
  useEffect(() => currentCall.stayWith(gateway.id, contactId), [gateway, contactId])

  // ⌥1–9 and ⌥↑/↓ follow the sidebar's order, without the chats in folded sections or those the Unread filter leaves out.
  const sections = gateway.sections
  const unreadOnly = useUnreadOnly().on
  const openChat = routeContactId(route)
  const listed = useMemo(
    () => (unreadOnly ? sections.blocks(gateway.sidebarContacts.filter((contact) => unreadFilterShows(contact, openChat))) : gateway.blocks),
    [unreadOnly, sections, gateway.sidebarContacts, gateway.blocks, openChat]
  )
  const order = useMemo(() => sidebarOrder(listed, (id) => sections.isFolded(id), size.isRail).map((contact) => contact.id), [listed, sections, size.isRail])
  const commandHeld = useCommandHeld()
  const chatNumbers = useMemo(() => numberedChats(order), [order])
  const numbers = commandHeld && !isPhone ? chatNumbers : noNumbers
  const numberKey = numberKeyLabel()
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').length + gateway.hiddenBots.length
  const openIsBot = openChat !== null && gateway.contact(openChat)?.kind === 'agent'

  useShortcutListener()
  useDesktopCommands()
  useTypingFocus()
  useShortcut('search', () => shell.setPalette(!shell.palette))
  useShortcut('newBot', () => shell.newBot())
  useShortcut('newRoom', () => shell.newRoom(), bots >= 2)
  useShortcut('settings', () => navigation.openSettings())
  useShortcut('library', () => openLibrary(shell, gateway))
  useShortcut('keyboardShortcuts', () => shell.setShortcutsSheet(true))
  useShortcut('details', () => navigation.toggleDetails(), openChat !== null)
  useShortcut('terminal', () => openChat !== null && panes.toggleTerminal(openChat), openIsBot && !isPhone)
  useShortcut('toggleSidebar', () => shell.toggleSidebar(), !isPhone)
  useShortcut('routines', () => navigation.openRoutines())
  // File ▸ Open in New Window: a key in the Mac app only (keyboard.ts).
  useShortcut('openInNewWindow', () => openChat !== null && openChatWindow(gateway.id, openChat), openChat !== null && !isPhone)
  // With no chat open, Find is Search (⌘K).
  useShortcut('findInChat', () => shell.setPalette(true), openChat === null)
  useShortcut('previousChat', () => step(-1))
  useShortcut('nextChat', () => step(1))
  useShortcut('goToChat', (event) => {
    const number = chatNumber(event)
    const id = number === null ? undefined : order[number - 1]
    if (!id) return false
    navigation.openContact(id)
  })
  useMenuCommands({ app, gateway, shell, openChat, order, isPhone })
  function step(by: number): void | false {
    // From the address as it is now: a key pressed again before the page caught up steps on from there.
    const current = routeContactId(parseRoute(window.location.pathname))
    const next = stepChat(current, by, order)
    if (!next || next === current) return false
    navigation.openContact(next)
  }

  // A chat's own window opens the rest here (ownWindows.ts); in the app, the app passes it on.
  const navigate = useNavigate()
  useEffect(() => otherPages.onOpen((path) => parseRoute(path.split('?')[0]).kind !== 'unknown' && void navigate(path)), [navigate])

  // What went wrong in the model, said once.
  useEffect(() => {
    if (!app.problem) return
    toast.error(app.problem)
    app.clearProblem()
  }, [app, app.problem])
  const sectionProblem = sections.problem
  useEffect(() => {
    if (!sectionProblem) return
    toast.error('Couldn’t save that change to the sidebar', { description: sectionProblem })
    sections.clearProblem()
  }, [sections, sectionProblem])

  const chat = contactId ? (
    <ChatArea gateway={gateway} contactId={contactId} paneWidth={beside} />
  ) : null

  return (
    <ShellProvider value={shell}>
      {isPhone ? (
        <div className="relative h-full w-full overflow-hidden bg-window">
          {chat && onGateway ? (
            <div key={contactId} className="push-in absolute inset-0 flex">
              {chat}
            </div>
          ) : routines ? (
            <div key="routines" className="push-in absolute inset-0 flex">
              {routines}
            </div>
          ) : (
            <PhoneList gateway={gateway} selected={null} />
          )}
        </div>
      ) : (
        <div className="flex h-full w-full overflow-hidden bg-window">
          <Sidebar app={app} gateway={gateway} size={size} selected={contactId} numbers={numbers} numberKey={numberKey} />
          {chat ?? routines ?? <NoChat gateway={gateway} />}
        </div>
      )}
      <ShellOverlays route={route} gatewayId={gateway.id} />
      {/* The Go menu's numbers: the palette always shows which ⌥ (⌘ in the Mac app) number opens a chat. */}
      <CommandPalette app={app} gateway={gateway} numbers={chatNumbers} />
      <ShortcutsSheet />
      <NewBotDialog open={shellState.newBotOpen} onOpenChange={shellState.setNewBotOpen} onCreated={(id) => navigation.openContact(id)} />
      {/* Rename, picture and delete sheets from the sidebar's Bot menu, when no profile is open. */}
      <BotEditorHost />
      {/* In-tab alerts, and the chat a clicked notification opens. */}
      <NotificationHost />
      <KeptPluginNote gateway={gateway} />
      {/* The installed app's shortcuts and shares, and a tap as a reply lands on a phone. */}
      <AppLinksHost gateway={gateway} />
      {/* The key Settings › General chose for push to talk, and its pill. */}
      <PushToTalkHost />
      <NewRoomDialog open={shellState.newRoomOpen} onOpenChange={shellState.setNewRoomOpen} onCreated={(id) => navigation.openContact(id)} />
      {/* Rename and delete dialogs from the sidebar's room menu and the room's panel. */}
      <RoomEditorHost />
      {/* You're In, the first Bot, and Bring Over after signing in. */}
      <ShellStartHosts />
      {/* Setup with no screen of its own, as a message to the main Bot (`askHermes`). */}
      <AskHermesHost />
      {/* Bring Over, and "<Names> are here" once an import's Bots arrive. */}
      <BringOverHost />
      {shellState.dialogs.map((dialog) => (
        <Fragment key={dialog.id}>{dialog.render(() => shellState.closeDialog(dialog.id))}</Fragment>
      ))}
    </ShellProvider>
  )
}

/**
 * An address that names a tab of the side pane, from a link, another window or an older version, opens it there
 * and becomes the chat's. The phone's layout has no pane: it goes to the chat, and has its own pages for the
 * profile and the Bot's screens.
 */
function useAskedTab(gateway: GatewayModel, route: ShellRoute, isPhone: boolean) {
  const navigate = useNavigate()
  const { search } = useLocation()
  useLayoutEffect(() => {
    if ((route.kind !== 'chat' && route.kind !== 'room') || route.gatewayId !== gateway.id) return
    const tab = routeTab(route)
    if (!tab || (isPhone && !route.tab)) return
    if (!isPhone) panesOf(gateway).open(route.contactId, tab)
    navigate(contactPath(gateway.id, route.contactId) + search, { replace: true })
  }, [gateway, route, isPhone, search, navigate])
}
