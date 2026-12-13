/**
 * Port of HermesKit/Domain/Contact.swift.
 *
 * One entry in the sidebar: a Hermes profile (a Bot) or a hosted room (a group chat). Contacts are
 * plain objects, changed by copying (`{ ...contact, name }`), so they go into IndexedDB as they are.
 * Dates are milliseconds since 1970.
 */

/** What the contact needs from the user right now; drives the sidebar's dot. */
export type Activity = 'idle' | 'working' | 'needsYou'

export interface AgentDetails {
  /** The Hermes profile name, e.g. `default` or `job-scout`. */
  profile: string
  description?: string
  model?: string
  provider?: string
  skillCount?: number
}

/** A Bot's own picture (uploaded or generated in the official app) as the roster reports it. */
export interface ContactPicture {
  /**
   * The revision of the Bot's Bot Mode settings. The official app saves them with every new
   * picture, so a new revision means the picture may have changed. `-1`: just saved here.
   */
  revision: number
  /** The official app marked it a photo, so even a 160 px PNG is the user's picture and not a still of its drawn face. */
  isPhoto: boolean
}

export interface Contact {
  /** A Bot's profile name, or `room:<room_id>` for a room (`roomContactId`). */
  id: string
  name: string
  kind: 'agent' | 'room'
  /** A room's member Bots, by profile, in the order the gateway reports them. Empty for a Bot. */
  memberIds: string[]
  /** Hex colour such as `#6E7BFF` from `ui_meta['hermes-bots'].color`; absent, the app picks one from the ID. */
  tint?: string
  preview?: string
  lastActive?: number
  unreadCount: number
  /** Marked unread, with no count (`ChatThread.isMarkedUnread`). Not kept with the roster: the chat keeps it. */
  isMarkedUnread?: boolean
  activity: Activity
  isPinned: boolean
  /** The stored ID of the Bot's "Bot Chat" session, when the gateway reported one. */
  chatId?: string
  /** What the profile panel shows about a Bot; absent for rooms. */
  details?: AgentDetails
  /**
   * The Bot's own picture on the gateway, or absent when it has none and the app draws one of its
   * own characters. `BotPictures` holds the image itself.
   */
  picture?: ContactPicture
  /**
   * Between replies, the commands a Bot left running in its chat, as the Advanced view names them
   * (`processesSummary`); the Simple view says only that it's working in the background. Absent
   * when nothing runs, a reply is running, or the row has something unread to show.
   */
  backgroundWork?: string
  /** The sidebar section this contact is filed under. A Bot's comes from the gateway; a room's from our server (`SidebarSections`). */
  sectionId?: string
  /** The section's name as last saved on the Bot, for rebuilding it on another device. */
  sectionName?: string
  /** Snoozed in this browser until then (`ChatSnoozes`): out of the sidebar's sections. Not kept with the roster, and absent while the chat needs you. */
  snoozedUntil?: number
  /** When a snooze ended, which puts the chat at the top until something newer comes. */
  returnedAt?: number
  /** Paused since then (`BotPauses`). Not kept with the roster. */
  pausedSince?: number
}

/** A contact with the defaults the Swift initializer gives. */
export function makeContact(fields: Partial<Contact> & Pick<Contact, 'id' | 'name'>): Contact {
  return { kind: 'agent', memberIds: [], unreadCount: 0, activity: 'idle', isPinned: false, ...fields }
}

/** The profile name behind a Bot: what every call about it carries. */
export function profileOf(contact: Contact): string {
  return contact.details?.profile ?? contact.id
}

/** Where it sorts by time: its newest message, or coming back from a snooze if that's later. */
export function orderDate(contact: Pick<Contact, 'lastActive' | 'returnedAt'>): number | undefined {
  const { lastActive, returnedAt } = contact
  if (lastActive !== undefined && returnedAt !== undefined) return Math.max(lastActive, returnedAt)
  return lastActive ?? returnedAt
}

/** Something unread: replies, or a mark. */
export function hasUnread(contact: Contact): boolean {
  return contact.unreadCount > 0 || contact.isMarkedUnread === true
}

/** The gateway's main profile, `default`, which shows as Hermes. It can't be deleted, and without a picture of its own it wears the app icon. */
export function isMainBot(contact: Contact): boolean {
  return contact.kind === 'agent' && profileOf(contact) === 'default'
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Swift's `localizedStandardCompare`, as a sort comparator. */
export function standardCompare(left: string, right: string): number {
  return collator.compare(left, right)
}

/**
 * Pinned first, then most recently active (or back from a snooze), then by name. Contacts that have never been active sort
 * after those that have. The sidebar puts its pinned chats in the order you gave them
 * (`orderedContacts`). A comparator: negative when `lhs` goes first.
 */
export function rosterOrder(lhs: Contact, rhs: Contact): number {
  if (lhs.isPinned !== rhs.isPinned) return lhs.isPinned ? -1 : 1
  const left = orderDate(lhs)
  const right = orderDate(rhs)
  if (left !== undefined && right !== undefined && left !== right) return right - left
  if (left !== undefined && right === undefined) return -1
  if (left === undefined && right !== undefined) return 1
  return standardCompare(lhs.name, rhs.name)
}
