/**
 * Routine results filed in each Bot's Inbox (`deliver: inbox`, Hermes 0.23.6 and later). A result is the
 * run's own session: Hermes copies nothing, and its read state is that session's, shared by every app.
 * Hidden on a gateway without `inbox.list`. Each new result alerts, as the plugin doesn't push routines'
 * sessions.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describeError } from '@/gateway/errors'
import { field, isObject, nonBlank, str } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { resumeBotChat, type Opened } from '@/model/chat/botChat'
import { plainMarkdown } from '@/model/chat/agentAlert'
import { bannerText } from '@/model/chat/notificationBanner'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { profileOf } from '@/model/contact'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { attachToGateways } from '@/model/gateway/attachments'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { Disconnected, escapePart, type HTTPSource } from '@/model/profile/http'
import { routineGroups } from '@/model/routines/groups'
import { sessionsReads } from '@/model/gateway/sessionsChanged'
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
  /** Replies typed and not sent, by result: choosing another result keeps them. */
  readonly drafts = new Map<string, string>()
  /** When the last read started, for reading with the roster. */
  readAt: number | null = null
  /** Told of each unread result that arrives while the app is connected. */
  announce: ((result: InboxResult) => void) | null = null

  /** Read states written here and not yet seen in a list, by result. */
  private pending = new Map<string, boolean>()
  /** Results already seen finished. `null` until the first read: nothing older is announced. */
  private settled: Set<string> | null = null
  private reading: Promise<void> | null = null
  private again = false
  /** What a read still has to list, with what was asked for while one was under way. */
  private queued: { profiles: string[]; full: boolean } | null = null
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

  /**
   * Reads `wanted`'s Inboxes, one at a time. A full read replaces every Bot's results; one that isn't
   * (`full` false) keeps the Bots it didn't list, and doesn't put off the next full one. A read
   * already under way lists these once it finishes.
   */
  async refresh(wanted: string[], full = true): Promise<void> {
    if (full) {
      this.readAt = Date.now()
      this.queued = { full: true, profiles: wanted }
    } else if (!this.queued?.full) {
      this.queued = { full: false, profiles: [...new Set([...(this.queued?.profiles ?? []), ...wanted])] }
    }
    if (this.reading) {
      this.again = true
      return this.reading
    }
    const generation = this.generation
    const task = (async () => {
      do {
        this.again = false
        const { profiles, full: replacing } = this.queued ?? { profiles: wanted, full }
        this.queued = null
        await this.read(profiles, replacing, generation)
      } while (this.again && this.generation === generation)
    })()
    this.reading = task
    try {
      await task
    } finally {
      if (this.generation === generation) this.reading = null
    }
  }

  private async read(wanted: string[], full: boolean, generation: number) {
    const found: InboxResult[] = full ? [] : this.results.filter((result) => !wanted.includes(result.profile))
    const answered = new Set<string>(full ? [] : [...this.profiles].filter((profile) => !wanted.includes(profile)))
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
    const { settled } = this
    const arrived = settled ? listed.filter((result) => result.unread && !result.running && !settled.has(resultId(result))) : []
    this.settled = new Set([...(settled ?? []), ...listed.filter((result) => !result.running).map(resultId)])
    const changed = JSON.stringify(listed) !== JSON.stringify(this.results) || [...answered].join('\n') !== [...this.profiles].join('\n') || this.phase !== 'ready'
    this.results = listed
    this.profiles = answered
    this.phase = 'ready'
    this.failure = null
    if (changed) this.changed()
    for (const result of arrived) this.announce?.(result)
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
    this.drafts.clear()
    this.settled = null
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

/** Reads every Bot's Inbox now, or only `named` ones', and tells each Bot's routines whether it has one. */
export async function refreshInbox(model: GatewayModel, named: ReadonlySet<string> | null = null) {
  const inbox = routineInbox(model)
  const groups = routineGroups(model)
  const profiles = groups.map((group) => group.list.profile).filter((profile) => named === null || named.has(profile))
  // A profile not listed yet waits for a full read.
  if (named !== null && profiles.length === 0) return
  await inbox.refresh(profiles, named === null)
  for (const group of groups) group.list.offersInbox = inbox.profiles.has(group.list.profile)
}

/** What the notification about a result says. */
export function resultAlert(result: InboxResult): AgentAlert {
  const id = resultId(result)
  return { id: `inbox-${id}`, kind: 'routineResult', subtitle: result.routineName, preview: result.running || result.preview === '' ? resultLine(result) : bannerText(result.preview), inboxResult: id }
}

/** Alerts about a result that landed, for the Bot it's from. */
export function announceResult(model: GatewayModel, result: InboxResult) {
  const contact = [...model.contacts, ...model.hiddenBots].find((item) => item.kind === 'agent' && profileOf(item) === result.profile)
  if (contact) model.events.emit('alert', { contact, alert: resultAlert(result) })
}

// Read with the roster: every minute, as the plugin doesn't say when a run lands; every ten on a
// gateway without an Inbox, in case it's updated. `sessions.changed` reads soon after, once: a run's
// end changes its session several times in a row.
attachToGateways((model) => {
  const inbox = routineInbox(model)
  inbox.announce = (result) => announceResult(model, result)
  let soon: ReturnType<typeof setTimeout> | null = null
  let named: Set<string> | null = null
  // Changes that arrive while the read waits join it. `profiles` is null for every Bot.
  const readSoon = (delay: number, profiles: Set<string> | null = null) => {
    if (soon !== null) {
      named = named && profiles ? new Set([...named, ...profiles]) : null
      return
    }
    named = profiles
    soon = setTimeout(() => {
      soon = null
      void refreshInbox(model, named)
    }, delay)
  }
  const offRoster = model.events.on('rosterRead', () => {
    const interval = inbox.phase === 'ready' && !inbox.isAvailable ? 600_000 : 60_000
    if (inbox.readAt === null || Date.now() - inbox.readAt >= interval) readSoon(0)
  })
  const offEvent = model.events.on('event', (event) => {
    if (inbox.route(event)) return
    if ((event.type as string) !== 'sessions.changed') return
    const reads = sessionsReads(event.payload, [...model.contacts, ...model.hiddenBots].filter((contact) => contact.kind === 'agent'))
    if (reads === null) readSoon(1500)
    else if (reads.inboxProfiles.size > 0) readSoon(1500, reads.inboxProfiles)
  })
  // The link came back: a reply's session has to attach again.
  const offOnline = model.events.on('online', () => inbox.detach())
  return () => {
    offRoster()
    offEvent()
    offOnline()
    if (soon !== null) clearTimeout(soon)
    inbox.announce = null
    inbox.clear()
  }
})
