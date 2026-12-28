/**
 * Port of HermesKit/Stores/AppModel+Search.swift: searching messages on the gateway in use. What
 * this browser holds is searched at once; the gateway is asked for older history as you type, and
 * its finds join as they arrive.
 *
 * One searcher per gateway model (`messageSearcher(model)`), made when first asked for.
 */
import { GatewayHTTPFailure } from '@/gateway/http'
import { field, str } from '@/gateway/json'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { GatewaySearch, gatewayHit, isInBotChat, parseSearchPage, type GatewaySearchResult } from '@/model/search/gatewaySearch'
import { MessageFinder } from '@/model/search/MessageFinder'
import { type IndexedMessage, MessageIndex, type MessageHit, type MessageLocation, MessageSearch } from '@/model/search/messageSearch'
import { used } from '@/model/watch/used'

/** What the gateway part of a message search is doing, for a line under the results. */
export type MessageSearchStatus =
  /** Nothing to say: no search, the gateway answered, or it can't search (said nowhere). */
  | 'idle'
  /** Waiting for the gateway to search older messages. */
  | 'searching'
  /** Not connected, so only what this browser holds is searched. */
  | 'offline'

const trimmed = (query: string) => query.trim()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class MessageSearcher {
  readonly gatewaySearch = new GatewaySearch()
  /** Opening a result, and the notice while its chat loads. */
  readonly finder = new MessageFinder()
  private readonly index = new MessageIndex()

  constructor(private readonly model: GatewayModel) {
    // A new sign-in may be a newer Hermes.
    model.events.on('signInEnded', () => this.gatewaySearch.reset())
  }

  private get isOnline(): boolean {
    return this.model.linkState.kind === 'online' && (this.model.isDemo || this.model.onlineLink !== null)
  }

  /**
   * Messages in every chat and room that hold all of `query`'s words, at most `limit`, newest first,
   * then the gateway's finds in history this browser doesn't hold (`lookUp`). Messages with no time
   * (an old offline copy's) come last, chats in order of last activity. Each chat's history is
   * searched once loaded (the offline copy's last messages until then), and each room's log. Empty
   * for a query too short to search. Hidden Bots aren't in `contacts`, so they're left out.
   */
  hits(query: string, limit = 50): MessageHit[] {
    const search = MessageSearch.parse(query)
    if (!search) return []
    const model = this.model
    const contacts = [...model.contacts].sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0))
    this.index.keepOnly(new Set(contacts.map((contact) => contact.id)))
    const dated: MessageHit[] = []
    const undated: MessageHit[] = []
    for (const contact of contacts) {
      let items: readonly TranscriptItem[]
      let memberName = (id: string) => id
      const thread = model.threads.get(contact.id)
      const room = model.rooms.get(contact.id)
      if (thread) {
        items = thread.state.all
      } else if (room) {
        items = room.state.items
        memberName = (id) => {
          const profile = room.state.member(id)?.profile
          return contacts.find((item) => item.kind === 'agent' && profileOf(item) === profile)?.name ?? room.state.name(id)
        }
      } else continue
      const messages = this.index.messages(contact.id, items)
      for (let at = messages.length - 1; at >= 0; at -= 1) {
        const message = messages[at]
        if (!search.matches(message.folded)) continue
        const author = message.author.kind === 'member' ? { kind: 'member' as const, name: memberName(message.author.id) } : message.author
        const snippet = search.snippet(message.plain)
        const hit: MessageHit = { contactId: contact.id, itemId: message.itemId, author, date: message.date, snippet: snippet.text, matches: snippet.matches, needle: [] }
        if (hit.date === null) undated.push(hit)
        else dated.push(hit)
      }
    }
    dated.sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
    const local = dated.slice(0, limit)
    const earlier = this.earlierHits(query, contacts, [...local, ...undated])
    return [...local, ...earlier, ...undated.slice(0, Math.max(0, limit - local.length))]
  }

  /**
   * The gateway's finds for `query`, less the ones this browser's own search has: a chat whose
   * whole history is loaded has all its matches already, and a find that turns out to be loaded
   * becomes an ordinary result.
   */
  private earlierHits(query: string, contacts: Contact[], local: MessageHit[]): MessageHit[] {
    const search = this.gatewaySearch
    if (search.query !== trimmed(query)) return []
    return contacts.flatMap((contact) => {
      const hit = search.hits.get(contact.id)
      if (!hit) return []
      const thread = this.model.threads.get(contact.id)
      if (!thread) return [hit]
      if (thread.holdsWholeChat) return []
      const message = this.loadedMessage(hit, thread.state.all)
      if (!message) return [hit]
      if (local.some((item) => item.contactId === contact.id && item.itemId === message.itemId)) return []
      return [{ ...hit, itemId: message.itemId, date: message.date }]
    })
  }

  /** Whether the gateway part of a search for `query` is still going, or can't happen. */
  status(query: string): MessageSearchStatus {
    if (!MessageSearch.parse(query)) return 'idle'
    if (!this.isOnline) return 'offline'
    const search = this.gatewaySearch
    return search.query === trimmed(query) && search.waiting.size > 0 ? 'searching' : 'idle'
  }

  /**
   * Asks the gateway, once typing pauses, for messages matching `query` in the Bot Chats this
   * browser holds only part of. Replaces the search before it; a query too short to search just
   * ends it. Each Bot's find joins `hits` as it arrives. A gateway without the search endpoint, or
   * one that's offline, leaves the search to this browser, silently.
   */
  lookUp(query: string) {
    const search = this.gatewaySearch
    search.clear()
    const text = trimmed(query)
    const parsed = MessageSearch.parse(text)
    if (parsed) used('search')
    if (!parsed || search.isUnsupported || !this.isOnline) return
    if (!search.fetch && !this.model.http) return
    const targets = this.model.contacts.filter((contact) => contact.kind === 'agent' && contact.chatId && this.model.threads.get(contact.id)?.holdsWholeChat !== true)
    if (!targets.length) return
    search.start(text, new Set(targets.map((contact) => contact.id)))
    const generation = search.generation
    // The pause in typing: a new query clears this before anything is sent.
    search.timer = setTimeout(() => {
      search.timer = null
      void this.ask(targets, text, parsed, generation)
    }, search.delayMs)
  }

  /** At most `GatewaySearch.concurrency` profiles asked at once. */
  private async ask(targets: Contact[], query: string, parsed: MessageSearch, generation: number) {
    const search = this.gatewaySearch
    const queue = [...targets]
    const current = () => search.generation === generation
    const worker = async () => {
      for (let contact = queue.shift(); contact && current(); contact = queue.shift()) {
        try {
          const results = await this.fetch(profileOf(contact), query)
          if (!current()) return
          const found = results.find((result) => isInBotChat(result, contact.chatId ?? '') && result.role !== null)
          search.receive(found ? gatewayHit(found, contact.id, parsed) : null, contact.id, query)
        } catch (error) {
          if (!current()) return
          if (isMissingEndpoint(error)) {
            // An older Hermes without the endpoint (its `/api/sessions/{id}` route answers "Session
            // not found"): search in this browser only from now on. A profile removed meanwhile
            // answers "Profile '…' does not exist." and only skips it.
            search.isUnsupported = true
            search.clear()
            return
          }
          search.receive(null, contact.id, query)
        }
      }
    }
    await Promise.all(Array.from({ length: GatewaySearch.concurrency }, worker))
  }

  private async fetch(profile: string, query: string): Promise<GatewaySearchResult[]> {
    const search = this.gatewaySearch
    if (search.fetch) return search.fetch(profile, query)
    const http = this.model.http
    if (!http) throw new Error('offline')
    const params = new URLSearchParams({ q: query, profile, limit: String(GatewaySearch.resultLimit) })
    return parseSearchPage(await http(`/api/sessions/search?${params}`))
  }

  /**
   * Where `hit` is in its chat: at once for a message already loaded; for one the gateway found,
   * once the chat has loaded its history from the gateway. `stopped` ends the wait early.
   */
  async locate(hit: MessageHit, stopped: () => boolean = () => false): Promise<MessageLocation> {
    if (hit.itemId !== null) return { kind: 'item', itemId: hit.itemId }
    const model = this.model
    const contact = model.contacts.find((item) => item.id === hit.contactId)
    if (!contact) return { kind: 'unavailable', reason: 'That chat is no longer on the gateway.' }
    const thread = model.thread(contact)
    const deadline = Date.now() + 30_000
    while (!thread.hasFullHistory) {
      // Attached without it: what there is of it comes from the pages before.
      if (thread.historyOmitted && thread.isAttached) break
      if (thread.phase === 'failed') return { kind: 'unavailable', reason: thread.failure ?? `${contact.name}’s chat didn’t load.` }
      if (!this.isOnline) return { kind: 'unavailable', reason: 'Not connected to the gateway, so this message can’t load yet.' }
      if (Date.now() >= deadline) return { kind: 'unavailable', reason: `${contact.name}’s chat is taking too long to load. Try again in a moment.` }
      model.openThread(contact)
      // Waits for the chat to attach, which can take seconds for a long one.
      await sleep(200)
      if (stopped()) return { kind: 'unavailable', reason: 'Stopped looking for the message.' }
    }
    const loaded = this.loadedMessage(hit, thread.state.all)?.itemId
    // Each page is searched by itself: the index of the whole chat would be made again for each.
    const itemId = loaded ?? (await thread.findEarlier((items) => this.loadedMessage(hit, items, new MessageIndex())?.itemId ?? null, { stopped }))
    if (itemId !== null) return { kind: 'item', itemId }
    if (stopped()) return { kind: 'unavailable', reason: 'Stopped looking for the message.' }
    if (thread.earlierFailed) return { kind: 'unavailable', reason: `Couldn’t load ${contact.name}’s older messages. Try again in a moment.` }
    if (thread.historyOmitted && !thread.holdsWholeChat) return { kind: 'unavailable', reason: `This message is too far back in ${contact.name}’s chat to load here.` }
    return { kind: 'unavailable', reason: `Couldn’t find this message in ${contact.name}’s chat. It may have been removed.` }
  }

  /**
   * The loaded message the gateway's snippet came from: by the same author, holding nearly all of
   * its words (the snippet's ends can cut a word), the newest if several do.
   */
  loadedMessage(hit: MessageHit, items: readonly TranscriptItem[], index = this.index): IndexedMessage | null {
    if (!hit.needle.length) return null
    let best: { message: IndexedMessage; score: number } | null = null
    for (const message of index.messages(hit.contactId, items)) {
      if (message.author.kind !== hit.author.kind || message.author.kind === 'member') continue
      const score = hit.needle.filter((word) => message.folded.includes(word)).length
      if (score >= (best?.score ?? 1)) best = { message, score }
    }
    return best && best.score >= hit.needle.length * 0.8 ? best.message : null
  }
}

/** An older Hermes without `GET /api/sessions/search`, rather than a profile that's gone. */
function isMissingEndpoint(error: unknown): boolean {
  if (!(error instanceof GatewayHTTPFailure)) return false
  if (error.status === 405) return true
  const detail = str(field(error.body, 'detail')) ?? ''
  return error.status === 404 && !detail.startsWith('Profile')
}

const searchers = new WeakMap<GatewayModel, MessageSearcher>()

/** The message search of a gateway model. */
export function messageSearcher(model: GatewayModel): MessageSearcher {
  let found = searchers.get(model)
  if (!found) {
    found = new MessageSearcher(model)
    searchers.set(model, found)
  }
  return found
}
