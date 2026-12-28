/**
 * Port of UsualUI/RootView.swift (`RootView`, `ContactsSplitView`) and the menu bar's commands in
 * UsualUI/AppCommands.swift: the app once a gateway is signed in.
 *
 * A wide page is the Mac's window: the sidebar, the chat, and the profile or room's details beside
 * it. Narrower than 700 px it's the iPhone app: the list, then a chat on its own with Back. The
 * address says which chat is open (`routes.ts`); this file draws it and owns the keys.
 */
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { AskHermesHost } from '@/features/askHermes/AskHermesSheet'
import { BringOverHost } from '@/features/bringOver/BringOverHost'
import { ChatArea, NoChat, panelSpecOf } from '@/features/shell/ChatArea'
import { numberKeyLabel } from '@/features/shell/keyboard'
import { AppLinksHost } from '@/features/shell/appLinks'
import { openChatWindow } from '@/features/shell/chatLinks'
import { useIsPhone, useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { ShellOverlays } from '@/features/shell/Overlays'
import { useRouteSync } from '@/features/shell/routeSync'
import { parseRoute, routeContactId, routeGatewayId, routeHasPanel, type ShellRoute } from '@/features/shell/routes'
import { ShellProvider, useShellState } from '@/features/shell/ShellContext'
import { ShortcutsSheet } from '@/features/shell/ShortcutsSheet'
import { usePanelWidths } from '@/features/shell/SidePanel'
import { useMenuCommands } from '@/features/shell/menuCommands'
import { UpdateWatch } from '@/features/shell/updates'
import { useDesktopCommands, useOptionHeld, useShortcut, useShortcutListener, useTypingFocus } from '@/features/shell/useShortcuts'
import { BotEditorHost } from '@/features/profile/BotEditing'
import { openLibrary } from '@/features/library/LibraryView'
import { NewBotDialog } from '@/features/profile/NewBotDialog'
import { NotificationHost } from '@/features/notifications/NotificationHost'
import { KeptPluginNote } from '@/features/shell/KeptPluginNote'
import { AppEntries } from '@/features/installed/AppEntries'
import { currentCall } from '@/features/voice/currentCall'
import { PushToTalkHost } from '@/features/voice/PushToTalkPill'
import { NewRoomDialog } from '@/features/rooms/NewRoomDialog'
import { RoomEditorHost } from '@/features/rooms/RoomEditing'
import { ShellStartHosts } from '@/features/connect/StartHosts'
import { AllRoutinesPage } from '@/features/routines/AllRoutinesPage'
// The Bot profile's Vault page registers itself when this loads.
import '@/features/vault/VaultPage'
// And the Allowed page.
import '@/features/profile/AllowedPage'
import { chatNumber } from '@/features/shell/keyboard'
import { numberedChats, sidebarOrder, stepChat } from '@/features/sidebar/chatOrder'
import { CommandPalette } from '@/features/sidebar/CommandPalette'
import { PhoneList } from '@/features/sidebar/PhoneList'
import { Sidebar } from '@/features/sidebar/Sidebar'
import { useSidebarSize } from '@/features/sidebar/useSidebarSize'
import { unreadFilterShows, useUnreadOnly } from '@/model/sidebar/unread'
import { appLock } from '@/lib/appLock'
import type { AppModel } from '@/model/AppModel'
import { watchAway } from '@/model/gateway/away'
import { followOtherPages, otherPages } from '@/model/gateway/otherPages'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway, useApp } from '@/model/react'
import './shell.css'

const noNumbers = new Map<string, number>()

/** What shows under Settings: the page it was opened from, as the Mac's chat stays behind its Settings window. */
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
  const [watch] = useState(() => new UpdateWatch(app.info))
  const panels = usePanelWidths()

  useRouteSync({ app, gateway, route, isPhone })
  useEffect(() => {
    watch.start()
    return () => watch.stop()
  }, [watch])

  // The app lock covers the page: nothing beneath it counts as read.
  useEffect(() => {
    const away = watchAway(gateway, () => appLock.isLocked)
    const stops = [appLock.subscribe(away.look), away.stop, followOtherPages(gateway)]
    return () => stops.forEach((stop) => stop())
  }, [gateway])

  const base = underneath(route, location.state)
  const onGateway = routeGatewayId(base) === gateway.id
  const routines = onGateway && base.kind === 'routines' ? <AllRoutinesPage gateway={gateway} isPhone={isPhone} /> : null
  const contactId = onGateway ? routeContactId(base) : route.kind === 'settings' && !isPhone ? gateway.lastChat : null
  const spec = !isPhone && routeHasPanel(base) && contactId ? panelSpecOf(contactId) : null
  const panelWidth = spec ? panels.widthOf(spec) : 0
  const size = useSidebarSize(panelWidth)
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
  const optionHeld = useOptionHeld()
  const { advancedView } = useChatPreferences()
  const chatNumbers = useMemo(() => numberedChats(order), [order])
  const numbers = optionHeld && !isPhone ? chatNumbers : noNumbers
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
  useShortcut('terminal', () => shell.setTerminalShown(!shell.terminalShown), openIsBot && !isPhone && advancedView)
  useShortcut('toggleSidebar', () => shell.toggleSidebar(), !isPhone)
  useShortcut('routines', () => navigation.openRoutines())
  // File ▸ Open in New Window: a key in Usual Bot Desktop only (keyboard.ts).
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
    <ChatArea gateway={gateway} contactId={contactId} panelWidth={panelWidth} setPanelWidth={(width) => spec && panels.setWidth(spec, width)} />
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
            <PhoneList gateway={gateway} watch={watch} selected={null} />
          )}
        </div>
      ) : (
        <div className="flex h-full w-full overflow-hidden bg-window">
          <Sidebar app={app} gateway={gateway} watch={watch} size={size} selected={contactId} numbers={numbers} numberKey={numberKey} />
          {chat ?? routines ?? <NoChat gateway={gateway} />}
        </div>
      )}
      <ShellOverlays route={route} gatewayId={gateway.id} />
      {/* The Go menu's numbers: the palette always shows which ⌥ (⌘ in Usual Bot Desktop) number opens a chat. */}
      <CommandPalette app={app} gateway={gateway} numbers={chatNumbers} />
      <ShortcutsSheet />
      <NewBotDialog open={shellState.newBotOpen} onOpenChange={shellState.setNewBotOpen} onCreated={(id) => navigation.openContact(id)} />
      {/* Rename, picture and delete sheets from the sidebar's Bot menu, when no profile is open. */}
      <BotEditorHost />
      {/* In-tab alerts, and the chat a clicked notification opens. */}
      <NotificationHost />
      <KeptPluginNote gateway={gateway} />
      {/* The installed app's shortcuts and shares, and a tap as a reply lands on a phone. */}
      <AppEntries gateway={gateway} />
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
