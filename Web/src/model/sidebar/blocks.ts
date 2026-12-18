/**
 * Port of HermesKit/Stores/SidebarSections.swift's value types: `ContactSection` and `SidebarBlock`.
 */
import { type Contact, rosterOrder } from '@/model/contact'

/** A named group in the sidebar. */
export interface ContactSection {
  id: string
  name: string
}

export const unassignedBlockId = 'unassigned'
export const pinnedBlockId = 'pinned'

/**
 * One group of sidebar rows in order: the pinned chats, a section, or with no `section` whatever
 * isn't in one.
 */
export interface SidebarBlock {
  /** `pinned`, a section's ID, or `unassigned`. */
  id: string
  section: ContactSection | null
  contacts: Contact[]
  /** The pinned chats, which come first and leave their sections while they're pinned. */
  isPinned: boolean
  /** A chat in it needs you: a folded heading still shows the dot. */
  needsYou: boolean
  unreadCount: number
  /** A chat in it is marked unread, with no count. */
  hasMarkedUnread: boolean
}

function block(section: ContactSection | null, contacts: Contact[], isPinned = false): SidebarBlock {
  return {
    id: isPinned ? pinnedBlockId : (section?.id ?? unassignedBlockId),
    section,
    contacts,
    isPinned,
    needsYou: contacts.some((contact) => contact.activity === 'needsYou'),
    unreadCount: contacts.reduce((sum, contact) => sum + contact.unreadCount, 0),
    hasMarkedUnread: contacts.some((contact) => contact.isMarkedUnread === true)
  }
}

/**
 * The sidebar's groups for `contacts`: the pinned ones if any, each of `sections`, then what's left,
 * including anything filed under a section this device doesn't have. With no sections what isn't
 * pinned is one block, and the sidebar shows no headings. Snoozed chats are in none: the sidebar
 * lists them apart.
 */
export function sidebarBlocks(contacts: Contact[], sections: ContactSection[], pinOrder: string[] = []): SidebarBlock[] {
  const ordered = orderedContacts(
    contacts.filter((contact) => contact.snoozedUntil === undefined),
    pinOrder
  )
  const pinned = ordered.filter((contact) => contact.isPinned)
  const unpinned = ordered.filter((contact) => !contact.isPinned)
  const known = new Set(sections.map((section) => section.id))
  const blocks = pinned.length ? [block(null, pinned, true)] : []
  for (const section of sections) blocks.push(block(section, unpinned.filter((contact) => contact.sectionId === section.id)))
  const rest = unpinned.filter((contact) => contact.sectionId === undefined || !known.has(contact.sectionId))
  if (rest.length || !sections.length) blocks.push(block(null, rest))
  return blocks
}

/**
 * Sidebar order: the pinned chats where they were put, then the rest by their newest message
 * (`rosterOrder`). A pinned chat not in `pinOrder` yet follows those that are.
 */
export function orderedContacts(contacts: Contact[], pinOrder: string[]): Contact[] {
  const place = new Map<string, number>()
  pinOrder.forEach((id, index) => {
    if (!place.has(id)) place.set(id, index)
  })
  return [...contacts].sort((lhs, rhs) => {
    if (lhs.isPinned && rhs.isPinned) {
      const left = place.get(lhs.id)
      const right = place.get(rhs.id)
      if (left !== undefined && right !== undefined && left !== right) return left - right
      if (left !== undefined && right === undefined) return -1
      if (left === undefined && right !== undefined) return 1
    }
    return rosterOrder(lhs, rhs)
  })
}
