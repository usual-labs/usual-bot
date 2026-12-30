/**
 * The menu bar's items that no key opens, and
 * the words of the ones that change. In a browser nothing asks for them: each is in the page too.
 */
import { useEffect } from 'react'
import { toast } from 'sonner'
import { askHermes } from '@/features/askHermes/askHermes'
import { openBringOver } from '@/features/bringOver/BringOverFlow'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { reportProblem } from '@/features/report/reportRequests'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { desktopDiagnostics } from '@/features/settings/desktopDiagnostics'
import { AddPhoneDialog } from '@/features/settings/gateway/AddPhoneDialog'
import { copyChatLink } from '@/features/shell/chatLinks'
import { pageMenu, useMenuWords } from '@/features/shell/menuBar'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { routeHasPanel } from '@/features/shell/routes'
import type { ShellUI } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { desktop } from '@/lib/desktop'
import type { AppModel } from '@/model/AppModel'
import { hasUnread } from '@/model/contact'
import { useModel } from '@/model/observable'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf } from '@/model/notifications/alertRules'
import { panesOf } from '@/model/pane/panes'
import { markAllRead, unreadOnly, useUnreadOnly } from '@/model/sidebar/unread'

/** The menu bar for a window of its own: Settings opens in the main one, and what needs the sidebar is off. `showsChat` is false for a tab of a chat's side pane. */
export function useOwnWindowCommands({ gateway, contactId, showsChat }: { gateway: GatewayModel; contactId: string; showsChat: boolean }) {
  const navigation = useShellNavigation()
  const { offersTerminal } = useChatPreferences()
  useWindowCommands({ gateway, openChat: contactId })
  useShortcut('settings', () => navigation.openSettings())
  // One window for it: again, and the one that's open comes forward.
  useShortcut('terminal', () => navigation.openTab({ kind: 'terminal', id: 'window' }), showsChat && offersTerminal && gateway.contact(contactId)?.kind === 'agent')
  useMenuWords('findInChat', { label: 'Find in Chat' })
}

export function useMenuCommands({ app, gateway, shell, openChat, order, isPhone }: { app: AppModel; gateway: GatewayModel; shell: ShellUI; openChat: string | null; order: string[]; isPhone: boolean }) {
  const panes = useModel(panesOf(gateway))
  const route = useShellRoute()
  const profileShown = isPhone ? routeHasPanel(route) : openChat !== null && panes.shows(openChat, 'profile')
  const contact = openChat === null ? null : gateway.contact(openChat)
  useWindowCommands({ gateway, openChat })
  useShortcut('addPhone', () => shell.showDialog((close) => <AddPhoneDialog gateway={app.activeGateway ?? gateway.summary} open onOpenChange={(open) => !open && close()} />), desktop !== null)
  useShortcut('bringOver', () => openBringOver(), desktop !== null)
  useShortcut('unreadOnly', () => unreadOnly.toggle(), desktop !== null && !isPhone)
  useShortcut('markAllRead', () => markAllRead(gateway), desktop !== null && gateway.sidebarContacts.some(hasUnread))

  useMenuWords('unreadOnly', { ticked: useUnreadOnly().on })
  useMenuWords('toggleSidebar', { label: shell.isRail ? 'Expand Sidebar' : 'Collapse Sidebar' })
  useMenuWords('findInChat', { label: openChat === null ? 'Find' : 'Find in Chat' })
  useMenuWords('details', { label: contact?.kind === 'room' ? (profileShown ? 'Hide Room Details' : 'Show Room Details') : profileShown ? 'Hide Profile' : 'Show Profile' })
  useMenuWords('terminal', { label: openChat !== null && panes.shows(openChat, 'terminal') ? 'Hide Terminal' : 'Show Terminal' })

  // Go's chats.
  const names = order.slice(0, 9).map((id) => gateway.contact(id)?.name ?? '')
  const said = names.join('\n')
  useEffect(() => pageMenu.setChats(said === '' ? [] : said.split('\n')), [said])
}

/** What a chat's own window (ChatWindow.tsx) has too: its chat's items, and those that open in the main window. */
function useWindowCommands({ gateway, openChat }: { gateway: GatewayModel; openChat: string | null }) {
  const navigation = useShellNavigation()
  const contact = openChat === null ? null : gateway.contact(openChat)

  useShortcut('checkHermes', () => navigation.openSettings('gateway'), desktop !== null)
  useShortcut('plugins', () => navigation.openSettings('apps'), desktop !== null)
  useShortcut('askHermes', () => askHermes(), desktop !== null)
  useShortcut('reportProblem', () => reportProblem(), desktop !== null)
  const { state: diagnostics } = useModel(desktopDiagnostics)
  useShortcut('markSlowMoment', () => desktopDiagnostics.markSlowMoment() && void toast('Slow moment marked', { duration: 2_000 }), diagnostics?.records === true)
  useShortcut('copyChatLink', () => openChat !== null && copyChatLink(gateway, openChat), desktop !== null && openChat !== null)
  useShortcut('allowed', () => navigation.openProfile('allowed'), desktop !== null && contact?.kind === 'agent')

  // View › Notifications, which is read as it's picked.
  useEffect(() => {
    pageMenu.setNotifications(contact ? () => (alertMenuEntries(gateway, contact)[0] as { entries: ReturnType<typeof alertMenuEntries> }).entries : null)
    return () => pageMenu.setNotifications(null)
  }, [gateway, contact])
  const rules = alertsOf(gateway)
  useEffect(() => rules.subscribe(() => pageMenu.changed()), [rules])
}
