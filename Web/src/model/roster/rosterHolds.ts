/**
 * Port of HermesKit/Roster/RosterHolds.swift.
 *
 * Bots made, renamed, given a picture, hidden, shown or deleted from this app, held over the roster
 * read every few seconds. A read can start before the change and land after it, and would put the
 * Bot back as it was. Each change holds until a read shows it, or for three reads (15 s), after
 * which the gateway's word stands, as with sidebar sections.
 */
import type { Contact, ContactPicture } from '@/model/contact'

interface Hold<Value> {
  value: Value
  readsLeft: number
}

const hold = <Value>(value: Value): Hold<Value> => ({ value, readsLeft: RosterHolds.reads })

export class RosterHolds {
  static readonly reads = 3

  private additions = new Map<string, Hold<Contact>>()
  private removed = new Map<string, Hold<null>>()
  private names = new Map<string, Hold<string>>()
  private pictures = new Map<string, Hold<ContactPicture | undefined>>()
  private hiding = new Map<string, Hold<boolean>>()

  /** Bots made here that no roster read has listed yet. */
  get added(): Set<string> {
    return new Set(this.additions.keys())
  }

  get isEmpty(): boolean {
    return !this.additions.size && !this.removed.size && !this.names.size && !this.pictures.size && !this.hiding.size
  }

  add(contact: Contact) {
    this.removed.delete(contact.id)
    this.additions.set(contact.id, hold(contact))
  }

  remove(id: string) {
    this.additions.delete(id)
    this.names.delete(id)
    this.pictures.delete(id)
    this.hiding.delete(id)
    this.removed.set(id, hold(null))
  }

  rename(id: string, name: string) {
    this.names.set(id, hold(name))
    const added = this.additions.get(id)
    if (added) added.value = { ...added.value, name }
  }

  setPicture(id: string, picture: ContactPicture | undefined) {
    this.pictures.set(id, hold(picture))
    const added = this.additions.get(id)
    if (added) added.value = { ...added.value, picture }
  }

  setHidden(id: string, isHidden: boolean) {
    this.hiding.set(id, hold(isHidden))
  }

  /**
   * Which of `agents` are hidden, given the ones a roster read says are, with a change made here
   * that it doesn't show yet. Call it once for each read, after `apply`.
   */
  hidden(agents: Contact[], reported: Set<string>): Set<string> {
    const hidden = new Set(reported)
    for (const [id, entry] of [...this.hiding]) {
      if (reported.has(id) === entry.value || entry.readsLeft <= 0) {
        this.hiding.delete(id)
      } else if (entry.value) {
        hidden.add(id)
      } else {
        hidden.delete(id)
      }
    }
    for (const entry of this.hiding.values()) entry.readsLeft -= 1
    const listed = new Set(agents.map((agent) => agent.id))
    return new Set([...hidden].filter((id) => listed.has(id)))
  }

  /** `agents` from a roster read, with what it doesn't show yet put back. Counts as one read. */
  apply(agents: Contact[]): Contact[] {
    if (this.isEmpty) return agents
    const listed = new Set(agents.map((agent) => agent.id))
    for (const [id, entry] of [...this.removed]) if (!listed.has(id) || entry.readsLeft <= 0) this.removed.delete(id)
    let result = agents.filter((agent) => !this.removed.has(agent.id))
    for (const [id, entry] of [...this.additions]) if (listed.has(id) || entry.readsLeft <= 0) this.additions.delete(id)
    result = result.concat([...this.additions.values()].map((entry) => entry.value).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)))
    result = result.map((contact) => {
      let next = contact
      const name = this.names.get(contact.id)
      if (name) {
        if (contact.name === name.value || name.readsLeft <= 0) this.names.delete(contact.id)
        else next = { ...next, name: name.value }
      }
      const picture = this.pictures.get(contact.id)
      if (picture) {
        if ((contact.picture !== undefined) === (picture.value !== undefined) || picture.readsLeft <= 0) this.pictures.delete(contact.id)
        else next = { ...next, picture: picture.value }
      }
      return next
    })
    for (const map of [this.additions, this.removed, this.names, this.pictures] as Map<string, Hold<unknown>>[]) {
      for (const entry of map.values()) entry.readsLeft -= 1
    }
    return result
  }
}
