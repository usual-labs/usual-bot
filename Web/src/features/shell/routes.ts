/**
 * The page's addresses. The open chat is in the address, so a reload lands on it and Back and Forward walk
 * through the chats you opened. Its side pane isn't: `Panes` keeps it with the chat. An address that names a
 * tab opens it there and becomes the chat's (`Shell.tsx`); a phone and a window of its own stay at it.
 *
 *   /                                   the gateway in use, its last chat
 *   /g/:gatewayId                       a gateway, no chat open (the phone's chat list)
 *   /g/:gatewayId/c/:contactId          a Bot's chat
 *   /g/:gatewayId/c/:contactId/profile  …with its profile open; `/profile/<page>` for a page in it
 *   /g/:gatewayId/c/:contactId/computer …with its computer (`/browser` for its browser)
 *   /g/:gatewayId/c/:contactId/tab/:key …with any other tab of its side pane (`tabKey`)
 *   /g/:gatewayId/r/:roomId             a room
 *   /g/:gatewayId/r/:roomId/info        …with its details open; `/tab/:key` for a file of its
 *   /g/:gatewayId/routines              every Bot's routines and the Inbox (the Mac's Routines window)
 *   /settings, /settings/:tab           Settings, over the gateway in use
 *
 * A search hit adds `?m=<message id>` to a chat or room, for the chat to scroll to.
 */
import { type PaneTab, tabKey, tabOfKey } from '@/model/pane/tabs'
import { roomContactId, roomIdOf } from '@/model/rooms/room'

export type ScreenKind = 'computer' | 'browser'

export type ShellRoute =
  | { kind: 'home' }
  | { kind: 'gateway'; gatewayId: string }
  | {
      kind: 'chat'
      gatewayId: string
      contactId: string
      /** The profile is open; `profilePage` is the page in it (`''` for its first). */
      profile: boolean
      profilePage: string
      screen: ScreenKind | null
      tab: PaneTab | null
    }
  | { kind: 'room'; gatewayId: string; roomId: string; contactId: string; info: boolean; tab: PaneTab | null }
  | { kind: 'routines'; gatewayId: string }
  | { kind: 'settings'; tab: string | null }
  | { kind: 'unknown' }

const segment = (value: string) => encodeURIComponent(value)

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function parseRoute(pathname: string): ShellRoute {
  const parts = pathname.split('/').filter(Boolean).map(decode)
  if (!parts.length) return { kind: 'home' }
  if (parts[0] === 'settings') return parts.length <= 2 ? { kind: 'settings', tab: parts[1] ?? null } : { kind: 'unknown' }
  if (parts[0] !== 'g' || !parts[1]) return { kind: 'unknown' }
  const gatewayId = parts[1]
  if (parts.length === 2) return { kind: 'gateway', gatewayId }
  if (parts[2] === 'routines') return parts.length === 3 ? { kind: 'routines', gatewayId } : { kind: 'unknown' }
  const [, , type, id, ...rest] = parts
  if (!id) return { kind: 'unknown' }
  if (type === 'c') {
    const chat = { kind: 'chat' as const, gatewayId, contactId: id, profile: false, profilePage: '', screen: null, tab: null }
    if (!rest.length) return chat
    if (rest[0] === 'profile') return { ...chat, profile: true, profilePage: rest.slice(1).join('/') }
    if ((rest[0] === 'computer' || rest[0] === 'browser') && rest.length === 1) return { ...chat, screen: rest[0] }
    const tab = tabAt(rest)
    return tab && tab.kind !== 'roomFile' ? { ...chat, tab } : { kind: 'unknown' }
  }
  if (type === 'r') {
    const room = { kind: 'room' as const, gatewayId, roomId: id, contactId: roomContactId(id), info: false, tab: null }
    if (!rest.length) return room
    if (rest[0] === 'info' && rest.length === 1) return { ...room, info: true }
    const tab = tabAt(rest)
    return tab && roomTabs.includes(tab.kind) ? { ...room, tab } : { kind: 'unknown' }
  }
  return { kind: 'unknown' }
}

/** A room has no computer, browser or shell: you'd have to pick whose. */
const roomTabs: readonly string[] = ['space', 'profile', 'file', 'roomFile'] satisfies PaneTab['kind'][]

function tabAt(rest: string[]): PaneTab | null {
  return rest[0] === 'tab' && rest.length === 2 ? tabOfKey(rest[1]) : null
}

/** The side pane's tab an address names, a Bot's profile and screens and a room's details among them. */
export function routeTab(route: ShellRoute): PaneTab | null {
  if (route.kind === 'chat') return route.tab ?? (route.screen ? { kind: route.screen } : route.profile ? { kind: 'profile', page: route.profilePage } : null)
  if (route.kind === 'room') return route.tab ?? (route.info ? { kind: 'profile', page: '' } : null)
  return null
}

/** The gateway the address is about, if any. */
export function routeGatewayId(route: ShellRoute): string | null {
  return route.kind === 'gateway' || route.kind === 'chat' || route.kind === 'room' || route.kind === 'routines' ? route.gatewayId : null
}

/** The chat or room the address opens, as a contact ID (`room:<id>` for a room). */
export function routeContactId(route: ShellRoute): string | null {
  return route.kind === 'chat' || route.kind === 'room' ? route.contactId : null
}

/** Whether the address has a Bot's profile or a room's details open: a phone's page over the chat. */
export function routeHasPanel(route: ShellRoute): boolean {
  return (route.kind === 'chat' && route.profile) || (route.kind === 'room' && route.info)
}

export function gatewayPath(gatewayId: string): string {
  return `/g/${segment(gatewayId)}`
}

export function chatPath(gatewayId: string, contactId: string, options: { profile?: boolean | string; screen?: ScreenKind } = {}): string {
  const base = `${gatewayPath(gatewayId)}/c/${segment(contactId)}`
  if (options.screen) return `${base}/${options.screen}`
  if (options.profile === undefined || options.profile === false) return base
  const page = typeof options.profile === 'string' ? options.profile.replace(/^\/+|\/+$/g, '') : ''
  return page ? `${base}/profile/${page.split('/').map(segment).join('/')}` : `${base}/profile`
}

export function roomPath(gatewayId: string, roomId: string, options: { info?: boolean } = {}): string {
  return `${gatewayPath(gatewayId)}/r/${segment(roomId)}${options.info ? '/info' : ''}`
}

/** A Bot's chat or a room, by contact ID; `panel` opens its profile or details. */
export function contactPath(gatewayId: string, contactId: string, options: { panel?: boolean; messageId?: string | number } = {}): string {
  const roomId = roomIdOf(contactId)
  const path = roomId ? roomPath(gatewayId, roomId, { info: options.panel }) : chatPath(gatewayId, contactId, { profile: options.panel })
  return options.messageId === undefined ? path : `${path}?m=${encodeURIComponent(String(options.messageId))}`
}

/** A tab of a chat's side pane, for a window of its own and back. */
export function tabPath(gatewayId: string, contactId: string, tab: PaneTab): string {
  if (tab.kind === 'computer' || tab.kind === 'browser') return chatPath(gatewayId, contactId, { screen: tab.kind })
  return `${contactPath(gatewayId, contactId)}/tab/${segment(tabKey(tab))}`
}

/** Every Bot's routines; `show` opens the Inbox rather than what was last chosen. */
export function routinesPath(gatewayId: string, show?: 'inbox'): string {
  return `${gatewayPath(gatewayId)}/routines${show ? `?show=${show}` : ''}`
}

export function settingsPath(tab?: string | null): string {
  return tab ? `/settings/${segment(tab)}` : '/settings'
}

/** The message a search chose, from `?m=`. */
export function messageJump(search: string): string | null {
  const value = new URLSearchParams(search).get('m')
  return value && value.trim() ? value : null
}
