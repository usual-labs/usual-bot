/**
 * How the sidebar is arranged. As in the official app, a Bot's section and whether it's pinned are
 * saved on the Bot (`ui_meta['hermes-bots']`), so they follow you between devices and clients. The
 * list of sections, their order, the order of the pinned chats and a room's section and pin are
 * kept beside the sign-in, the same in every window (`SharedSettings`). Which sections are
 * folded is this app's own. A section made elsewhere is rebuilt here from the Bots filed under it.
 */
import type { SharedSidebar } from '@shared/api'
import { describeError } from '@/gateway/errors'
import type { Contact } from '@/model/contact'
import { profileOf, rosterOrder } from '@/model/contact'
import { Observable } from '@/model/observable'
import type { ContactPlacement } from '@/model/roster/botMetaWrite'
import { type ContactSection, orderedContacts, type SidebarBlock, sidebarBlocks } from '@/model/sidebar/blocks'

export type SaveSection = (profile: string, placement: ContactPlacement) => Promise<void>
export type SavePin = (profile: string, isPinned: boolean) => Promise<void>

interface Pending<Value> {
  value: Value
  /**
   * Set once the write is done: how many more roster reads to hold for. Two, because the first may
   * have started before the write; after that the gateway's word stands, so a change made elsewhere
   * at the same time can't leave this one stuck.
   */
  readsLeft: number | null
}

/** Counts a roster read that reports `reported`, and says whether the hold is over. */
function settles<Value>(pending: Pending<Value>, reported: Value, same: (a: Value, b: Value) => boolean): boolean {
  if (pending.readsLeft === null) return false
  const left = pending.readsLeft
  pending.readsLeft = left - 1
  return same(reported, pending.value) || left <= 1
}

const samePlacement = (a: ContactPlacement, b: ContactPlacement) => (a.id ?? null) === (b.id ?? null) && (a.name ?? null) === (b.name ?? null)
const sameValue = <Value>(a: Value, b: Value) => a === b

export class SidebarSections extends Observable {
  sections: ContactSection[] = []
  /** The IDs of folded blocks, which can include `unassignedBlockId`. This app's own. */
  folded = new Set<string>()
  /** What went wrong saving a change, which has been undone. Clear it once shown (`clearProblem`). */
  problem: string | null = null
  /**
   * The pinned chats in the order they were put in. A new pin goes last, and so does a Bot first seen
   * pinned, from another device or before this order was kept. It can hold chats that aren't listed
   * right now, such as a hidden Bot, which come back to their place.
   */
  pinOrder: string[] = []

  private roomSections = new Map<string, string>()
  private pinnedRooms = new Set<string>()
  /** Moves the roster doesn't show yet: a read can land before the write it should reflect. */
  private pending = new Map<string, Pending<ContactPlacement>>()
  /** Pins and unpins the roster doesn't show yet, held the same way. */
  private pendingPins = new Map<string, Pending<boolean>>()
  /** Writes run one at a time, each reading what the last one stored. */
  private lastWrite: Promise<void> = Promise.resolve()

  /** Saves a Bot's section on the gateway. Set by the gateway model; the demo's do nothing. */
  saveSection: SaveSection = () => Promise.reject(new Error('Not connected to the gateway. Try again once it’s back.'))
  savePin: SavePin = () => Promise.reject(new Error('Not connected to the gateway. Try again once it’s back.'))
  /** Hears the shared part changed, to save it. */
  onSharedChange: ((shared: SharedSidebar) => void) | null = null
  /** Hears this app's folding changed, to keep it. */
  onFoldedChange: ((folded: string[]) => void) | null = null

  // MARK: - Reading

  /** `contact` as the sidebar shows it, with moves and pins still saving, and a room's section and pin, applied. */
  placed(contact: Contact): Contact {
    if (contact.kind !== 'agent') {
      return { ...contact, sectionId: this.roomSections.get(contact.id), isPinned: this.pinnedRooms.has(contact.id) }
    }
    const placement = this.pending.get(contact.id)?.value
    const pin = this.pendingPins.get(contact.id)?.value
    if (!placement && pin === undefined) return contact
    return {
      ...contact,
      ...(placement ? { sectionId: placement.id, sectionName: placement.name } : {}),
      ...(pin !== undefined ? { isPinned: pin } : {})
    }
  }

  /** The sidebar's groups for contacts already `placed`. */
  blocks(contacts: Contact[]): SidebarBlock[] {
    return sidebarBlocks(contacts, this.sections, this.pinOrder)
  }

  /** `contacts` in sidebar order, without sections. */
  ordered(contacts: Contact[]): Contact[] {
    return orderedContacts(contacts, this.pinOrder)
  }

  isFolded(blockId: string): boolean {
    return this.folded.has(blockId)
  }

  clearProblem() {
    if (this.problem === null) return
    this.problem = null
    this.changed()
  }

  // MARK: - Changing

  toggleFolded(blockId: string) {
    if (!this.folded.delete(blockId)) this.folded.add(blockId)
    this.onFoldedChange?.([...this.folded])
    this.changed()
  }

  /** Files `contact` under a new section and returns it, to name. */
  create(moving: Contact): ContactSection {
    const stamp = Date.now().toString(36)
    const suffix = Math.floor(Math.random() * 60_466_176).toString(36)
    const section = { id: `sec-${stamp}-${suffix}`, name: 'New section' }
    this.sections = [...this.sections, section]
    this.persist()
    this.move(moving, section)
    return section
  }

  /** Files `contact` under `section`, or with `null` takes it out of any. */
  move(contact: Contact, section: ContactSection | null) {
    if ((contact.sectionId ?? null) === (section?.id ?? null)) return
    if (contact.kind === 'agent') {
      this.write({ id: section?.id, name: section?.name }, contact)
    } else {
      if (section) this.roomSections.set(contact.id, section.id)
      else this.roomSections.delete(contact.id)
      this.persist()
    }
  }

  /**
   * Pins `contact` after the other pinned chats, or in the place of the pinned chat `target`, or
   * with `false` puts it back where it was filed.
   */
  setPinned(isPinned: boolean, contact: Contact, target?: string) {
    const id = contact.id
    const place = this.pinOrder.indexOf(id)
    const targetPlace = target === undefined ? -1 : this.pinOrder.indexOf(target)
    const newPlace = targetPlace >= 0 ? targetPlace : undefined
    if (contact.kind === 'agent') {
      if (contact.isPinned === isPinned) return
      this.pendingPins.set(id, { value: isPinned, readsLeft: null })
      this.arrange(id, isPinned, newPlace)
      const profile = profileOf(contact)
      this.enqueue(
        () => this.savePin(profile, isPinned),
        (error) => {
          const entry = this.pendingPins.get(id)
          if (!entry || entry.value !== isPinned) return
          if (error === null) {
            entry.readsLeft = 2
          } else {
            this.pendingPins.delete(id)
            this.arrange(id, !isPinned, place >= 0 ? place : undefined)
          }
        }
      )
    } else if (isPinned !== this.pinnedRooms.has(id)) {
      if (isPinned) this.pinnedRooms.add(id)
      else this.pinnedRooms.delete(id)
      this.arrange(id, isPinned, newPlace)
    }
  }

  /** Moves the pinned chat `id` to where `target` is, among the pinned chats `shown` in order. */
  movePinned(id: string, target: string, shown: string[]) {
    const list = [...shown]
    const from = list.indexOf(id)
    const to = list.indexOf(target)
    if (from < 0 || to < 0 || from === to) return
    list.splice(from, 1)
    list.splice(to, 0, id)
    const moved = new Set(list)
    this.pinOrder = [...list, ...this.pinOrder.filter((item) => !moved.has(item))]
    this.persist()
  }

  /** Adds `id` to the pinned order, at `place` or last, or takes it out. */
  private arrange(id: string, pinned: boolean, place?: number) {
    const order = this.pinOrder.filter((item) => item !== id)
    if (pinned) order.splice(Math.min(place ?? order.length, order.length), 0, id)
    this.pinOrder = order
    this.persist()
  }

  /** Renames `section`, and saves the name again on the Bots in it. Blank keeps the old name. */
  rename(section: ContactSection, name: string, contacts: Contact[]) {
    const trimmed = name.trim()
    const index = this.sections.findIndex((item) => item.id === section.id)
    if (!trimmed || trimmed === section.name || index < 0) return
    this.sections = this.sections.map((item, at) => (at === index ? { ...item, name: trimmed } : item))
    this.persist()
    for (const contact of contacts) {
      if (contact.kind === 'agent' && contact.sectionId === section.id) this.write({ id: section.id, name: trimmed }, contact)
    }
  }

  /** Moves `section` up (`-1`) or down (`1`) the list. */
  shift(section: ContactSection, offset: number) {
    const index = this.sections.findIndex((item) => item.id === section.id)
    const other = index + offset
    if (index < 0 || other < 0 || other >= this.sections.length) return
    const sections = [...this.sections]
    ;[sections[index], sections[other]] = [sections[other], sections[index]]
    this.sections = sections
    this.persist()
  }

  /** Moves the section `id` right before the section `target`, or right after it. */
  moveSection(id: string, side: 'before' | 'after', target: string) {
    const moving = this.sections.find((section) => section.id === id)
    const sections = this.sections.filter((section) => section.id !== id)
    const place = sections.findIndex((section) => section.id === target)
    if (!moving || place < 0) return
    sections.splice(side === 'after' ? place + 1 : place, 0, moving)
    this.sections = sections
    this.persist()
  }

  /**
   * Deletes `section`. What's in it goes to Unassigned, and if a Bot can't be saved there the next
   * roster read rebuilds the section around it.
   */
  delete(section: ContactSection, contacts: Contact[]) {
    this.sections = this.sections.filter((item) => item.id !== section.id)
    if (this.folded.delete(section.id)) this.onFoldedChange?.([...this.folded])
    for (const [room, id] of [...this.roomSections]) if (id === section.id) this.roomSections.delete(room)
    this.persist()
    for (const contact of contacts) {
      if (contact.kind === 'agent' && contact.sectionId === section.id) this.write({}, contact)
    }
  }

  // MARK: - The roster

  /** Takes a fresh roster: settles saved moves and pins, then adopts what other clients did. */
  reconcile(contacts: Contact[]) {
    for (const contact of contacts) {
      const move = this.pending.get(contact.id)
      if (move && settles(move, { id: contact.sectionId, name: contact.sectionName }, samePlacement)) this.pending.delete(contact.id)
      const pin = this.pendingPins.get(contact.id)
      if (pin && settles(pin, contact.isPinned, sameValue)) this.pendingPins.delete(contact.id)
    }
    const shown = contacts.map((contact) => this.placed(contact))
    const adopted = adoptingSections(shown, this.sections)
    const order = pinOrderFor(this.pinOrder, shown)
    if (JSON.stringify(adopted) === JSON.stringify(this.sections) && order.join('\n') === this.pinOrder.join('\n')) return
    this.sections = adopted
    this.pinOrder = order
    this.persist()
  }

  /** A Bot's unsaved move and pin follow it to the ID the gateway renamed it to. */
  renameAgent(old: string, next: string) {
    const move = this.pending.get(old)
    if (move) {
      this.pending.delete(old)
      this.pending.set(next, move)
    }
    const pin = this.pendingPins.get(old)
    if (pin) {
      this.pendingPins.delete(old)
      this.pendingPins.set(next, pin)
    }
    if (this.pinOrder.includes(old)) {
      this.pinOrder = this.pinOrder.filter((id) => id !== next).map((id) => (id === old ? next : id))
      this.persist()
    }
  }

  /** Drops the unsaved move and pin of a Bot that's gone, and its place among the pinned chats. */
  forget(id: string) {
    this.pending.delete(id)
    this.pendingPins.delete(id)
    if (this.pinOrder.includes(id)) this.arrange(id, false)
  }

  // MARK: - Saving

  private write(placement: ContactPlacement, contact: Contact) {
    this.pending.set(contact.id, { value: placement, readsLeft: null })
    this.changed()
    const profile = profileOf(contact)
    this.enqueue(
      () => this.saveSection(profile, placement),
      (error) => {
        // A newer move of this Bot keeps its own entry.
        const entry = this.pending.get(contact.id)
        if (!entry || !samePlacement(entry.value, placement)) return
        if (error === null) entry.readsLeft = 2
        else this.pending.delete(contact.id)
      }
    )
  }

  /** Runs `save` after the writes before it, then `finished` with what went wrong, which is also left in `problem`. */
  private enqueue(save: () => Promise<void>, finished: (error: unknown) => void) {
    this.lastWrite = this.lastWrite.then(async () => {
      try {
        await save()
        finished(null)
      } catch (error) {
        this.problem = describeError(error)
        finished(error ?? new Error('failed'))
      }
      this.changed()
    })
  }

  /** Waits for the writes so far, for tests. */
  writesFinished(): Promise<void> {
    return this.lastWrite
  }

  // MARK: - Storage

  /** What's kept beside this gateway's sign-in, and this app's folding. */
  load(shared: SharedSidebar, folded: string[]) {
    this.adoptShared(shared)
    this.folded = new Set(folded)
    this.changed()
  }

  /** The shared part as another window left it; moves still saving here stay. */
  adoptShared(shared: SharedSidebar) {
    this.sections = Array.isArray(shared.sections) ? shared.sections.filter((item) => typeof item?.id === 'string' && typeof item.name === 'string') : []
    this.roomSections = new Map(Object.entries(shared.roomSections ?? {}).filter(([, id]) => typeof id === 'string'))
    this.pinnedRooms = new Set(Array.isArray(shared.pinnedRooms) ? shared.pinnedRooms : [])
    this.pinOrder = Array.isArray(shared.pinOrder) ? shared.pinOrder.filter((id) => typeof id === 'string') : []
    this.changed()
  }

  /** The shared part, as it's kept. */
  get shared(): SharedSidebar {
    return { sections: this.sections, roomSections: Object.fromEntries(this.roomSections), pinnedRooms: [...this.pinnedRooms], pinOrder: this.pinOrder }
  }

  private persist() {
    this.onSharedChange?.(this.shared)
    this.changed()
  }
}

/**
 * `order` without the chats `contacts` shows unpinned, and with those it shows pinned that aren't in
 * it yet added last, most recent first, as they were listed before they had a place.
 */
export function pinOrderFor(order: string[], contacts: Contact[]): string[] {
  const unpinned = new Set(contacts.filter((contact) => !contact.isPinned).map((contact) => contact.id))
  const kept = order.filter((id) => !unpinned.has(id))
  const placed = new Set(kept)
  const added = contacts.filter((contact) => contact.isPinned && !placed.has(contact.id)).sort(rosterOrder)
  return [...kept, ...added.map((contact) => contact.id)]
}

/**
 * `sections`, plus any its Bots name that aren't there yet, and with the name its Bots give when
 * they all give the same one. While they differ, a rename is still reaching them.
 */
export function adoptingSections(contacts: Contact[], sections: ContactSection[]): ContactSection[] {
  const names = new Map<string, Set<string>>()
  const order: string[] = []
  for (const contact of contacts) {
    if (contact.kind !== 'agent' || contact.sectionId === undefined || contact.sectionName === undefined) continue
    if (!names.has(contact.sectionId)) {
      order.push(contact.sectionId)
      names.set(contact.sectionId, new Set())
    }
    names.get(contact.sectionId)!.add(contact.sectionName)
  }
  const adopted = sections.map((section) => {
    const agreed = names.get(section.id)
    return agreed && agreed.size === 1 ? { ...section, name: [...agreed][0] } : section
  })
  const known = new Set(sections.map((section) => section.id))
  for (const id of order) {
    if (!known.has(id)) adopted.push({ id, name: [...(names.get(id) ?? [])].sort()[0] ?? id })
  }
  return adopted
}
