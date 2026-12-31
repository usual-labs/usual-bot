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
  routeGatewayId,
  routinesPath,
  routeHasPanel,
  type ScreenKind,
  type ShellRoute,
  settingsPath,
  tabPath
} from '@/features/shell/routes'
import { openInMain, openInOwnWindow, staysInOwnWindow } from '@/features/shell/ownWindows'
import { isOwnWindow } from '@/lib/ownWindow'
import { panesOf } from '@/model/pane/panes'
import type { PaneTab } from '@/model/pane/tabs'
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
  /** A Bot's chat or a room, its side pane as you left it. */
  openContact(contactId: string, options?: { gatewayId?: string; messageId?: string | number; replace?: boolean }): void
  /** An address of this page's: a chat a link names. */
  openPath(path: string): void
  /** The phone's back button: the chat list. */
  closeChat(): void
  /**
   * A tab of the open chat's side pane; from a chat's own window, in a window of its own. The phone's layout
   * has no pane: what it can show has a page there.
   */
  openTab(tab: PaneTab): void
  /** The open chat's profile, or the open room's details: ⌘I and the name at the top. */
  toggleDetails(): void
  /** A page of the open chat's profile (`''` for its first), for the profile's own links. */
  openProfile(page?: string): void
  /** The phone's page of them. */
  closeDetails(): void
  /** A Bot's computer or browser: a tab, or from the phone's layout a window of its own. */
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
    /** The pane beside the open chat; a window of its own and the phone's layout have none. */
    const panes = openChat && !isPhone && !isOwnWindow() && app.active?.id === openChat.gatewayId ? panesOf(app.active) : null
    const openTab = (tab: PaneTab) => {
      if (!openChat) return
      if (panes) panes.open(openChat.contactId, tab)
      // The phone's layout has no page for what a Bot made.
      else if (isOwnWindow() || tab.kind === 'artifact' || tab.kind === 'widget') openInOwnWindow(tabPath(openChat.gatewayId, openChat.contactId, tab))
    }
    return {
      openGateway: (gatewayId) => go(gatewayPath(gatewayId)),
      openContact: (contactId, options = {}) => {
        const gatewayId = options.gatewayId ?? activeId
        if (!gatewayId) return
        go(contactPath(gatewayId, contactId, { messageId: options.messageId }), options.replace)
      },
      openPath: (path) => go(path),
      closeChat: () => {
        const gatewayId = openChat?.gatewayId ?? activeId
        if (gatewayId) go(gatewayPath(gatewayId))
      },
      openTab,
      toggleDetails: () => {
        if (!openChat) return
        if (panes) {
          if (panes.shows(openChat.contactId, 'profile')) return panes.setOpen(openChat.contactId, false)
          return openTab(panes.of(openChat.contactId).tabs.find((tab) => tab.kind === 'profile') ?? { kind: 'profile', page: '' })
        }
        if (routeHasPanel(route)) return leaveDetails()
        // On a phone it's pushed over the chat, and Back closes it.
        go(contactPath(openChat.gatewayId, openChat.contactId, { panel: true }), false, { from: here(location) })
      },
      openProfile: (page = '') => {
        if (route.kind !== 'chat') return
        if (panes) return openTab({ kind: 'profile', page })
        go(chatPath(route.gatewayId, route.contactId, { profile: page || true }), route.profile, route.profile ? (location.state as OverlayState) : { from: here(location) })
      },
      closeDetails: () => leaveDetails(),
      openScreen: (kind) => {
        if (route.kind !== 'chat') return
        if (panes) return openTab({ kind })
        // A window of its own; one that's open comes forward.
        openInOwnWindow(chatPath(route.gatewayId, route.contactId, { screen: kind }))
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
      leave(navigate, location, contactPath(openChat.gatewayId, openChat.contactId))
    }
  }, [navigate, location, activeId, isPhone, app])
}

/** The gateway in use's last chat, as an address. */
export function lastChatPath(app: { active: { id: string; lastChat: string | null } | null }): string | null {
  const active = app.active
  if (!active) return null
  return active.lastChat ? contactPath(active.id, active.lastChat) : gatewayPath(active.id)
}

export { chatPath, contactPath, gatewayPath, roomPath, routinesPath, settingsPath, tabPath }
