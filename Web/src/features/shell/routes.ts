/**
 * The page's addresses. The Mac keeps the open chat, its side panel and Back and Forward in the
 * window; the web keeps them in the address, so a reload lands on the same chat and the browser's
 * Back and Forward walk through the chats you opened (`ChatHistory` in AppCommands.swift).
 *
 *   /                                   the gateway in use, its last chat
 *   /g/:gatewayId                       a gateway, no chat open (the phone's chat list)
 *   /g/:gatewayId/c/:contactId          a Bot's chat
 *   /g/:gatewayId/c/:contactId/profile  …with its profile open; `/profile/<page>` for a page in it
 *   /g/:gatewayId/c/:contactId/computer …with its computer over the page (`/browser` for its browser)
 *   /g/:gatewayId/r/:roomId             a room
 *   /g/:gatewayId/r/:roomId/info        …with its details open
 *   /g/:gatewayId/routines              every Bot's routines and the Inbox (the Mac's Routines window)
 *   /settings, /settings/:tab           Settings, over the gateway in use
 *
 * A search hit adds `?m=<message id>` to a chat or room, for the chat to scroll to.
 */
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
    }
  | { kind: 'room'; gatewayId: string; roomId: string; contactId: string; info: boolean }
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
    const chat = { kind: 'chat' as const, gatewayId, contactId: id, profile: false, profilePage: '', screen: null }
    if (!rest.length) return chat
    if (rest[0] === 'profile') return { ...chat, profile: true, profilePage: rest.slice(1).join('/') }
    if ((rest[0] === 'computer' || rest[0] === 'browser') && rest.length === 1) return { ...chat, screen: rest[0] }
    return { kind: 'unknown' }
  }
  if (type === 'r') {
    if (rest.length > 1 || (rest.length === 1 && rest[0] !== 'info')) return { kind: 'unknown' }
    return { kind: 'room', gatewayId, roomId: id, contactId: roomContactId(id), info: rest[0] === 'info' }
  }
  return { kind: 'unknown' }
}

/** The gateway the address is about, if any. */
export function routeGatewayId(route: ShellRoute): string | null {
  return route.kind === 'gateway' || route.kind === 'chat' || route.kind === 'room' || route.kind === 'routines' ? route.gatewayId : null
}

/** The chat or room the address opens, as a contact ID (`room:<id>` for a room). */
export function routeContactId(route: ShellRoute): string | null {
  return route.kind === 'chat' || route.kind === 'room' ? route.contactId : null
}

/** Whether the address has the chat's side panel open: a Bot's profile or a room's details. */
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
