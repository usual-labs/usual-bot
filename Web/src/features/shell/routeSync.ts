/**
 * Keeps the address and the app model in step.
 *
 * The address leads: a gateway in it is switched to, and its chat is the one on screen. The model
 * leads when it moves on its own (a sign-in ended and the other gateway took over, a notification
 * asked for a chat, a Bot was renamed), and the address follows without a history entry.
 */
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { contactPath, gatewayPath, routeContactId, routeGatewayId, type ShellRoute, tabPath } from '@/features/shell/routes'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { panesOf } from '@/model/pane/panes'
import { isSideChatId } from '@/model/sideChats/sideChat'
import { setPageTitle } from '@/model/notifications/pageTitle'

export type RouteFix = { kind: 'switch'; gatewayId: string } | { kind: 'replace'; path: string } | null

/**
 * What to do about an address that doesn't match the model. `lastActive` is the gateway in use
 * when the address last matched, so a change the model made on its own is told from one you made.
 */
export function routeFix(route: ShellRoute, app: Pick<AppModel, 'signedIn'>, activeId: string | null, lastActive: string | null): RouteFix {
  if (!activeId) return null
  if (route.kind === 'unknown' || route.kind === 'home') return { kind: 'replace', path: gatewayPath(activeId) }
  const wanted = routeGatewayId(route)
  if (wanted === null || wanted === activeId) return null
  // The model moved by itself (another gateway took over): the address follows it.
  if (lastActive !== null && lastActive !== activeId && wanted === lastActive) return { kind: 'replace', path: gatewayPath(activeId) }
  if (app.signedIn.some((gateway) => gateway.id === wanted)) return { kind: 'switch', gatewayId: wanted }
  // A gateway this server doesn't have (signed out, or a link from somewhere else).
  return { kind: 'replace', path: gatewayPath(activeId) }
}

/** The chat to put on screen for a page showing `route`; `null` for the list, or something that covers the chat or shows without it. */
export function visibleContactOf(route: ShellRoute, isPhone: boolean, isCovered = false): string | null {
  if (isCovered) return null
  if (route.kind === 'chat' && route.screen) return null
  if ((route.kind === 'chat' || route.kind === 'room') && route.tab) return null
  // On a phone the profile is a page over the chat; the Mac shows both.
  if (isPhone && route.kind === 'chat' && route.profile) return null
  return routeContactId(route)
}

export function useRouteSync({ app, gateway, route, isPhone, isCovered }: { app: AppModel; gateway: GatewayModel | null; route: ShellRoute; isPhone: boolean; isCovered: boolean }) {
  const navigate = useNavigate()
  const lastActive = useRef<string | null>(null)
  const restored = useRef(new Set<string>())
  const activeId = app.active?.id ?? null

  // The gateway: switch to the one in the address, or fix the address.
  useEffect(() => {
    const fix = routeFix(route, app, activeId, lastActive.current)
    if (fix?.kind === 'switch') return app.switchTo(fix.gatewayId)
    if (fix?.kind === 'replace') {
      // Home on a wide page opens the last chat.
      const last = !isPhone && route.kind === 'home' ? gateway?.lastChat : null
      return void navigate(last && activeId ? contactPath(activeId, last) : fix.path, { replace: true })
    }
    lastActive.current = activeId
  }, [route, app, activeId, gateway, isPhone, navigate])

  // A wide page with a gateway and no chat opens the one you had open last, once per gateway, as the
  // Mac restores its selection. Not again: Back to here then would only bounce forward.
  const lastChat = gateway?.lastChat ?? null
  useEffect(() => {
    if (isPhone || !gateway || route.kind !== 'gateway' || route.gatewayId !== gateway.id) return
    if (restored.current.has(gateway.id) || !lastChat) return
    restored.current.add(gateway.id)
    navigate(contactPath(gateway.id, lastChat), { replace: true })
  }, [isPhone, gateway, route, lastChat, navigate])

  useChatOnScreen({ gateway, route, isPhone, isCovered })

  // A notification (or another part of the app) asked for a chat.
  const requested = gateway?.requestedContactId ?? null
  useEffect(() => {
    if (!gateway || requested === null) return
    const id = gateway.takeRequest()
    if (id) navigate(contactPath(gateway.id, id))
  }, [gateway, requested, navigate])

  // A side chat was asked for, by a notification or a row that waits on you: it's a tab beside its Bot's chat.
  const asked = routeContactId(route)
  useEffect(() => {
    if (!gateway || !asked || !isSideChatId(asked) || routeGatewayId(route) !== gateway.id) return
    const owner = gateway.sideChats.ownerOf(asked)
    if (owner !== asked) panesOf(gateway).open(owner, { kind: 'sideChat', id: asked })
    navigate(owner === asked ? gatewayPath(gateway.id) : contactPath(gateway.id, owner), { replace: true })
  }, [gateway, asked, route, navigate])

  // The tab's title: the chat on screen, for the history menu and the tab strip.
  const contactId = routeContactId(route)
  const title = contactId ? gateway?.contact(contactId)?.name : null
  useEffect(() => {
    // Through the notifications, which put the unread count in front (model/notifications/pageTitle.ts).
    setPageTitle(route.kind === 'settings' ? 'Settings – Usual Bot' : route.kind === 'routines' ? 'Routines – Usual Bot' : title ? `${title} – Usual Bot` : 'Usual Bot')
  }, [title, route.kind])
}

/** The part a chat's own window has too: which chat is on screen (not one the side pane covers), and its address when the Bot is renamed. */
export function useChatOnScreen({ gateway, route, isPhone, isCovered = false }: { gateway: GatewayModel | null; route: ShellRoute; isPhone: boolean; isCovered?: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()

  // The chat on screen, for read marking and the gateway's `client.activity`.
  const visible = gateway && routeGatewayId(route) === gateway.id ? visibleContactOf(route, isPhone, isCovered) : null
  const known = visible !== null && gateway?.contact(visible) !== null
  useEffect(() => {
    if (!gateway) return
    gateway.setVisibleContact(known ? visible : null)
  }, [gateway, visible, known])
  useEffect(() => () => gateway?.setVisibleContact(null), [gateway])

  // A Bot renamed on the gateway since the address was made: its chat moved to the new name, and so did what a window of its own shows.
  const contactId = routeContactId(route)
  const current = contactId && gateway ? gateway.currentId(contactId) : contactId
  const tab = route.kind === 'chat' ? (route.tab ?? (route.screen && { kind: route.screen })) : null
  useEffect(() => {
    if (!gateway || !contactId || current === contactId || !current) return
    navigate(tab ? tabPath(gateway.id, current, tab) : contactPath(gateway.id, current) + location.search, { replace: true })
    // `tab` is the address's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, contactId, current, route, navigate, location.search])
}
