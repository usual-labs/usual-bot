/**
 * Port of UsualUI/AppCommands.swift's `ChatOrder`: Next and Previous Chat and ⌥1 to ⌥9 follow the
 * sidebar's order, without the chats in folded sections.
 */
import type { Contact } from '@/model/contact'
import type { SidebarBlock } from '@/model/sidebar/blocks'

export function shownChats(blocks: SidebarBlock[], isFolded: (blockId: string) => boolean): Contact[] {
  return blocks.flatMap((block) => (isFolded(block.id) ? [] : block.contacts))
}

/**
 * The chat `step` away from `current`, wrapping around. With none open (or one not listed), forward
 * starts at the first and back at the last.
 */
export function stepChat(current: string | null, step: number, ids: string[]): string | null {
  if (!ids.length) return null
  const index = current === null ? -1 : ids.indexOf(current)
  if (index < 0) return step > 0 ? ids[0] : ids[ids.length - 1]
  return ids[(((index + step) % ids.length) + ids.length) % ids.length]
}

/** The chat to open once `id` is gone, deleted or hidden: the one below it, else the one above (`ChatOrder.neighbour`). */
export function neighbour(id: string, ids: string[]): string | null {
  const index = ids.indexOf(id)
  if (index < 0) return null
  if (index + 1 < ids.length) return ids[index + 1]
  return index > 0 ? ids[index - 1] : null
}

/** ⌥1 to ⌥9 open the first nine chats of that order. */
export function numberedChats(ids: string[]): Map<string, number> {
  const numbers = new Map<string, number>()
  ids.slice(0, 9).forEach((id, index) => {
    if (!numbers.has(id)) numbers.set(id, index + 1)
  })
  return numbers
}

/** The sidebar's chats in its order. The rail folds nothing, as it has no heading to open a section with. */
export function sidebarOrder(blocks: SidebarBlock[], folded: (blockId: string) => boolean, isRail: boolean): Contact[] {
  const grouped = blocks.some((block) => block.section !== null)
  return shownChats(blocks, (id) => !isRail && grouped && folded(id))
}

/** Whether `contact` matches a search of the list: its name or its last message. */
export function contactMatches(contact: Pick<Contact, 'name' | 'preview'>, query: string): boolean {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return true
  return contact.name.toLocaleLowerCase().includes(term) || (contact.preview?.toLocaleLowerCase().includes(term) ?? false)
}
