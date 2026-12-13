/**
 * Port of HermesKit/Routines/RoutineInbox.swift: routine results filed in each Bot's Inbox
 * (`deliver: inbox`, Hermes 0.23.6 and later). A result is the run's own session: Hermes copies
 * nothing, and its read state is that session's, shared by every app. Hidden on a gateway without
 * `inbox.list`. The Mac's notification for a new result isn't ported: the web's notifications are
 * another feature's.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describeError } from '@/gateway/errors'
import { field, isObject, nonBlank, str } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { resumeBotChat, type Opened } from '@/model/chat/botChat'
import { plainMarkdown } from '@/model/chat/agentAlert'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { attachToGateways } from '@/model/gateway/attachments'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { Disconnected, escapePart, type HTTPSource } from '@/model/profile/http'
import { routineGroups } from '@/model/routines/groups'
import { InboxChat } from '@/model/routines/inboxChat'
import { parseStoredMessage } from '@/model/routines/run'

export interface InboxResult {
  /** The Bot's profile. */
  profile: string
  /** The run's session: what opening and replying use. */
  sessionId: string
  routineId: string
  routineName: string
  /** When it was filed, in ms. */
  delivered: number
  /** The start of its last reply, as Hermes keeps it. */
  preview: string
  unread: boolean
  /** Still running: Hermes keeps it read-only until it ends. */
  running: boolean
}

export const resultId = (result: Pick<InboxResult, 'profile' | 'sessionId'>) => `${result.profile}/${result.sessionId}`

/** One `inbox.list` item. */
export function parseInboxResult(row: unknown, profile: string): InboxResult | null {
  if (!isObject(row)) return null
  const sessionId = nonBlank(str(row.session_id))
  if (sessionId === undefined || typeof row.delivered_at !== 'number') return null
  return {
    profile,
    sessionId,
    routineId: str(row.job_id) ?? '',
    routineName: nonBlank(str(row.job_name)) ?? 'Routine',
    delivered: row.delivered_at * 1000,
    preview: str(row.preview) ?? '',
    unread: row.unread === true,
    running: row.running === true
  }
}

/** The outcome in one line, for the list. */
export function resultLine(result: InboxResult): string {
  if (result.running) return 'Still running.'
  const plain = plainMarkdown(result.preview)
  return plain === '' ? 'Finished with nothing to say.' : plain
}

/** Where the Inbox is read and marked: the gateway's `inbox.*` calls, or the demo. */
export interface InboxBackend {
  /** The profile's results, newest first; `null` when the gateway has no Inbox. */
  list(profile: string): Promise<InboxResult[] | null>
  mark(result: InboxResult, read: boolean): Promise<void>
  /** The run's messages, read without attaching to it. */
  messages(result: InboxResult): Promise<HistoryMessage[]>
  /** Attaches to the run's session, to reply in it. */
  attach(result: InboxResult): Promise<Opened>
  /** Sends a reply in the attached session. The demo answers here; the gateway's answer arrives as events. */
  submit(text: string, sessionId: string): Promise<string | null>
  detach(sessionId: string): Promise<void>
}

/** A run's stored message, as the chat's history reads it. */
export function storedHistory(row: unknown): HistoryMessage | null {
  const message = parseStoredMessage(row)
  if (!message) return null
  return {
    role: message.role,
    reactions: [],
    ...(message.text === undefined ? {} : { text: message.text }),
    ...(message.toolName === undefined ? {} : { name: message.toolName }),
    ...(message.timestamp === undefined ? {} : { timestamp: message.timestamp / 1000 }),
    ...(message.displayKind === undefined ? {} : { displayKind: message.displayKind })
  }
}

/** The gateway's Inbox calls on the page's socket. */
export class GatewayInbox implements InboxBackend {
  /** The most `inbox.list` reads: it counts unread results over the same window. */
  static readonly limit = 200

  constructor(
    private readonly link: () => Link | null,
    private readonly http: HTTPSource
  ) {}

  private channel(): Link {
    const link = this.link()
    if (!link) throw new Disconnected()
    return link
  }

  async list(profile: string) {
    try {
      const page = await this.channel().request<unknown>('inbox.list', { profile, limit: GatewayInbox.limit })
      const items = field(page, 'items')
      if (!Array.isArray(items)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
      return items.map((row) => parseInboxResult(row, profile)).filter((result): result is InboxResult => result !== null)
    } catch (error) {
      // Older than the Inbox.
      if ((error as { code?: unknown } | null)?.code === -32601) return null
      throw error
    }
  }

  async mark(result: InboxResult, read: boolean) {
    await this.channel().request('inbox.read', { profile: result.profile, session_id: result.sessionId, read })
  }

  async messages(result: InboxResult) {
    const http = this.http()
    if (!http) throw new Disconnected()
    const page = await http<unknown>(`/api/sessions/${escapePart(result.sessionId)}/messages?profile=${escapePart(result.profile)}&inline_images=false`)
    const rows = field(page, 'messages')
    if (!Array.isArray(rows)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
    return rows.map(storedHistory).filter((message): message is HistoryMessage => message !== null)
  }

  async attach(result: InboxResult) {
    return resumeBotChat(result.profile, result.sessionId, this.channel())
  }

  async submit(text: string, sessionId: string) {
    await this.channel().request('prompt.submit', { session_id: sessionId, text })
    return null
  }

  async detach(sessionId: string) {
    await this.link()
      ?.request('session.close', { session_id: sessionId })
      .catch(() => undefined)
  }
}

export type InboxPhase = 'loading' | 'ready' | 'failed'

/** Every Bot's routine results filed in the Inbox, newest first, with how many are unread. */
export class RoutineInbox extends Observable {
  results: InboxResult[] = []
  phase: InboxPhase = 'loading'
  failure: string | null = null
  /** Profiles whose gateway answered `inbox.list`: the Inbox shows, and the editor offers it. */
  profiles = new Set<string>()
  /** The result open for reading and replying. */
  chat: InboxChat | null = null
  /** When the last read started, for reading with the roster. */
  readAt: number | null = null

  /** Read states written here and not yet seen in a list, by result. */
  private pending = new Map<string, boolean>()
  private reading: Promise<void> | null = null
  private again = false
  private generation = 0

  constructor(public backend: InboxBackend) {
    super()
  }

  /** Whether any Bot has an Inbox. */
  get isAvailable(): boolean {
    return this.profiles.size > 0
  }

  get unreadCount(): number {
    return this.results.filter((result) => result.unread).length
  }

  /** Reads every profile's Inbox, one at a time. A read already under way reads once more after. */
  async refresh(wanted: string[]): Promise<void> {
    this.readAt = Date.now()
    if (this.reading) {
      this.again = true
      return this.reading
    }
    const generation = this.generation
    const task = (async () => {
      do {
        this.again = false
        await this.read(wanted, generation)
      } while (this.again && this.generation === generation)
    })()
    this.reading = task
    try {
      await task
    } finally {
      if (this.generation === generation) this.reading = null
    }
  }

  private async read(wanted: string[], generation: number) {
    const found: InboxResult[] = []
    const answered = new Set<string>()
    let failure: unknown = null
    for (const profile of wanted) {
      try {
        const listed = await this.backend.list(profile)
        if (listed === null) continue
        answered.add(profile)
        found.push(...listed)
      } catch (error) {
        failure = error
        // A failed read keeps what this profile showed.
        if (this.profiles.has(profile)) {
          answered.add(profile)
          found.push(...this.results.filter((result) => result.profile === profile))
        }
      }
    }
    if (this.generation !== generation) return
    if (failure !== null && answered.size === 0 && this.phase !== 'ready') {
      if (failure instanceof Disconnected) return
      this.phase = 'failed'
      this.failure = describeError(failure)
      this.changed()
      return
    }
    this.adopt(found, answered)
  }

  adopt(found: InboxResult[], answered: Set<string>) {
    const listed = [...found]
      .sort((a, b) => b.delivered - a.delivered)
      .map((result) => {
        const written = this.pending.get(resultId(result))
        if (written === undefined) return result
        if (written === result.unread) this.pending.delete(resultId(result))
        return { ...result, unread: written }
      })
    const changed = JSON.stringify(listed) !== JSON.stringify(this.results) || [...answered].join('\n') !== [...this.profiles].join('\n') || this.phase !== 'ready'
    this.results = listed
    this.profiles = answered
    this.phase = 'ready'
    this.failure = null
    if (changed) this.changed()
  }

  /** Marks a result read or unread: at once here, and back if the gateway refuses. */
  mark(result: InboxResult, read = true) {
    const id = resultId(result)
    const current = this.results.find((item) => resultId(item) === id)
    if (!current || current.unread !== read) return
    this.setUnread(id, !read)
    this.pending.set(id, !read)
    const generation = this.generation
    this.backend.mark(result, read).catch(() => {
      if (this.generation !== generation) return
      this.pending.delete(id)
      this.setUnread(id, read)
    })
  }

  private setUnread(id: string, unread: boolean) {
    this.results = this.results.map((item) => (resultId(item) === id ? { ...item, unread } : item))
    this.changed()
  }

  /** Opens a result to read, marking it read; the one open before closes. */
  open(result: InboxResult): InboxChat {
    if (this.chat && resultId(this.chat.result) === resultId(result)) return this.chat
    this.close()
    const opened = new InboxChat(result, this.backend)
    this.chat = opened
    if (result.unread) this.mark(result)
    this.changed()
    return opened
  }

  /** Lets go of the open result, and of its session if a reply attached to it. */
  close() {
    if (!this.chat) return
    this.chat.close()
    this.chat = null
    this.changed()
  }

  /** A gateway event for the open result's session, while a reply runs there. */
  route(event: GatewayEvent): boolean {
    const session = this.chat?.sessionId
    if (!this.chat || !session || event.session_id !== session) return false
    this.chat.apply(event)
    return true
  }

  /** The socket dropped: a reply's session has to attach again. */
  detach() {
    this.chat?.detached()
  }

  /** Forgets everything: signed out, or another gateway. */
  clear() {
    this.generation++
    this.reading = null
    this.close()
    this.pending.clear()
    this.results = []
    this.profiles = new Set()
    this.phase = 'loading'
    this.readAt = null
    this.changed()
  }
}

const inboxes = new WeakMap<GatewayModel, RoutineInbox>()

/** The gateway's Inbox, made when first asked for. The demo swaps its backend (`src/demo/inbox.ts`). */
export function routineInbox(model: GatewayModel): RoutineInbox {
  let inbox = inboxes.get(model)
  if (!inbox) {
    inbox = new RoutineInbox(
      new GatewayInbox(
        () => model.onlineLink,
        () => (model.onlineLink ? model.http : null)
      )
    )
    inboxes.set(model, inbox)
  }
  return inbox
}

/** Reads every Bot's Inbox now, and tells each Bot's routines whether it has one. */
export async function refreshInbox(model: GatewayModel) {
  const inbox = routineInbox(model)
  const groups = routineGroups(model)
  await inbox.refresh(groups.map((group) => group.list.profile))
  for (const group of groups) group.list.offersInbox = inbox.profiles.has(group.list.profile)
}

// Read with the roster: every minute, as the plugin doesn't say when a run lands; every ten on a
// gateway without an Inbox, in case it's updated. `sessions.changed` reads soon after, once: a run's
// end changes its session several times in a row.
attachToGateways((model) => {
  const inbox = routineInbox(model)
  let soon: ReturnType<typeof setTimeout> | null = null
  const readSoon = (delay: number) => {
    if (soon !== null) return
    soon = setTimeout(() => {
      soon = null
      void refreshInbox(model)
    }, delay)
  }
  const offRoster = model.events.on('rosterRead', () => {
    const interval = inbox.phase === 'ready' && !inbox.isAvailable ? 600_000 : 60_000
    if (inbox.readAt === null || Date.now() - inbox.readAt >= interval) readSoon(0)
  })
  const offEvent = model.events.on('event', (event) => {
    if (inbox.route(event)) return
    if ((event.type as string) === 'sessions.changed') readSoon(1500)
  })
  // The link came back: a reply's session has to attach again.
  const offOnline = model.events.on('online', () => inbox.detach())
  return () => {
    offRoster()
    offEvent()
    offOnline()
    if (soon !== null) clearTimeout(soon)
    inbox.clear()
  }
})
