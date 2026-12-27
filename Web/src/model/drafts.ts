/**
 * Port of HermesKit/Stores/Drafts.swift.
 *
 * What you've typed and not sent, and the quotes you're replying to, for each chat and room, and
 * the messages each chat holds to send once it's back (`threadOutbox.ts`). It never goes to the
 * gateway or our server, so other browsers don't have it: it's this browser's, in localStorage, one
 * entry per gateway, and deleted when the gateway signs out. A chat open in two windows has one
 * draft: each page writes only the chats it changed, and takes in what the other one wrote.
 */
import { local } from '@/lib/storage'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { Observable } from '@/model/observable'

/**
 * A quote waiting above a message box: a message you're replying to, or words you picked from one,
 * with what you said to it.
 */
export interface DraftQuote {
  author: string
  excerpt: string
  mention?: string | null
  lines: string[]
  note: string
}

/**
 * One chat's draft, watched on its own: typing in one chat used to redraw the message box of every
 * chat kept built, since they all read one dictionary.
 */
export class DraftEntry extends Observable {
  text = ''
  quotes: DraftQuote[] = []

  constructor(
    private readonly owner: Drafts,
    private readonly id: string
  ) {
    super()
  }

  setText(text: string) {
    if (text === this.text) return
    this.text = text
    this.changed()
    this.owner.saveSoon(this.id)
  }

  setQuotes(quotes: DraftQuote[]) {
    if (JSON.stringify(quotes) === JSON.stringify(this.quotes)) return
    this.quotes = quotes
    this.changed()
    this.owner.saveSoon(this.id)
  }

  /** Puts these in place without saving: loading, or clearing. */
  replace(text: string, quotes: DraftQuote[]) {
    if (text === this.text && JSON.stringify(quotes) === JSON.stringify(this.quotes)) return
    this.text = text
    this.quotes = quotes
    this.changed()
  }

  get isEmpty() {
    return this.text === '' && this.quotes.length === 0
  }
}

interface Stored {
  texts: Record<string, string>
  quotes: Record<string, DraftQuote[]>
  /** Absent in entries from before the outbox. */
  outbox?: Record<string, QueuedMessage[]>
}

/** A message kept to send, as it was saved: anything else in the entry is left out. */
function keptMessage(value: unknown): value is QueuedMessage {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Partial<QueuedMessage>
  return typeof item.id === 'string' && typeof item.text === 'string' && (item.outbox === 'waiting' || item.outbox === 'sending' || item.outbox === 'failed')
}

/** Typing writes at most twice a second, so a tab closed mid-word loses half a second at most. */
const saveDelayMs = 500

export function draftsKey(gatewayId: string) {
  return `drafts.${gatewayId}`
}

export class Drafts {
  /** Made on first read, so a message box watches its entry before anything is typed in it. */
  private entries = new Map<string, DraftEntry>()
  private outboxes = new Map<string, QueuedMessage[]>()
  private pendingSave: ReturnType<typeof setTimeout> | null = null
  /** The chats changed here since the last write. */
  private unsaved = new Set<string>()

  /** `gatewayId` `null` keeps drafts only while the page is open, as the demo does. */
  constructor(private readonly gatewayId: string | null) {
    if (!gatewayId) return
    const stored = local.getJSON<Partial<Stored> | null>(draftsKey(gatewayId), null)
    for (const [id, text] of Object.entries(stored?.texts ?? {})) if (typeof text === 'string') this.entry(id).replace(text, [])
    for (const [id, quotes] of Object.entries(stored?.quotes ?? {})) if (Array.isArray(quotes)) this.entry(id).replace(this.entry(id).text, quotes)
    for (const [id, waiting] of Object.entries(stored?.outbox ?? {})) {
      const kept = Array.isArray(waiting) ? waiting.filter(keptMessage).map((item) => ({ ...item, isHeld: false })) : []
      if (kept.length > 0) this.outboxes.set(id, kept)
    }
  }

  /** What a chat holds to send once it's back, in order. */
  outbox(id: string): QueuedMessage[] {
    return this.outboxes.get(id) ?? []
  }

  /** Written as soon as it changes, as a message waiting to send is worth more than a word typed. */
  setOutbox(id: string, outbox: QueuedMessage[]) {
    if (JSON.stringify(outbox) === JSON.stringify(this.outbox(id))) return
    if (outbox.length === 0) this.outboxes.delete(id)
    else this.outboxes.set(id, outbox)
    this.unsaved.add(id)
    if (this.pendingSave !== null) clearTimeout(this.pendingSave)
    this.pendingSave = null
    this.write()
  }

  /** The draft of a chat or room, by contact ID. */
  entry(id: string): DraftEntry {
    let entry = this.entries.get(id)
    if (!entry) this.entries.set(id, (entry = new DraftEntry(this, id)))
    return entry
  }

  /** The text in `id`'s message box; empty when there is none. */
  text(id: string): string {
    return this.entries.get(id)?.text ?? ''
  }

  setText(id: string, text: string) {
    this.entry(id).setText(text)
  }

  /** Puts `text` after anything typed in `id`'s message box. */
  append(id: string, text: string) {
    const draft = this.text(id)
    this.setText(id, draft.trim() === '' ? text : `${draft.trimEnd()}\n\n${text}`)
  }

  quotes(id: string): DraftQuote[] {
    return this.entries.get(id)?.quotes ?? []
  }

  setQuotes(id: string, quotes: DraftQuote[]) {
    this.entry(id).setQuotes(quotes)
  }

  /** Writes a change that's still waiting, before the page goes away. */
  save() {
    if (this.pendingSave === null) return
    clearTimeout(this.pendingSave)
    this.pendingSave = null
    this.write()
  }

  /** The chats changed here, over what the entry holds now: another window may have written the others since. */
  private write() {
    if (!this.gatewayId) return
    const stored = local.getJSON<Partial<Stored> | null>(draftsKey(this.gatewayId), null)
    const kept = { texts: { ...stored?.texts }, quotes: { ...stored?.quotes }, outbox: { ...stored?.outbox } }
    for (const id of this.unsaved) {
      const text = this.text(id)
      const quotes = this.quotes(id)
      const outbox = this.outbox(id)
      // Spaces and line breaks alone aren't a draft worth keeping.
      if (text.trim() !== '') kept.texts[id] = text
      else delete kept.texts[id]
      if (quotes.length) kept.quotes[id] = quotes
      else delete kept.quotes[id]
      if (outbox.length) kept.outbox[id] = outbox
      else delete kept.outbox[id]
    }
    this.unsaved.clear()
    const { texts, quotes, outbox } = kept
    const waits = Object.keys(outbox).length > 0
    const empty = !Object.keys(texts).length && !Object.keys(quotes).length && !waits
    local.setJSON(draftsKey(this.gatewayId), empty ? undefined : { texts, quotes, ...(waits ? { outbox } : {}) })
  }

  /** Another window wrote: its drafts show here too, but for a chat being written in here. What waits to send stays with the chat that holds it, which each window sends under the same ID. */
  private changedElsewhere() {
    if (!this.gatewayId) return
    const stored = local.getJSON<Partial<Stored> | null>(draftsKey(this.gatewayId), null)
    const ids = new Set([...this.entries.keys(), ...Object.keys(stored?.texts ?? {}), ...Object.keys(stored?.quotes ?? {})])
    for (const id of ids) {
      if (this.unsaved.has(id)) continue
      const text = stored?.texts?.[id]
      const quotes = stored?.quotes?.[id]
      this.entry(id).replace(typeof text === 'string' ? text : '', Array.isArray(quotes) ? quotes : [])
    }
  }

  /** Takes in what other windows write, while this one is on the gateway. Returns the way to stop. */
  follow(): () => void {
    return this.gatewayId ? local.onChange(draftsKey(this.gatewayId), () => this.changedElsewhere()) : () => undefined
  }

  /** Forgets everything on signing out. */
  clear() {
    if (this.pendingSave !== null) clearTimeout(this.pendingSave)
    this.pendingSave = null
    if (this.gatewayId) local.set(draftsKey(this.gatewayId), null)
    for (const entry of this.entries.values()) entry.replace('', [])
    this.outboxes.clear()
    this.unsaved.clear()
  }

  /** A Bot renamed on the gateway keeps its draft, and what it held to send. */
  move(old: string, next: string) {
    const waiting = this.outboxes.get(old)
    if (waiting) {
      this.outboxes.delete(old)
      this.outboxes.set(next, [...this.outbox(next), ...waiting])
      this.saveSoon(old, next)
    }
    const from = this.entries.get(old)
    if (!from || from.isEmpty) return
    const to = this.entry(next)
    to.replace(to.text === '' ? from.text : to.text, to.quotes.length ? to.quotes : from.quotes)
    from.replace('', [])
    this.saveSoon(old, next)
  }

  /** Drops the draft of a Bot or room that's gone, and what it held to send. */
  forget(id: string) {
    if (this.outboxes.delete(id)) this.saveSoon(id)
    const entry = this.entries.get(id)
    if (!entry || entry.isEmpty) return
    entry.replace('', [])
    this.saveSoon(id)
  }

  /** @internal Entries call this as you type, with the chats that changed. */
  saveSoon(...ids: string[]) {
    for (const id of ids) this.unsaved.add(id)
    if (this.pendingSave !== null) return
    this.pendingSave = setTimeout(() => {
      this.pendingSave = null
      this.write()
    }, saveDelayMs)
  }
}
