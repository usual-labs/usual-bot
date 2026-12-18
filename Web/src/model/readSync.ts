/**
 * Port of HermesKit/Chat/ReadSync.swift.
 *
 * Shares how far each Bot Chat has been read between your devices, so a reply read on one stops
 * counting as unread on the others. Hermes keeps one read time per conversation
 * (`sessions.last_read_at`, the official app's Mark as Read and Mark as Unread); the unread count
 * stays this app's own.
 *
 * Reading a chat here stamps the gateway's time on it, once per new reply; Mark as Unread sets it to
 * 0. The gateway sends `sessions.changed` when any conversation changes, naming which from Hermes
 * 1.0, so this browser then looks again: first the small `mutation-snapshot`, then the chat's whole record
 * (system prompt included, about 90 KB) only when the revision moved, as every write moves it.
 * Chats unread here are looked at on every change; the rest, which only Mark as Unread elsewhere can
 * change, at most every `sweepIntervalMs`. Rooms have no read time in Hermes, so they stay per browser.
 */
import { randomUuid } from '@vendor/hermes/session-http-mutations'
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import type { ChatThread } from '@/model/chat/ChatThread'

export interface ReadableChat {
  thread: ChatThread
  /** The Bot Chat's stored session, which the routes take. */
  storedId: string
  profile: string
}

interface SessionRecord {
  lastReadAt: number | null
  /** A gateway that leaves the key out doesn't keep read times at all. */
  hasReadTime: boolean
}

const escape = encodeURIComponent

export class ReadSync {
  /** A chat's unread replies turned out to be read elsewhere; what was said about them can go. */
  cleared: ((contactId: string) => void) | null = null
  /** The gateway predates the read time (Hermes before August 2026). Asked again on reconnecting. */
  isUnsupported = false
  sweepIntervalMs = 30_000

  /** Each chat's revision when this browser last knew its read time, by stored session. */
  private revisions = new Map<string, number>()
  /** Chats that may have been read elsewhere since this browser last looked. */
  private stale = new Set<string>()
  private writing = new Set<string>()
  private isLooking = false
  /** When chats read here were last looked at. */
  private lastSweep: number | null = null
  private looksAgain = false
  /** What's under way, for `settled()`. */
  private work: Promise<void>[] = []

  constructor(
    private readonly http: () => GatewayHTTP | null,
    private readonly chats: () => ReadableChat[]
  ) {}

  // MARK: - Reading elsewhere

  /** A new link, or `sessions.changed`: any chat may have been read elsewhere meanwhile, or only those in `only` when Hermes names them. */
  somethingChanged(only?: ReadonlySet<string>) {
    for (const chat of this.chats()) if (!only || only.has(chat.thread.contactId)) this.stale.add(chat.thread.contactId)
    this.look()
  }

  /** Looks up the read time of each chat that may have changed. One read here stays due until the next sweep, or until it has something unread. */
  look() {
    if (this.isUnsupported) return
    if (this.isLooking) {
      this.looksAgain = true
      return
    }
    const now = Date.now()
    const sweeps = this.lastSweep === null || now - this.lastSweep >= this.sweepIntervalMs
    const due = this.chats().filter(
      (chat) =>
        this.stale.has(chat.thread.contactId) &&
        !this.writing.has(chat.storedId) &&
        (sweeps || chat.thread.unreadCount > 0 || chat.thread.isMarkedUnread)
    )
    const http = this.http()
    if (!due.length || !http) return
    if (sweeps) this.lastSweep = now
    for (const chat of due) this.stale.delete(chat.thread.contactId)
    this.isLooking = true
    this.run(async () => {
      for (const chat of due) if (!this.isUnsupported) await this.lookUp(chat, http)
      this.isLooking = false
      if (this.looksAgain) {
        this.looksAgain = false
        this.look()
      }
    })
  }

  private async lookUp(chat: ReadableChat, http: GatewayHTTP) {
    const known = this.revisions.get(chat.storedId)
    try {
      const revision = await this.snapshot(chat, http)
      if (revision === known) return
      const record = readRecord(await http<unknown>(`${path(chat)}?profile=${escape(chat.profile)}`))
      if (!record.hasReadTime) {
        this.isUnsupported = true
        return
      }
      // A write from here meanwhile knows better than what was read before it: look again after.
      if (this.revisions.get(chat.storedId) !== known || this.writing.has(chat.storedId)) {
        this.stale.add(chat.thread.contactId)
        return
      }
      this.revisions.set(chat.storedId, revision)
      const thread = chat.thread
      if (record.lastReadAt === 0) {
        // Hermes's Mark as Unread, from here or elsewhere. It has no count.
        thread.adoptUnread()
      } else if (record.lastReadAt !== null) {
        const wasUnread = thread.unreadCount > 0 || thread.isMarkedUnread
        thread.adoptRead(record.lastReadAt * 1000)
        if (wasUnread && thread.unreadCount === 0 && !thread.isMarkedUnread) this.cleared?.(thread.contactId)
      }
      // Never marked, which Hermes counts as read: nothing to do.
      // Marked here, but the write didn't get there.
      if (thread.isMarkedUnread && !thread.unreadOnGateway) this.markUnread(thread.contactId)
    } catch (error) {
      this.note(error)
    }
  }

  // MARK: - Reading here

  /** You've seen `id`'s replies: tells the gateway, unless it already knows them read. Not while the chat is marked unread. */
  markRead(id: string) {
    const chat = this.chat(id)
    const http = this.http()
    if (this.isUnsupported || !chat || chat.thread.isMarkedUnread || this.writing.has(chat.storedId) || !http) return
    const newest = chat.thread.newestUnreadable
    const isNew = newest !== null && newest > (chat.thread.readOnGateway ?? 0)
    if (!isNew && !chat.thread.unreadOnGateway) return
    this.writing.add(chat.storedId)
    this.run(async () => {
      const saved = await this.write(chat, false, http)
      this.writing.delete(chat.storedId)
      if (!saved) return
      chat.thread.unreadOnGateway = false
      if (newest !== null) chat.thread.readOnGateway = Math.max(chat.thread.readOnGateway ?? 0, newest)
      this.settle(chat)
    })
  }

  /** You marked `id` unread: tells the gateway, so it's unread on your other devices and in the official app too. */
  markUnread(id: string) {
    const chat = this.chat(id)
    const http = this.http()
    if (this.isUnsupported || !chat || !chat.thread.isMarkedUnread || chat.thread.unreadOnGateway || this.writing.has(chat.storedId) || !http) return
    this.writing.add(chat.storedId)
    this.run(async () => {
      const saved = await this.write(chat, true, http)
      this.writing.delete(chat.storedId)
      if (!saved) return
      chat.thread.unreadOnGateway = true
      this.settle(chat)
    })
  }

  /**
   * After a write: what changed meanwhile gets its own, such as a chat marked or opened, or a reply
   * that came in while you watched. A failed write waits for the next change.
   */
  private settle(chat: ReadableChat) {
    const id = chat.thread.contactId
    if (chat.thread.isMarkedUnread) {
      if (!chat.thread.unreadOnGateway) this.markUnread(id)
    } else if (chat.thread.unreadCount === 0) {
      this.markRead(id)
    }
    // A look skips a chat while it's written.
    if (!this.writing.has(chat.storedId) && this.stale.has(id)) this.look()
  }

  private chat(id: string): ReadableChat | undefined {
    return this.chats().find((chat) => chat.thread.contactId === id)
  }

  /**
   * `PATCH /api/sessions/{id}` with `unread`, at the chat's current revision. A write elsewhere can
   * move the revision in between; that one is tried once more.
   */
  private async write(chat: ReadableChat, unread: boolean, http: GatewayHTTP): Promise<boolean> {
    let known = this.revisions.get(chat.storedId)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const revision = known ?? (await this.snapshot(chat, http))
        const receipt = await http<{ revision?: unknown }>(path(chat), {
          method: 'PATCH',
          body: { unread, request_id: randomUuid(), expected_revision: revision, profile: chat.profile }
        })
        if (typeof receipt?.revision === 'number') this.revisions.set(chat.storedId, receipt.revision)
        return true
      } catch (error) {
        if (error instanceof GatewayHTTPFailure && error.status === 409 && error.says('revision_conflict')) {
          known = undefined
          continue
        }
        this.note(error)
        return false
      }
    }
    return false
  }

  private run(operation: () => Promise<void>) {
    const task = operation().finally(() => {
      this.work = this.work.filter((item) => item !== task)
    })
    this.work.push(task)
  }

  /** Waits for every request so far, and those they lead to, for tests. */
  async settled() {
    while (this.work.length) await Promise.all([...this.work])
  }

  // MARK: - The gateway

  private async snapshot(chat: ReadableChat, http: GatewayHTTP): Promise<number> {
    const snapshot = await http<{ runtime_revision?: unknown }>(`${path(chat)}/mutation-snapshot?profile=${escape(chat.profile)}`)
    if (typeof snapshot?.runtime_revision !== 'number') throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
    return snapshot.runtime_revision
  }

  /** A gateway without the routes or the `unread` field turns this off; anything else is temporary and the next change or reply tries again. */
  private note(error: unknown) {
    if (error instanceof GatewayHTTPFailure && [400, 404, 405, 422].includes(error.status)) this.isUnsupported = true
  }

  /** Forgets everything on signing out or switching gateways. */
  reset() {
    this.revisions.clear()
    this.stale.clear()
    this.lastSweep = null
    this.isUnsupported = false
  }

  /** Reconnected: the gateway may have been updated, so it's asked again whether it keeps read times. A revision still says whether a chat changed, so they're kept. */
  reconnected() {
    this.isUnsupported = false
    this.lastSweep = null
  }
}

function path(chat: ReadableChat): string {
  return `/api/sessions/${escape(chat.storedId)}`
}

/** The parts of `GET /api/sessions/{id}` used here. `last_read_at` is null until the chat was first marked. */
function readRecord(body: unknown): SessionRecord {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const hasReadTime = Object.prototype.hasOwnProperty.call(record, 'last_read_at')
  return { hasReadTime, lastReadAt: typeof record.last_read_at === 'number' ? record.last_read_at : null }
}
