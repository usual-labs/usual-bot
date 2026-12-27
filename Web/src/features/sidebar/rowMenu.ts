/**
 * Port of `ContactList.rowMenu` (UsualUI/Contacts/ContactList.swift) and ReadMarking.swift: a chat's
 * menu in the sidebar, on right-click, touch and hold, and its ⋯ button.
 *
 * Mark as Read or Unread (a room only Mark as Read, and only in this browser: rooms have no read
 * time in Hermes), its Notifications, then Snooze, pin and where to file it, then Pause and Hide
 * Bot. A snoozed chat offers Bring Back Now in place of pinning and filing: it comes back first.
 * Features add their own items with `registerRowMenu`: Bot editing its Rename…, Change Picture…
 * and Delete Bot…; rooms their Rename Room… and Delete Room….
 */
import { ArrowLeft, ArrowRight, EyeOff, Folder, FolderMinus, FolderPlus, Mail, MailOpen, Moon, Pin, PinOff, Sunrise } from 'lucide-react'
import { announce } from '@/components/announce'
import { type MenuEntry, separator } from '@/components/menu'
import { describeError } from '@/gateway/errors'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { hideBot } from '@/features/sidebar/botActions'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { pauseMenuEntries } from '@/features/pause/Pausing'
import { snoozeLengths, snoozeEnd, snoozesOf } from '@/model/sidebar/snoozes'
import { snoozeChoice, snoozedUntilWords } from '@/model/sidebar/snoozeWording'
import { markRoomRead } from '@/model/sidebar/unread'
import { isDesktop } from '@/lib/desktop'

export interface RowMenuContext {
  gateway: GatewayModel
  contact: Contact
  /** The pinned chats in tile order when it's a tile's menu, for Move Left and Move Right. The rail and a search list them as rows and leave that out. */
  pinned: string[]
  /** Files the chat under a new section and starts naming it. */
  newSection: (contact: Contact) => void
  /** A change that failed, in words, for a toast. */
  failed: (problem: string) => void
  /** The chat's Bot went from the sidebar (hidden or deleted): close its chat if it's open. */
  removed: (contact: Contact) => void
}

export type RowMenuProvider = (context: RowMenuContext) => MenuEntry[]

const providers: RowMenuProvider[] = []
const leading: RowMenuProvider[] = []

/** Adds items to every chat's menu, after the sidebar's own (before them with `first`). Call it once, when your module loads. */
export function registerRowMenu(provider: RowMenuProvider, options: { first?: boolean } = {}) {
  if (options.first) leading.push(provider)
  else providers.push(provider)
}

export function rowMenuEntries(context: RowMenuContext): MenuEntry[] {
  const { gateway, contact } = context
  const entries: MenuEntry[] = leading.flatMap((provider) => {
    const added = provider(context)
    return added.length ? [...added, separator] : []
  })
  if (contact.kind === 'agent') {
    entries.push(
      hasUnread(contact)
        ? { kind: 'item', label: 'Mark as Read', icon: MailOpen, onSelect: () => gateway.markRead(contact) }
        : {
            kind: 'item',
            label: 'Mark as Unread',
            icon: Mail,
            onSelect: () => {
              gateway.markUnread(contact)
              announce('Marked as unread')
            }
          }
    )
  } else if (hasUnread(contact)) {
    entries.push({ kind: 'item', label: 'Mark as Read', icon: MailOpen, onSelect: () => markRoomRead(gateway, contact.id) })
  }
  // Bot Chats and rooms alike: a room's members can be just as chatty.
  entries.push(...alertMenuEntries(gateway, contact), separator)
  if (contact.snoozedUntil !== undefined) entries.push(...snoozeEntries(context))
  else {
    entries.push(...pinEntries(context))
    if (!contact.isPinned) entries.push(...snoozeEntries(context))
  }
  if (contact.kind === 'agent') {
    const unavailable = gateway.botEditingUnavailable
    entries.push(separator, ...pauseMenuEntries(gateway, contact), separator, {
      kind: 'item',
      label: 'Hide Bot',
      icon: EyeOff,
      disabled: unavailable !== null,
      onSelect: () => {
        hideBot(gateway, contact).then(
          () => context.removed(contact),
          (error: unknown) => context.failed(describeError(error))
        )
      }
    })
    if (unavailable) entries.push({ kind: 'note', label: unavailable })
  }
  for (const provider of providers) {
    try {
      const added = provider(context)
      if (added.length) entries.push(separator, ...added)
    } catch (error) {
      console.error('[usual-bot] A sidebar menu item failed', error)
    }
  }
  return entries
}

/** Snooze's choices, or Bring Back Now for a snoozed chat. A pinned chat is kept in view on purpose, so it has neither. Snoozes stay in this browser. */
function snoozeEntries({ gateway, contact }: RowMenuContext): MenuEntry[] {
  const snoozes = snoozesOf(gateway)
  if (contact.snoozedUntil !== undefined) {
    return [
      {
        kind: 'item',
        label: 'Bring Back Now',
        icon: Sunrise,
        onSelect: () => {
          snoozes.wake(contact.id)
          announce(`${contact.name} is back`)
        }
      }
    ]
  }
  return [
    {
      kind: 'sub',
      label: 'Snooze',
      icon: Moon,
      entries: [
        ...snoozeLengths.map(
          (length): MenuEntry => ({
            kind: 'item',
            label: snoozeChoice(length),
            onSelect: () => {
              snoozes.snooze(contact.id, length)
              announce(`${contact.name} snoozed ${snoozedUntilWords(snoozeEnd(length, Date.now()))}`)
            }
          })
        ),
        separator,
        { kind: 'note', label: isDesktop ? 'Snoozes stay on this Mac' : 'Snoozes stay in this browser' }
      ]
    }
  ]
}

/** Pin a chat, and where to file it. A pinned chat shows in no section, so it's filed again once it's unpinned. */
function pinEntries({ gateway, contact, pinned, newSection }: RowMenuContext): MenuEntry[] {
  const sections = gateway.sections
  if (contact.isPinned) {
    const entries: MenuEntry[] = [{ kind: 'item', label: 'Unpin', icon: PinOff, onSelect: () => sections.setPinned(false, contact) }]
    const index = pinned.indexOf(contact.id)
    if (pinned.length > 1 && index >= 0) {
      entries.push(
        { kind: 'item', label: 'Move Left', icon: ArrowLeft, disabled: index === 0, onSelect: () => sections.movePinned(contact.id, pinned[index - 1], pinned) },
        {
          kind: 'item',
          label: 'Move Right',
          icon: ArrowRight,
          disabled: index === pinned.length - 1,
          onSelect: () => sections.movePinned(contact.id, pinned[index + 1], pinned)
        }
      )
    }
    return entries
  }
  const entries: MenuEntry[] = [{ kind: 'item', label: 'Pin', icon: Pin, onSelect: () => sections.setPinned(true, contact) }]
  if (!sections.sections.length) {
    entries.push({ kind: 'item', label: 'Move to New Section', icon: FolderPlus, onSelect: () => newSection(contact) })
    return entries
  }
  entries.push({
    kind: 'sub',
    label: 'Move to Section',
    icon: Folder,
    entries: [
      ...sections.sections
        .filter((section) => section.id !== contact.sectionId)
        .map((section): MenuEntry => ({ kind: 'item', label: section.name, onSelect: () => sections.move(contact, section) })),
      separator,
      { kind: 'item', label: 'New Section', icon: FolderPlus, onSelect: () => newSection(contact) }
    ]
  })
  if (sections.sections.some((section) => section.id === contact.sectionId)) {
    entries.push({ kind: 'item', label: 'Remove from Section', icon: FolderMinus, onSelect: () => sections.move(contact, null) })
  }
  return entries
}
