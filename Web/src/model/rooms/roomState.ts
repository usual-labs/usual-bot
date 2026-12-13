/**
 * Port of HermesKit/Rooms/RoomState.swift: everything a room shows, built from its event log in
 * sequence order. `items` is replaced, never changed in place, as in a chat's `ThreadState`.
 */
import { bool, field, nonBlank, rows, str } from '@/gateway/json'
import { type AnsweredApproval, withAnswered } from '@/model/chat/answeredApproval'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { roomFailureReason } from '@/model/chat/turnFailure'
import { friendlyName } from '@/model/roster/profileRow'
import { parseRoomMember, type RoomEvent, type RoomMember } from '@/model/rooms/room'
import { type PausedDiscussion, pausedDiscussion, parseRoomSettings, type RoomSettings, roomSettings } from '@/model/rooms/roomSettings'

/** `@handle` words, matching the gateway's own mention rule. */
export function mentionsIn(text: string): string[] {
  return [...text.matchAll(/@([A-Za-z0-9][A-Za-z0-9._:-]*)/g)].map((match) => match[1])
}

const memberIds = (value: unknown): string[] => rows(value).flatMap((id) => (typeof id === 'string' ? [id] : []))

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

  constructor(members: RoomMember[]) {
    this.members = members
  }

  member(id: string): RoomMember | undefined {
    return this.members.find((member) => member.id === id)
  }

  /** Applies events after `cursor`, in order; anything at or before it was applied already. */
  apply(events: RoomEvent[]) {
    for (const event of [...events].sort((lhs, rhs) => lhs.seq - rhs.seq)) {
      if (event.seq <= this.cursor) continue
      this.applyEvent(event)
      this.cursor = event.seq
    }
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
        if (nonBlank(words) !== undefined) this.append({ kind: 'user', text: words })
        return
      }
      case 'message.member': {
        const thread = text('thread_id')
        if (thread !== undefined) this.threads.add(thread)
        const words = nonBlank(text('text'))
        if (words === undefined) return
        const author = text('member_id') ?? event.actorId ?? ''
        this.append({ kind: 'member', id: author, text: words })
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
        return this.notice('The discussion carried on')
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
        if (bool(field(payload, 'fallback')) === true) return this.notice('The room couldn’t pick who answers, so everyone will')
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
      case 'room.members_changed': {
        const members = field(payload, 'members')
        if (Array.isArray(members)) this.members = members.map(parseRoomMember).filter((member): member is RoomMember => member !== null)
        return this.notice('Members changed')
      }
      case 'room.disbanded':
        return this.notice('This room was closed')
      default:
      // turn.started/settled/reassigned, room.created and authority.claimed only move state the
      // room's status reports; they add nothing to read. A Bot that passes (settles without
      // replying) leaves no line.
    }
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
    if (limit === 'rounds') this.notice('The discussion reached its round limit')
    else if (limit === 'messages') this.notice('The discussion reached its message limit')
    else this.notice('The room reached its work limit')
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
          return 'Everyone now answers a message without an @mention'
        case 'auto':
          return 'The room now picks who answers a message without an @mention'
        case 'lead':
          return `${changed.leadId === null ? 'A Bot' : this.name(changed.leadId)} now leads, and picks who answers a message without an @mention`
      }
    }
    if (changed.purpose !== this.settings.purpose) {
      return changed.purpose === '' ? 'The room’s purpose was removed' : `The room’s purpose is now “${changed.purpose}”`
    }
    return changed.notes !== this.settings.notes ? 'The room’s notes changed' : null
  }

  /** The name a member shows. Bots use their sidebar name, resolved by the view. */
  name(memberId: string): string {
    const member = this.member(memberId)
    if (!member) return memberId
    return member.displayName ?? friendlyName(member.profile ?? member.handle)
  }

  /** Members @mentioned in a reply, in room order: the gateway routes the next round to them. */
  mentionedMembers(text: string, author: string): string[] {
    const handles = new Set(mentionsIn(text).map((mention) => mention.toLowerCase()))
    if (handles.has('all') || handles.has('everyone')) return this.members.map((member) => member.id).filter((id) => id !== author)
    return this.members.filter((member) => handles.has(member.handle.toLowerCase()) && member.id !== author).map((member) => member.id)
  }

  addNotice(text: string) {
    this.notice(text)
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

  private append(content: Content) {
    this.items = [...this.items, { id: this.nextId, content, rowId: null, reactions: [], date: this.eventDate ?? Date.now() }]
    this.nextId += 1
  }
}
