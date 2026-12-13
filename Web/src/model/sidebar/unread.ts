/**
 * Port of UsualUI/Contacts/SidebarUnread.swift (`UnreadFilter`, `UnreadJump`), ReadMarking.swift's
 * Mark All as Read and HermesKit/Stores/AppModel+ReadState.swift's `markAllRead`.
 *
 * The sidebar's Unread filter keeps chats with something unread or waiting on you; the chat open
 * stays listed, so reading it doesn't pull it out from under you. The filter is kept per browser,
 * as the Mac keeps it per device.
 */
import { local } from '@/lib/storage'
import { announce } from '@/components/announce'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable, useModel } from '@/model/observable'

export const unreadOnlyKey = 'sidebarUnreadOnly'

/** Whether the filter keeps `contact`. */
export function unreadFilterShows(contact: Contact, selected: string | null): boolean {
  return hasUnread(contact) || contact.activity === 'needsYou' || contact.id === selected
}

/** The Unread filter's switch, in this browser. */
export class UnreadOnly extends Observable {
  get on(): boolean {
    return local.get(unreadOnlyKey) === '1'
  }

  set(on: boolean) {
    if (on === this.on) return
    local.set(unreadOnlyKey, on ? '1' : null)
    this.changed()
  }

  toggle() {
    this.set(!this.on)
  }
}

export const unreadOnly = new UnreadOnly()

export function useUnreadOnly(): UnreadOnly {
  return useModel(unreadOnly)
}

/**
 * Where the unread pill takes you: the unread rows out of sight, and the nearest of them below, or
 * if none is below, the nearest above.
 */
export interface UnreadJump {
  count: number
  target: string
  isBelow: boolean
}

/** `rows` in order, of which those in `visible` are on screen. `null` with nothing to show, or before any row has said it's on screen. */
export function findUnreadJump(rows: Contact[], visible: Set<string>): UnreadJump | null {
  const shown = rows.flatMap((row, index) => (visible.has(row.id) ? [index] : []))
  if (!shown.length) return null
  const first = shown[0]
  const last = shown[shown.length - 1]
  const hidden = rows.flatMap((row, index) => (!visible.has(row.id) && hasUnread(row) ? [index] : []))
  if (!hidden.length) return null
  const below = hidden.find((index) => index > last)
  if (below !== undefined) return { count: hidden.length, target: rows[below].id, isBelow: true }
  const above = [...hidden].reverse().find((index) => index < first)
  if (above === undefined) return null
  return { count: hidden.length, target: rows[above].id, isBelow: false }
}

/** "2 unread chats below". */
export function unreadJumpSpeech(jump: UnreadJump): string {
  const chats = jump.count === 1 ? '1 unread chat' : `${jump.count} unread chats`
  return `${chats} ${jump.isBelow ? 'below' : 'above'}`
}

/** Every chat and room with something unread, snoozed ones included. */
export function unreadChats(model: GatewayModel): Contact[] {
  return model.sidebarContacts.filter(hasUnread)
}

/**
 * Mark All as Read: every chat and room, snoozed ones included. A room has no read time in Hermes,
 * so Mark as Read clears this browser's count (`RoomThread.markRead` where it has one).
 */
export function markAllRead(model: GatewayModel) {
  const chats = unreadChats(model)
  for (const contact of chats) {
    if (contact.kind === 'agent') model.markRead(contact)
    else markRoomRead(model, contact.id)
  }
  if (chats.length) announce(chats.length === 1 ? '1 chat marked as read' : `${chats.length} chats marked as read`)
}

/** A room's Mark as Read: what it has stops counting as unread in this browser. */
export function markRoomRead(model: GatewayModel, id: string) {
  model.room(id)?.markViewed()
  model.events.emit('alertsCleared', id)
}

/**
 * The chat on screen picked again, in the sidebar or from its tile: for one marked unread, that's
 * opening it, as in Messages (ChatThread+ReadState.swift's `openedAgain`). Otherwise nothing.
 */
export function openedAgain(model: GatewayModel, id: string) {
  const thread = model.existingThread(id)
  if (thread?.isMarkedUnread) thread.opened()
}
