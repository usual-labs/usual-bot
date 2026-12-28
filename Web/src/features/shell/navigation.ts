/**
 * Moving around the app by address (`routes.ts`), for every feature: open a chat, its profile, a
 * Bot's computer, Settings. Read where you are with `useShellRoute`; never keep a copy of it.
 *
 * Overlays (Settings, a Bot's computer, the phone's profile) remember where they were opened from,
 * so closing one goes Back when it can and doesn't leave a stray history entry when it can't (a
 * reload, or an address typed in).
 */
import { useMemo, useSyncExternalStore } from 'react'
import { type Location, type NavigateFunction, useLocation, useNavigate } from 'react-router'
import {
  chatPath,
  contactPath,
  gatewayPath,
  messageJump,
  parseRoute,
  roomPath,
  routeContactId,
  routeGatewayId,
  routinesPath,
  routeHasPanel,
  type ScreenKind,
  type ShellRoute,
  settingsPath
} from '@/features/shell/routes'
import { openInMain, openInOwnWindow, staysInOwnWindow } from '@/features/shell/ownWindows'
import { isDesktop } from '@/lib/desktop'
import { isOwnWindow } from '@/lib/ownWindow'
import { useApp } from '@/model/react'

/** Narrower than this the page is laid out as the iPhone app: the list, then the chat on its own. */
export const phoneBreakpoint = 700

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', listener)
      return () => media.removeEventListener('change', listener)
    },
    () => window.matchMedia(query).matches,
    () => false
  )
}

/** A chat's own window is as narrow as a phone's page, and laid out as the wide one (styles.css's `phone:` leaves it out too). */
export function useIsPhone(): boolean {
  return useMediaQuery(`(max-width: ${phoneBreakpoint - 0.02}px)`) && !isOwnWindow()
}

export function useReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)')
}

/** Where the page is, from its address. `messageId` is a search hit to scroll to (`?m=`). */
export function useShellRoute(): ShellRoute & { messageId: string | null } {
  const location = useLocation()
  return useMemo(() => ({ ...parseRoute(location.pathname), messageId: messageJump(location.search) }), [location.pathname, location.search])
}

interface OverlayState {
  /** The address the overlay was opened from, to go Back to. */
  from?: string
  /** A phone's Settings page pushed over Settings' list: one more step back to leave Settings. */
  fromList?: boolean
}

function here(location: Location): string {
  return location.pathname + location.search
}

/** Back to where an overlay was opened from, or to `fallback` in its place when it wasn't opened here. */
function leave(navigate: NavigateFunction, location: Location, fallback: string) {
  const state = location.state as OverlayState | null
  if (state?.from && window.history.length > 1) navigate(-1)
  else navigate(fallback, { replace: true })
}

export interface ShellNavigation {
  openGateway(gatewayId: string): void
  /** A Bot's chat or a room. On a wide page the side panel stays open from chat to chat, as on the Mac. */
  openContact(contactId: string, options?: { gatewayId?: string; panel?: boolean; messageId?: string | number; replace?: boolean }): void
  /** An address of this page's: a chat a link names. */
  openPath(path: string): void
  /** The phone's back button: the chat list. */
  closeChat(): void
  /** The open chat's profile, or the open room's details: ⌃⌘I and the name at the top. */
  toggleDetails(): void
  /** A page of the open chat's profile (`''` for its first), for the profile's own links. */
  openProfile(page?: string): void
  closeDetails(): void
  /** A Bot's computer or browser: over the page, or in Usual Bot Desktop in a window beside it. */
  openScreen(kind: ScreenKind): void
  closeScreen(): void
  /** Settings, at `tab`. Switching tabs replaces the address, so Back leaves Settings. */
  openSettings(tab?: string | null): void
  closeSettings(): void
  /** Every Bot's routines and the Inbox, a page of its own. */
  openRoutines(): void
  closeRoutines(): void
  /** Takes the search hit (`?m=`) off the address once the chat scrolled to it. */
  clearMessageJump(): void
}

export function useShellNavigation(): ShellNavigation {
  const navigate = useNavigate()
  const location = useLocation()
  const app = useApp()
  const isPhone = useIsPhone()
  const activeId = app.active?.id ?? null

  return useMemo(() => {
    const route = parseRoute(location.pathname)
    const go = (path: string, replace = false, state?: OverlayState) => {
      if (path === here(location)) return
      if (isOwnWindow() && !staysInOwnWindow(path, here(location))) return openInMain(path)
      navigate(path, { replace, state })
    }
    const openChat = route.kind === 'chat' || route.kind === 'room' ? route : null
    return {
      openGateway: (gatewayId) => go(gatewayPath(gatewayId)),
      openContact: (contactId, options = {}) => {
        const gatewayId = options.gatewayId ?? activeId
        if (!gatewayId) return
        // The Mac keeps the profile open from chat to chat; iPhone's pushed one doesn't follow. From
        // the address as it is now: a click just after the panel closed comes before this re-renders.
        const panel = options.panel ?? (!isPhone && routeHasPanel(parseRoute(window.location.pathname)))
        go(contactPath(gatewayId, contactId, { panel, messageId: options.messageId }), options.replace)
      },
      openPath: (path) => go(path),
      closeChat: () => {
        const gatewayId = openChat?.gatewayId ?? activeId
        if (gatewayId) go(gatewayPath(gatewayId))
      },
      toggleDetails: () => {
        if (!openChat) return
        const shown = routeHasPanel(route)
        if (shown) return leaveDetails()
        // A wide page's panel isn't a place of its own: it's kept in the address for a reload, not
        // in the history. On a phone the profile is pushed over the chat, and Back closes it.
        go(contactPath(openChat.gatewayId, openChat.contactId, { panel: true }), !isPhone, isPhone ? { from: here(location) } : undefined)
      },
      openProfile: (page = '') => {
        if (route.kind !== 'chat') return
        go(chatPath(route.gatewayId, route.contactId, { profile: page || true }), route.profile, route.profile ? (location.state as OverlayState) : { from: here(location) })
      },
      closeDetails: () => leaveDetails(),
      openScreen: (kind) => {
        if (route.kind !== 'chat') return
        const path = chatPath(route.gatewayId, route.contactId, { screen: kind })
        // A window of its own, as the Mac's; one that's open comes forward.
        if (isDesktop) return openInOwnWindow(path)
        go(path, false, { from: here(location) })
      },
      closeScreen: () => {
        if (route.kind === 'chat' && route.screen) leave(navigate, location, chatPath(route.gatewayId, route.contactId))
      },
      openSettings: (tab = null) => {
        if (route.kind === 'settings') go(settingsPath(tab), true, location.state as OverlayState)
        else go(settingsPath(tab), false, { from: here(location) })
      },
      closeSettings: () => {
        if (route.kind !== 'settings') return
        const state = location.state as OverlayState | null
        const chats = lastChatPath(app) ?? '/'
        // Settings can switch gateway: going back to the other one's page would switch again.
        const from = state?.from ? routeGatewayId(parseRoute(state.from.split('?')[0]!)) : null
        if (from !== null && from !== app.active?.id) navigate(chats, { replace: true })
        else if (state?.from && state.fromList && window.history.length > 2) navigate(-2)
        else leave(navigate, location, chats)
      },
      openRoutines: () => {
        if (activeId && route.kind !== 'routines') go(routinesPath(activeId), false, { from: here(location) })
      },
      closeRoutines: () => {
        if (route.kind === 'routines') leave(navigate, location, isPhone ? gatewayPath(route.gatewayId) : (lastChatPath(app) ?? gatewayPath(route.gatewayId)))
      },
      clearMessageJump: () => {
        if (messageJump(location.search) !== null) navigate(location.pathname, { replace: true, state: location.state })
      }
    } satisfies ShellNavigation

    function leaveDetails() {
      if (!openChat || !routeHasPanel(route)) return
      const plain = contactPath(openChat.gatewayId, openChat.contactId)
      // On a phone the profile was pushed over the chat; on a wide page it's a panel beside it.
      if (isPhone) leave(navigate, location, plain)
      else navigate(plain, { replace: true })
    }
  }, [navigate, location, activeId, isPhone, app])
}

/** The gateway in use's last chat, as an address. */
export function lastChatPath(app: { active: { id: string; lastChat: string | null } | null }): string | null {
  const active = app.active
  if (!active) return null
  return active.lastChat ? contactPath(active.id, active.lastChat) : gatewayPath(active.id)
}

/** The contact the address opens, if any. */
export function useRouteContactId(): string | null {
  return routeContactId(useShellRoute())
}

export { chatPath, contactPath, gatewayPath, roomPath, routinesPath, settingsPath }
