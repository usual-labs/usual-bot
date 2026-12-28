/**
 * Messages older than the ones a chat opens with. When a chat gets long, Hermes sums its older
 * messages up for the model and keeps them stored. A chat it reads from its store comes with all of
 * them; one it still holds in memory comes with only what it didn't sum up, and looks as if it began
 * there. `session.transcript` (Hermes 0.23.1 and later) reads the rest a page at a time, newest first,
 * without attaching. A mixin of `ChatThread`.
 */
import { GatewayRPCError } from '@/gateway/channel'
import { bool, field, rows, str } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type HistoryMessage, parseHistory, type TranscriptItem } from '@/model/chat/transcriptItem'
import { watch } from '@/model/watch/watch'

/** Rows a press of Load earlier messages asks for: a few hundred kB in a chat full of tool calls. */
const pageRows = 300
/** Rows asked for while getting to a place further back, the most Hermes sends in one go. */
const seekRows = 500
/** A page can be all tool calls, which the Simple view hides: enough said for a press to show something. */
const enoughSaid = 12
/** How far a message's time can be from the one looked for. */
const slackMs = 5 * 60_000

export interface TranscriptPage {
  /** Oldest first. */
  rows: HistoryMessage[]
  /** Reads the page before it; `null` once there's none. */
  cursor: string | null
  /** The cursor no longer held, so this is the newest page again. */
  startsAgain: boolean
}

/** A page of a stored chat, without attaching to it. Throws from a gateway without the call. */
export async function readTranscript(link: Link, params: { profile: string; session_id: string; order: 'latest' | 'oldest'; limit: number; cursor?: string }): Promise<TranscriptPage> {
  const result = await link.request('session.transcript', params)
  return {
    // Only messages: a compaction row is a summary written for the session picker.
    rows: parseHistory(rows(field(result, 'rows')).filter((row) => (str(field(row, 'row_kind')) ?? 'message') === 'message')),
    cursor: str(field(result, 'next_cursor')) ?? null,
    startsAgain: bool(field(result, 'reset')) === true
  }
}

/** Looks for one message among older ones, loading them a page at a time (`findEarlier`). */
export type FindEarlier = (find: (items: readonly TranscriptItem[]) => number | null, options?: { since?: number | null; stopped?: () => boolean }) => Promise<number | null>

/** What tells a stored message apart. Its row can change as Hermes sums the chat up; its time doesn't. A tool's row isn't sent. */
function keysOf(message: HistoryMessage): string[] {
  const keys: string[] = []
  if (message.rowId !== undefined) keys.push(`row:${message.rowId}`)
  if (message.timestamp !== undefined) keys.push(`at:${message.role}:${message.toolCallId ?? ''}:${message.timestamp}`)
  return keys
}

/** Where a chat is in the pages before it, and which messages it holds already: the newest pages repeat them. */
export class EarlierPages {
  cursor: string | null = null
  /** The page on its way, for whoever asks meanwhile. */
  pending: Promise<readonly TranscriptItem[]> | null = null
  isChecking = false
  /** Past everything the chat already held. */
  private isPast = false
  private readonly held = new Set<string>()
  private first: string[] = []
  /** Unix seconds. */
  private oldest = Number.POSITIVE_INFINITY

  /** `history`: what the chat opened with. */
  constructor(history: readonly HistoryMessage[] = []) {
    this.hold(history)
  }

  get isEmpty(): boolean {
    return this.held.size === 0
  }

  holds(message: HistoryMessage): boolean {
    return keysOf(message).some((key) => this.held.has(key))
  }

  /** Whether `message`, the chat's oldest, comes before everything held. */
  isBefore(message: HistoryMessage): boolean {
    return !this.holds(message) && (message.timestamp ?? Number.NEGATIVE_INFINITY) < this.oldest
  }

  /** What of a page comes before everything held, which it then holds too. */
  take(page: readonly HistoryMessage[]): HistoryMessage[] {
    // One that a compaction carried over can be further up in the pages than in the chat.
    const older = this.older(page).filter((message) => !this.holds(message))
    this.hold(older)
    return older
  }

  /** The pages start from the newest again. */
  startAgain() {
    this.isPast = false
  }

  private older(page: readonly HistoryMessage[]): HistoryMessage[] {
    if (this.isPast) return [...page]
    const start = page.findIndex((message) => keysOf(message).some((key) => this.first.includes(key)))
    // Without the first one held in it, a page is either all newer or, if that one's gone, told by time.
    const end = start >= 0 ? start : page.findIndex((message) => !this.isBefore(message))
    const older = end < 0 ? [...page] : page.slice(0, end)
    this.isPast = start >= 0 || older.length > 0
    return older
  }

  private hold(messages: readonly HistoryMessage[]) {
    if (messages.length === 0) return
    for (const message of messages) {
      for (const key of keysOf(message)) this.held.add(key)
      if (message.timestamp !== undefined && message.timestamp < this.oldest) this.oldest = message.timestamp
    }
    this.first = keysOf(messages[0])
  }
}

export class ThreadEarlier {
  /** Every message of the chat is here, as far as the gateway has said. */
  get holdsWholeChat(): boolean {
    const thread = this as unknown as ChatThread
    return thread.hasFullHistory && thread.hasEarlier === false
  }

  /** The chat holds `history` and nothing before it. `hasEarlier` when the gateway said already. */
  restartEarlier(this: ChatThread, history: readonly HistoryMessage[], hasEarlier: boolean | null = null) {
    this.earlierPages = new EarlierPages(history)
    this.hasEarlier = hasEarlier
    this.isLoadingEarlier = false
    this.earlierFailed = false
  }

  /** Asks the gateway once whether the chat goes back further than what's here. For a chat on screen: it's a read of its first message. */
  async checkEarlier(this: ChatThread) {
    const pages = this.earlierPages
    const link = this.context.link()
    const sessionId = this.sessionId
    if (this.hasEarlier !== null || pages.isChecking || !link || sessionId === null || this.phase !== 'ready') return
    if (pages.isEmpty) {
      this.hasEarlier = false
      return
    }
    pages.isChecking = true
    let found: boolean | null = null
    try {
      const oldest = (await readTranscript(link, { profile: this.context.profile(), session_id: sessionId, order: 'oldest', limit: 5 })).rows[0]
      found = oldest !== undefined && pages.isBefore(oldest)
    } catch (error) {
      // A gateway without the call shows what it always did. One that went away is asked again when it's back.
      if (error instanceof GatewayRPCError) found = false
    } finally {
      pages.isChecking = false
    }
    if (this.earlierPages !== pages || this.hasEarlier !== null || found === null) return
    this.hasEarlier = found
    if (found) this.banner = null
    watch('chat.earlier_check', { chat: this.contactId, has: found, held: this.state.items.length })
    this.changed()
  }

  /** Puts the page before what's shown in front of it. Resolves to the items added: none when it failed (`earlierFailed`) or there are no more. */
  loadEarlier(this: ChatThread, limit = pageRows): Promise<readonly TranscriptItem[]> {
    const pages = this.earlierPages
    if (pages.pending) return pages.pending
    if (this.hasEarlier !== true) return Promise.resolve([])
    this.isLoadingEarlier = true
    this.earlierFailed = false
    this.changed()
    pages.pending = this.readEarlier(pages, limit).finally(() => {
      pages.pending = null
      if (this.earlierPages !== pages) return
      this.isLoadingEarlier = false
      this.update()
    })
    return pages.pending
  }

  /** @internal */
  async readEarlier(this: ChatThread, pages: EarlierPages, limit: number): Promise<readonly TranscriptItem[]> {
    if (this.isDemo) return this.readDemoEarlier(pages)
    const began = performance.now()
    const added: TranscriptItem[] = []
    let read = 0
    let asked = 0
    try {
      for (;;) {
        const link = this.context.link()
        const sessionId = this.sessionId
        if (!link || sessionId === null) throw new Error('offline')
        // Until it's past what the chat holds, a page is read only to be skipped.
        const page = await readTranscript(link, { profile: this.context.profile(), session_id: sessionId, order: 'latest', limit, ...(pages.cursor === null ? {} : { cursor: pages.cursor }) })
        // Loaded again meanwhile: the page is of a chat no longer shown.
        if (this.earlierPages !== pages) return []
        asked += 1
        read += page.rows.length
        // It has to get further back each time, or it would ask for ever.
        if (page.cursor !== null && page.cursor === pages.cursor) throw new Error('the same page again')
        if (page.startsAgain) pages.startAgain()
        pages.cursor = page.cursor
        added.unshift(...this.state.addEarlier(pages.take(page.rows)))
        if (page.cursor === null) {
          this.hasEarlier = false
          this.hasFullHistory = true
        }
        if (page.cursor === null || added.filter((item) => item.content.kind !== 'activity').length >= enoughSaid) break
      }
    } catch (error) {
      if (this.earlierPages !== pages) return []
      this.earlierFailed = added.length === 0
      watch('chat.earlier_failed', { chat: this.contactId, code: error instanceof GatewayRPCError ? error.code : null })
    }
    watch('chat.earlier_page', { chat: this.contactId, ms: Math.round(performance.now() - began), asked, rows: read, added: added.length, more: this.hasEarlier === true })
    return added
  }

  /**
   * Loads older messages until `find` finds one among them. `null` when it isn't there, the gateway
   * went away, or `stopped`. `since` is about when it was said (ms), so the search needn't go
   * further back than that.
   */
  async findEarlier(this: ChatThread, find: (items: readonly TranscriptItem[]) => number | null, { since = null, stopped = () => false }: { since?: number | null; stopped?: () => boolean } = {}): Promise<number | null> {
    await this.checkEarlier()
    while (this.hasEarlier === true && !stopped()) {
      const added = await this.loadEarlier(seekRows)
      if (added.length === 0) return null
      const found = find(added)
      if (found !== null) return found
      if (since !== null && (added[0].date ?? Number.POSITIVE_INFINITY) < since - slackMs) return null
    }
    return null
  }
}
