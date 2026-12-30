/**
 * Everything a room shows, built from its event log in sequence order. `items` is replaced, never changed
 * in place, as in a chat's `ThreadState`.
 */
import { bool, field, nonBlank, rows, str } from '@/gateway/json'
import { type AnsweredApproval, withAnswered } from '@/model/chat/answeredApproval'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { roomFailureReason } from '@/model/chat/turnFailure'
import { friendlyName } from '@/model/roster/profileRow'
import { parseRoomMember, type RoomEvent, type RoomMember } from '@/model/rooms/room'
import { type RoomFile, roomFiles, RoomReplies, type RoomReplyTo } from '@/model/rooms/roomMessages'
import { type PausedDiscussion, pausedDiscussion, parseRoomSettings, type RoomSettings, roomSettings } from '@/model/rooms/roomSettings'

/** `@handle` words, matching the gateway's own mention rule. */
export function mentionsIn(text: string): string[] {
  return [...text.matchAll(/@([A-Za-z0-9][A-Za-z0-9._:-]*)/g)].map((match) => match[1])
}

const memberIds = (value: unknown): string[] => rows(value).flatMap((id) => (typeof id === 'string' ? [id] : []))
const andList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

type Entry = { kind: 'event'; event: RoomEvent } | { kind: 'notice'; text: string; detail?: string; date: number }

const sameNames = (lhs: ReadonlyMap<string, string>, rhs: ReadonlyMap<string, string>) => lhs.size === rhs.size && [...lhs].every(([key, value]) => rhs.get(key) === value)

export class RoomState {
  items: readonly TranscriptItem[] = []
  members: RoomMember[]
  /** The last applied sequence number; the next `groups.log` reads after it. */
  cursor = 0
  /** Event IDs of your messages, to recognise them when they come back in the log. */
  readonly seenEventIds = new Set<string>()
  /**
   * The newest message's discussion, while it's paused at its cap. A later message or a stop ends
   * the offer: Hermes takes a Continue past another thread's message, but the app shows one
   * conversation, and it has moved on.
   */
  pause: PausedDiscussion | null = null
  /** The lead, while it reads the newest message to pick who answers. Its status says only that it's running a turn. */
  choosingLead: string | null = null
  private nextId = 0
  /** The routing and lead as the log has them, to say what a change changed. */
  private settings: RoomSettings = roomSettings()
  /** Threads a message was already sent in: a message in one skips routing. */
  private readonly threads = new Set<string>()
  /** The newest message from you or a routine, by its event ID. */
  private newestMessage: string | null = null
  /** Everyone was stopped after `newestMessage`, so its discussion can't carry on. */
  private stopped = false
  /** How many times the newest message's discussion was carried on. */
  private grants = 0
  /** When the event being applied happened. Set only while applying it. */
  private eventDate: number | null = null
  /** What the sidebar calls each Bot, by profile (`useNames`). */
  agentNames: ReadonlyMap<string, string> = new Map()
  /** What the items were built from, in order, to build them again under new names. */
  private history: Entry[] = []
  /** Files sent with messages, by transcript item. */
  readonly files = new Map<number, RoomFile[]>()
  /** What member replies answer. */
  private replies = new RoomReplies()
  /** Members the room had before an edit, by ID: their messages keep their names. */
  private readonly formerMembers = new Map<string, RoomMember>()

  constructor(members: RoomMember[]) {
    this.members = members
  }

  member(id: string): RoomMember | undefined {
    return this.members.find((member) => member.id === id)
  }

  /** A member, or one the room had before its members were changed. */
  anyMember(id: string): RoomMember | undefined {
    return this.member(id) ?? this.formerMembers.get(id)
  }

  /** The member a Bot was when it was last in the room, to seat it again under the same ID. */
  formerMember(profile: string): RoomMember | undefined {
    return [...this.formerMembers.values()].filter((member) => member.profile === profile).sort((lhs, rhs) => (lhs.id < rhs.id ? -1 : lhs.id > rhs.id ? 1 : 0))[0]
  }

  /** The message a member's reply answers, where the order doesn't already show it. */
  replyTo(itemId: number): RoomReplyTo | undefined {
    return this.replies.quotes.get(itemId)
  }

  /** Applies events after `cursor`, in order; anything at or before it was applied already. */
  apply(events: RoomEvent[]) {
    for (const event of [...events].sort((lhs, rhs) => lhs.seq - rhs.seq)) {
      if (event.seq <= this.cursor) continue
      this.history.push({ kind: 'event', event })
      this.applyEvent(event)
      this.cursor = event.seq
    }
  }

  /**
   * Names members as the sidebar names their Bots, by profile. Notices are text, so what's shown
   * is built again from the log: a Bot renamed later reads the same in them as on its messages.
   * The rows keep their IDs and dates. Says whether anything changed.
   */
  useNames(names: ReadonlyMap<string, string>): boolean {
    if (sameNames(names, this.agentNames)) return false
    const renamed = new RoomState(this.members)
    renamed.agentNames = names
    for (const entry of this.history) {
      if (entry.kind === 'event') {
        renamed.applyEvent(entry.event)
        renamed.cursor = entry.event.seq
      } else renamed.append({ kind: 'notice', text: entry.text, ...(entry.detail === undefined ? {} : { detail: entry.detail }) }, entry.date)
    }
    renamed.history = this.history
    // As the room's status last reported them; the log's own changes were replayed above.
    renamed.members = this.members
    Object.assign(this, renamed)
    return true
  }

  private applyEvent(event: RoomEvent) {
    this.seenEventIds.add(event.id)
    // An event with no time is dated when it arrived.
    this.eventDate = event.createdAt ?? Date.now()
    try {
      this.applyKind(event, event.payload)
    } finally {
      this.eventDate = null
    }
  }

  private applyKind(event: RoomEvent, payload: unknown) {
    const text = (key: string) => str(field(payload, key))
    const who = () => {
      const id = text('member_id')
      return id === undefined ? 'A Bot' : this.name(id)
    }
    const aboutNewest = () => text('discussion_event_id') === this.newestMessage
    switch (event.kind) {
      case 'message.user': {
        const words = text('text') ?? ''
        const thread = text('thread_id')
        this.choosingLead = this.goesToLead(words, thread, event.actorId) ? this.settings.leadId : null
        if (thread !== undefined) this.threads.add(thread)
        this.newestMessage = event.id
        this.stopped = false
        this.grants = 0
        this.pause = null
        const sent = roomFiles(field(payload, 'attachments'), event.id)
        // Files alone are a message too: the gateway takes one with no words.
        if (nonBlank(words) === undefined && sent.length === 0) return
        const itemId = this.append({ kind: 'user', text: nonBlank(words) ?? '' })
        if (sent.length > 0) this.files.set(itemId, sent)
        this.replies.user(event.id, itemId, words)
        return
      }
      case 'message.member': {
        const thread = text('thread_id')
        if (thread !== undefined) this.threads.add(thread)
        const words = nonBlank(text('text'))
        if (words === undefined) return
        const author = text('member_id') ?? event.actorId ?? ''
        const itemId = this.append({ kind: 'member', id: author, text: words })
        const sent = roomFiles(field(payload, 'attachments'), event.id)
        if (sent.length > 0) this.files.set(itemId, sent)
        const handle = this.anyMember(author)?.handle.toLowerCase()
        const round = field(payload, 'round_index')
        this.replies.member(event.id, itemId, author, words, text('discussion_event_id') ?? null, typeof round === 'number' ? round : null, (said) => {
          const mentioned = new Set(mentionsIn(said).map((mention) => mention.toLowerCase()))
          return mentioned.has('all') || mentioned.has('everyone') || (handle !== undefined && mentioned.has(handle))
        })
        const handedTo = this.mentionedMembers(words, author)
        if (handedTo.length > 0) this.notice(`${this.name(author)} handed off to ${handedTo.map((id) => this.name(id)).join(', ')}`)
        return
      }
      case 'turn.failed': {
        if (aboutNewest()) this.choosingLead = null
        const error = roomFailureReason(text('reason_code')) ?? nonBlank(text('error'))
        return this.notice(error === undefined ? `${who()} couldn’t answer` : `${who()} couldn’t answer: ${error}`)
      }
      case 'turn.cancelled': {
        if (aboutNewest()) this.choosingLead = null
        if (text('member_id') === undefined) return
        const reason = nonBlank(text('reason'))
        return this.notice(reason === undefined ? `${who()} stopped` : `${who()} stopped: ${reason}`)
      }
      case 'turn.deferred': {
        const reason = nonBlank(text('reason'))
        return this.notice(reason === undefined ? `${who()}’s turn was put off` : `${who()}’s turn was put off: ${reason}`)
      }
      case 'room.activity':
        return this.applyActivity(payload)
      case 'room.continued':
        if (aboutNewest()) {
          this.grants += 1
          this.pause = null
        }
        return this.notice('The Bots carried on')
      case 'room.context_set': {
        const changed = parseRoomSettings(payload)
        const notice = this.settingsNotice(changed)
        if (notice !== null) this.notice(notice)
        this.settings = changed
        return
      }
      case 'room.assignment':
        return this.applyAssignment(payload, aboutNewest())
      case 'room.routed': {
        const chosen = memberIds(field(payload, 'member_ids')).filter((id) => this.member(id) !== undefined)
        if (bool(field(payload, 'fallback')) === true) return this.notice('The room couldn’t pick, so everyone answers')
        if (bool(field(payload, 'everyone')) === true) return this.notice('The room picked everyone to answer')
        // A Bot that has left the room is left out rather than shown as an ID.
        if (chosen.length > 0) this.notice(`The room picked ${chosen.map((id) => this.name(id)).join(', ')} to answer`)
        return
      }
      case 'room.stop_requested':
        this.stopped = true
        this.pause = null
        this.choosingLead = null
        return this.notice('Everyone was stopped')
      case 'authority.lost':
        return this.notice('Another gateway now hosts this room')
      case 'member.unavailable': {
        const id = text('member_id') ?? event.actorId
        return this.notice(`${id === undefined ? 'A Bot' : this.name(id)} is unavailable`)
      }
      case 'room.renamed': {
        const name = nonBlank(text('name'))
        if (name !== undefined) this.notice(`Room renamed to “${name}”`)
        return
      }
      case 'room.members_changed':
        return this.applyMembersChanged(payload)
      case 'room.disbanded':
        return this.notice('This room was closed')
      default:
      // turn.started/settled/reassigned, room.created and authority.claimed only move state the
      // room's status reports; they add nothing to read. A Bot that passes (settles without
      // replying) leaves no line.
    }
  }

  private applyMembersChanged(payload: unknown) {
    // Hermes ends any discussion before a change of members: Continue has nothing to reopen, even
    // after a cap written late.
    this.stopped = true
    this.pause = null
    this.choosingLead = null
    const parse = (value: unknown) => (Array.isArray(value) ? value.map(parseRoomMember).filter((member): member is RoomMember => member !== null) : null)
    const before = parse(field(payload, 'previous_members')) ?? this.members
    for (const member of before) this.formerMembers.set(member.id, member)
    this.members = parse(field(payload, 'members')) ?? this.members
    const was = new Set(before.map((member) => member.id))
    const now = new Set(this.members.map((member) => member.id))
    const added = this.members.filter((member) => !was.has(member.id)).map((member) => this.name(member.id))
    const removed = before.filter((member) => !now.has(member.id)).map((member) => this.name(member.id))
    if (added.length > 0) this.notice(`${andList.format(added)} joined the room`)
    if (removed.length > 0) this.notice(`${andList.format(removed)} left the room`)
    if (added.length === 0 && removed.length === 0) this.notice('Members changed')
  }

  private applyActivity(payload: unknown) {
    const discussion = str(field(payload, 'discussion_event_id'))
    const isNewest = discussion !== undefined && discussion === this.newestMessage
    if (str(field(payload, 'status')) !== 'bounded') {
      if (isNewest) this.pause = null
      return
    }
    const code = str(field(payload, 'reason_code'))
    const limit = code === 'max_rounds' ? 'rounds' : code === 'max_messages' ? 'messages' : null
    if (limit === 'rounds') this.notice('The Bots paused at their round limit')
    else if (limit === 'messages') this.notice('The Bots paused at their reply limit')
    else this.notice('The Bots paused at the room’s work limit')
    if (discussion !== undefined && limit !== null && isNewest && !this.stopped) this.pause = pausedDiscussion(discussion, this.grants + 1, limit)
  }

  private applyAssignment(payload: unknown, aboutNewest: boolean) {
    if (aboutNewest) this.choosingLead = null
    const lead = str(field(payload, 'lead_member_id'))
    if (lead === undefined) return
    // Hermes falls back to the lead alone when its answer names nobody.
    const assigned = memberIds(field(payload, 'member_ids'))
    const others = assigned
      .filter((id) => id !== lead)
      .map((id) => this.name(id))
      .join(', ')
    const leadName = this.name(lead)
    if (bool(field(payload, 'fallback')) === true || others === '') this.notice(`${leadName}, the lead, is taking this`)
    else if (assigned.includes(lead)) this.notice(`${leadName}, the lead, is taking this with ${others}`)
    else this.notice(`${leadName}, the lead, gave this to ${others}`)
  }

  /**
   * Hermes's rule for a message the lead sees first (`routes_through_lead`): a lead room, a new
   * thread, nobody @mentioned, and not a routine's post.
   */
  private goesToLead(text: string, thread: string | undefined, actor: string | undefined): boolean {
    const lead = this.settings.leadId
    if (this.settings.routing !== 'lead' || lead === null || this.member(lead) === undefined) return false
    if (actor !== undefined && (actor.startsWith('cron:') || actor.startsWith('cron-notice:'))) return false
    if (thread !== undefined && this.threads.has(thread)) return false
    const handles = new Set([...this.members.map((member) => member.handle.toLowerCase()), 'all', 'everyone'])
    return !mentionsIn(text).some((mention) => handles.has(mention.toLowerCase()))
  }

  /** What a change of settings changed, in the room's own words; `null` when nothing you'd notice. */
  private settingsNotice(changed: RoomSettings): string | null {
    if (changed.routing !== this.settings.routing || changed.leadId !== this.settings.leadId) {
      switch (changed.routing) {
        case 'everyone':
          return 'Everyone answers now'
        case 'auto':
          return 'The room picks who answers now'
        case 'lead':
          return `${changed.leadId === null ? 'A Bot' : this.name(changed.leadId)} leads now, and picks who answers`
      }
    }
    if (changed.purpose !== this.settings.purpose) {
      return changed.purpose === '' ? 'The room’s purpose was removed' : `The room’s purpose is now “${changed.purpose}”`
    }
    return changed.notes !== this.settings.notes ? 'The room’s notes changed' : null
  }

  /** The name a member shows: its Bot's sidebar name where it's on this gateway, else the room's. */
  name(memberId: string): string {
    const member = this.anyMember(memberId)
    if (!member) return memberId
    const sidebar = member.profile === undefined ? undefined : this.agentNames.get(member.profile)
    return sidebar ?? member.displayName ?? friendlyName(member.profile ?? member.handle)
  }

  /** Members @mentioned in a reply, in room order: the gateway routes the next round to them. */
  mentionedMembers(text: string, author: string): string[] {
    const handles = new Set(mentionsIn(text).map((mention) => mention.toLowerCase()))
    if (handles.has('all') || handles.has('everyone')) return this.members.map((member) => member.id).filter((id) => id !== author)
    return this.members.filter((member) => handles.has(member.handle.toLowerCase()) && member.id !== author).map((member) => member.id)
  }

  addNotice(text: string, detail?: string) {
    const date = Date.now()
    const notice = { kind: 'notice' as const, text, ...(detail === undefined ? {} : { detail }) }
    this.append(notice, date)
    this.history.push({ ...notice, date })
  }

  /** Adds an answer to the newest message's approvals line (`AnsweredApproval`), or starts one. */
  addAnswered(answer: AnsweredApproval) {
    const items = withAnswered(this.items, answer)
    if (items) this.items = items
    else this.append({ kind: 'approvals', answers: [answer] })
  }

  replaceMembers(members: RoomMember[]) {
    this.members = members
  }

  private notice(text: string) {
    this.append({ kind: 'notice', text })
  }

  /** Adds an item and returns its ID. */
  private append(content: Content, date?: number): number {
    const id = this.nextId
    this.items = [...this.items, { id, content, rowId: null, reactions: [], date: date ?? this.eventDate ?? Date.now() }]
    this.nextId += 1
    return id
  }
}
