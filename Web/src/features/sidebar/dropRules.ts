/**
 * Port of UsualUI/Contacts/SidebarDrag.swift's `SidebarDropTarget` and `SidebarDropRules`, and
 * `ContactList.drop`.
 *
 * What a chat dropped on the sidebar does. On a pinned chat it takes that one's place, pinned if it
 * wasn't. On the pinned chats' empty space it's pinned last. On a section it leaves the pinned
 * chats and is filed there; with no sections, it only leaves the pinned chats.
 */
import type { Contact } from '@/model/contact'
import { pinnedBlockId, type SidebarBlock } from '@/model/sidebar/blocks'
import type { SidebarSections } from '@/model/sidebar/SidebarSections'

export type DropTarget = { kind: 'block'; id: string } | { kind: 'pin'; id: string }

/** What dnd-kit says the pointer is over: a pinned chat's place, or a block. */
export type Over = { kind: 'pin'; id: string } | { kind: 'block'; id: string }

export function dropTarget(contact: Contact, over: Over | null, blocks: SidebarBlock[], isGrouped: boolean): DropTarget | null {
  if (!over) return null
  const pinned = blocks.find((block) => block.isPinned)?.contacts.map((item) => item.id) ?? []
  if (over.kind === 'pin' && pinned.includes(over.id)) return over.id === contact.id ? null : { kind: 'pin', id: over.id }
  const blockId = over.kind === 'block' ? over.id : null
  const block = blocks.find((item) => item.id === blockId)
  if (!block) return null
  if (block.isPinned) return contact.isPinned ? null : { kind: 'block', id: block.id }
  return isGrouped || contact.isPinned ? { kind: 'block', id: block.id } : null
}

export function sameTarget(a: DropTarget | null, b: DropTarget | null): boolean {
  return a?.kind === b?.kind && a?.id === b?.id
}

/** Does what `dropTarget` said dropping `contact` on `target` would. */
export function drop(sections: SidebarSections, contact: Contact, target: DropTarget, blocks: SidebarBlock[], isGrouped: boolean) {
  const pinned = blocks.find((block) => block.isPinned)?.contacts.map((item) => item.id) ?? []
  if (target.kind === 'pin') {
    if (contact.isPinned) sections.movePinned(contact.id, target.id, pinned)
    else sections.setPinned(true, contact, target.id)
    return
  }
  if (target.id === pinnedBlockId) {
    sections.setPinned(true, contact)
    return
  }
  if (contact.isPinned) sections.setPinned(false, contact)
  const block = blocks.find((item) => item.id === target.id)
  if (isGrouped && block) sections.move(contact, block.section)
}
