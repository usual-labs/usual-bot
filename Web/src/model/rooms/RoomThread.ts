/**
 * Port of HermesKit/Rooms/RoomThread.swift and RoomThread+Settings.swift: one room, its transcript,
 * who is answering, the approvals its Bots wait on, sending, and its lead, routing, purpose and
 * notes.
 *
 * Rooms push nothing, so a room is read by polling: `sync()` reads the log after the last event it
 * has, then the room's status. The room view calls `watch()` while it's on screen, which syncs every
 * 2 s, and the gateway model calls `sync()` when the room list shows new events
 * (`refreshRooms`). The web speaks only the canonical protocol, whose rooms take `groups.discard`.
 */
import { describeError } from '@/gateway/errors'
import { bool, field, rows, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { plainMarkdown } from '@/model/chat/agentAlert'
import type { CachedRoom } from '@/model/chat/cachedThread'
import { type ApprovalChoice, shortCommand } from '@/model/chat/prompts'
import { NewLineKeeper, type NewLine } from '@/model/chat/readState'
import { readable } from '@/model/chat/summary'
import type { Activity } from '@/model/contact'
import { Observable } from '@/model/observable'
import { parseRoomEvent, roomContactId, type RoomEvent, type RoomMember, type RoomSummary } from '@/model/rooms/room'
import type { RoomApproval } from '@/model/rooms/roomApproval'
import { type PausedDiscussion, parseRoomSettings, type RoomRouting, roomRoutings, type RoomSettings, sameSettings, settingsParams } from '@/model/rooms/roomSettings'
import { parseRoomStatus, readRoomSettings, statusMembers, waitingRequests } from '@/model/rooms/roomStatus'
import { type DemoRoomState, type PendingRoomMessage, pollEvery, type RoomContext, type RoomPhase, stopParams, userEventId } from '@/model/rooms/roomContext'
import { RoomState } from '@/model/rooms/roomState'

export { type DemoRoomState, type PendingRoomMessage, type RoomContext, type RoomPhase, userEventId } from '@/model/rooms/roomContext'

export class RoomThread extends Observable {
  readonly roomId: string
  readonly contactId: string
  name: string
  /** The transcript, from the room's log. */
  state: RoomState
  phase: RoomPhase = 'loading'
  /** Why the room couldn't load, while `phase` is `failed`. */
  failure: string | null = null
  /** Members answering right now, when the gateway names them (Hermes 0.22.4 and later). */
  working = new Set<string>()
  /** When each of `working` began (ms), where the gateway says. */
  workingSince: Record<string, number> = {}
  /** Whether any Bot is answering; older gateways report only this, not who. */
  isBusy = false
  /** Commands the room's Bots wait on, with who asked. */
  approvals: RoomApproval[] = []
  /** Turns that stopped partway, by task ID. Most can be run again; see `unretryable`. */
  retries: string[] = []
  /** Retries Hermes can only dismiss: it can't tell whether the turn finished. */
  unretryable = new Set<string>()
  /** The room's purpose, notes and who answers; `null` where the gateway's Hermes has none (before 0.23). */
  settings: RoomSettings | null = null
  /** The ways of choosing who answers that the gateway takes; empty where it has none. */
  routingModes: RoomRouting[] = []
  /** How many times one discussion can carry on past its cap; `null` where the gateway can't. */
  maxContinues: number | null = null
  /** Your messages sent but not yet back in the log. */
  pending: PendingRoomMessage[] = []
  /** A message that didn't send, for the message box to take back so its text isn't lost; set it back to `null` once taken. */
  unsent: string | null = null
  /** Member replies since you last had the room on screen. Rooms have no read time in Hermes, so this is the browser's own. */
  unreadCount = 0
  /** When you last had the room on screen, in ms. */
  lastViewed: number | null = null
  /** Whether the gateway's room service is running; rooms can't be used without it. */
  driverRunning = true

  /** Whose turn each retry is, where that could be told (`retryMember`). */
  private retryMembers = new Map<string, string>()
  /** What the gateway reported with each retry, which retrying or dismissing it must name. */
  private retryTasks = new Map<string, { member: string; generation: number }>()
  /** Pauses you answered here: carried on, or left alone until the page next loads. */
  private answeredPauses = new Set<string>()
  /** Members with a turn running or queued at the last read. */
  private lastLive = new Set<string>()
  private syncing = false
  private announcedRequests = new Set<string>()
  /** The newest message as the sidebar showed it, until the log is read. */
  private cachedPreview: string | null = null
  private newLines = new NewLineKeeper()
  private visible = false
  private demo: DemoRoomState | null = null
  private told = ''
  private disposed = false

  constructor(
    readonly context: RoomContext,
    summary: RoomSummary,
    cached?: CachedRoom
  ) {
    super()
    this.roomId = summary.id
    this.contactId = roomContactId(summary.id)
    this.name = summary.name
    this.state = new RoomState(summary.members)
    if (cached) {
      this.lastViewed = cached.lastViewed ?? null
      this.unreadCount = cached.unreadCount
      this.cachedPreview = cached.preview ?? null
    }
  }

  get members(): RoomMember[] {
    return this.state.members
  }

  /** Where the NEW line goes. */
  get newLine(): NewLine | null {
    return this.newLines.line
  }

  /** Waiting on you: an approval, or a reply that stopped partway. */
  get needsYou(): boolean {
    return this.approvals.length > 0 || this.retries.length > 0 || this.demo?.needsYou === true
  }

  get activity(): Activity {
    if (this.needsYou) return 'needsYou'
    return this.isBusy || this.pending.length > 0 || this.demo?.working === true ? 'working' : 'idle'
  }

  /** The newest message, for the sidebar. */
  get preview(): string | null {
    for (let index = this.state.items.length - 1; index >= 0; index--) {
      const content = this.state.items[index].content
      if (content.kind === 'user') return readable(content.text)
      if (content.kind === 'member') return `${this.state.name(content.id)}: ${readable(content.text)}`
    }
    return this.cachedPreview
  }

  /** The last event applied; the room list compares it with the room's newest. */
  get cursor(): number {
    return this.state.cursor
  }

  get isVisible(): boolean {
    return this.visible
  }

  set isVisible(visible: boolean) {
    const was = this.visible
    this.visible = visible
    if (!visible) return
    if (!was) this.newLines.cameOnScreen(this.unreadCount, this.lastViewed)
    this.markViewed()
  }

  /** The room was opened: a NEW line from an earlier visit goes. */
  opened() {
    this.newLines.opened()
    this.changed()
  }

  markViewed() {
    this.lastViewed = Date.now()
    if (this.unreadCount === 0) return
    this.unreadCount = 0
    this.update()
  }

  /** The room list's newest word on this room. */
  update(summary?: RoomSummary) {
    if (summary) this.name = summary.name
    const told = `${this.activity}|${this.unreadCount}|${this.preview}`
    if (told !== this.told) {
      this.told = told
      this.context.sidebarChanged()
    }
    this.changed()
  }

  adoptName(name: string) {
    this.name = name
    this.update()
  }

  addNotice(text: string) {
    this.state.addNotice(text)
    this.update()
  }

  // MARK: - Reading

  /** Syncs now and every 2 s until the returned function is called: the room view's, while the room is on screen. */
  watch(): () => void {
    return pollEvery(2000, () => this.sync())
  }

  /** Reads new events and the room's status. Safe to call often; overlapping calls are skipped. */
  async sync(): Promise<void> {
    const link = this.context.link()
    if (this.syncing || this.disposed) return
    if (!link) {
      // The demo has no gateway: its room is shown as it is.
      if (this.context.isDemo && this.phase === 'loading') {
        this.phase = 'ready'
        this.update()
      }
      return
    }
    this.syncing = true
    const before = this.fingerprint()
    try {
      let hasMore = true
      let newReplies = 0
      while (hasMore) {
        const page = await link.request('groups.log', { room_id: this.roomId, since_seq: this.cursor, limit: 200 })
        const events = rows(field(page, 'events')).map(parseRoomEvent).filter((event): event is RoomEvent => event !== null)
        newReplies += events.filter((event) => event.kind === 'message.member' && this.isNew(event)).length
        if (events.length > 0) this.state.apply(events)
        hasMore = bool(field(page, 'has_more')) === true && events.length > 0
      }
      if (this.pending.some((message) => this.state.seenEventIds.has(message.eventId))) {
        this.pending = this.pending.filter((message) => !this.state.seenEventIds.has(message.eventId))
      }
      if (this.phase === 'ready' && !this.visible && newReplies > 0) {
        this.unreadCount += newReplies
        this.announceNewestReply()
      }
      // The first load sets the baseline: replies from before this browser saw the room aren't new.
      if (this.visible || this.lastViewed === null) this.lastViewed = Date.now()
      if (this.visible) this.unreadCount = 0
      await this.readStatus(link)
      this.announceRequests()
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
      console.error('[usual-bot] Room sync failed', describeError(error))
    } finally {
      this.syncing = false
    }
    // An empty read every 2 s mustn't redraw the open room.
    if (this.fingerprint() !== before) this.update()
  }

  /** What a view shows, cheaply: a read that changes none of it tells nobody. */
  private fingerprint(): string {
    const { phase, failure, isBusy, approvals, retries, unretryable, pending, settings, routingModes, maxContinues, driverRunning, unreadCount } = this
    const room = [this.state.cursor, this.state.items.length, this.state.members, this.state.pause?.id, this.state.choosingLead]
    const status = [[...this.working], this.workingSince, isBusy, approvals.map((approval) => approval.id), retries, [...unretryable], pending.length, driverRunning]
    return JSON.stringify([phase, failure, room, status, settings, routingModes, maxContinues, unreadCount])
  }

  /** A reply counts as unread when it arrived after you last looked; the first load of a room this browser never showed counts nothing. */
  private isNew(event: RoomEvent): boolean {
    return this.lastViewed !== null && event.createdAt !== null && event.createdAt > this.lastViewed
  }

  private announceNewestReply() {
    for (let index = this.state.items.length - 1; index >= 0; index--) {
      const content = this.state.items[index].content
      if (content.kind !== 'member') continue
      this.context.alert({ id: uuid(), kind: 'message', subtitle: this.state.name(content.id), preview: plainMarkdown(content.text) })
      return
    }
  }

  /** Alerts about what's newly waiting on you, and takes back what no longer is. */
  private announceRequests() {
    const waiting = waitingRequests(this.approvals, this.retries, this.unretryable, (taskId) => this.retryMember(taskId), (id) => this.state.name(id))
    for (const request of waiting) {
      if (!this.announcedRequests.has(request.id) && !this.visible) this.context.alert({ id: request.id, kind: 'needsYou', preview: request.text })
    }
    const ids = new Set(waiting.map((request) => request.id))
    for (const id of this.announcedRequests) if (!ids.has(id)) this.context.alertWithdrawn(id)
    this.announcedRequests = ids
  }

  private async readStatus(link: Link) {
    const result = await link.request('groups.state', { room_id: this.roomId })
    const members = statusMembers(result)
    if (members.length > 0 && JSON.stringify(members) !== JSON.stringify(this.state.members)) this.state.replaceMembers(members)
    this.readSettings(result)
    // The gateway leaves the status out when its room service isn't running.
    const status = parseRoomStatus(result)
    const retries = status?.retries ?? []
    const earlier = new Set(this.retries)
    this.driverRunning = status?.running ?? false
    this.working = status?.working ?? new Set()
    this.workingSince = status?.workingSince ?? {}
    this.isBusy = status?.isBusy ?? false
    this.approvals = status?.approvals ?? []
    this.retries = retries.map((action) => action.taskId)
    this.unretryable = new Set(retries.filter((action) => action.dismissOnly).map((action) => action.taskId))
    this.retryTasks = new Map(retries.flatMap((action) => (action.task ? [[action.taskId, action.task] as const] : [])))
    const live = status?.live ?? new Set<string>()
    this.noteWhoseRetries(
      this.retries.filter((id) => !earlier.has(id)),
      [...this.lastLive].filter((id) => !live.has(id))
    )
    this.lastLive = live
  }

  /** A retry names only its task. One that appears just as one member stops answering is that member's; with more at once, there's no telling which is whose. */
  private noteWhoseRetries(added: string[], stopped: string[]) {
    this.retryMembers = new Map([...this.retryMembers].filter(([taskId]) => this.retries.includes(taskId)))
    if (added.length === 1 && stopped.length === 1) this.retryMembers.set(added[0], stopped[0])
  }

  /** The member whose turn `taskId` is, when it could be told. */
  retryMember(taskId: string): string | null {
    return this.retryMembers.get(taskId) ?? null
  }

  /** Dismissing `taskId` also stops every other turn running or waiting in the room: only where the gateway didn't say whose turn it is. */
  dismissStopsOthers(taskId: string): boolean {
    return !this.retryTasks.has(taskId)
  }

  // MARK: - Your actions

  get canSend(): boolean {
    return this.phase === 'ready' && this.driverRunning && this.context.link() !== null
  }

  /** Sends a message to the room. Without @mentions every member answers (or the room's routing picks); with them, only those named. */
  send(text: string) {
    const words = text.trim()
    const link = this.context.link()
    if (!this.canSend || words === '' || !link) return
    const clientId = uuid().toLowerCase()
    this.pending = [...this.pending, { id: clientId, text: words, eventId: userEventId(clientId) }]
    this.update()
    void link.request('groups.send', { room_id: this.roomId, event_id: clientId, payload: { text: words, thread_id: clientId } }).then(
      () => this.sync(),
      (error) => {
        this.pending = this.pending.filter((message) => message.id !== clientId)
        this.unsent = words
        this.addNotice(`Your message didn’t send, so it’s back in the message box: ${describeError(error)}`)
      }
    )
  }

  /** Asks every Bot in the room to stop. */
  stop() {
    const link = this.context.link()
    if (!link) return
    void link.request('groups.stop', stopParams(this.roomId)).then(
      () => this.sync(),
      (error) => this.addNotice(describeError(error))
    )
  }

  /** Answers a Bot's approval request. Rooms offer only `once` and `deny`. */
  answer(approval: RoomApproval, choice: ApprovalChoice) {
    const link = this.context.link()
    if (!link && !this.context.isDemo) return
    this.approvals = this.approvals.filter((item) => item.id !== approval.id)
    this.state.addAnswered({ command: shortCommand(approval.prompt), choice, asker: this.state.name(approval.memberId), subject: approval.prompt.kind ?? 'command' })
    this.update()
    // The demo's answer stays here.
    if (!link) return
    const params = {
      room_id: this.roomId,
      member_id: approval.memberId,
      task_id: approval.taskId,
      execution_generation: approval.executionGeneration,
      choice,
      request_id: approval.prompt.id
    }
    void link
      .request('groups.approve', params)
      .catch((error) => this.addNotice(describeError(error)))
      .then(() => this.sync())
  }

  /** Runs a turn that stopped partway again. */
  retry(taskId: string) {
    this.settle(taskId, 'The reply wasn’t tried again', (link) => link.request('groups.retry', this.taskParams(taskId)))
  }

  /** Gives up on a turn that stopped partway. Without what the gateway reported with it, this is `groups.stop`, which also stops any other turn running or waiting in the room. */
  dismiss(taskId: string) {
    this.settle(taskId, 'The reply wasn’t dismissed', (link) =>
      this.dismissStopsOthers(taskId) ? link.request('groups.stop', stopParams(this.roomId)) : link.request('groups.discard', this.taskParams(taskId))
    )
  }

  private settle(taskId: string, failed: string, call: (link: Link) => Promise<unknown>) {
    this.retries = this.retries.filter((id) => id !== taskId)
    this.update()
    const link = this.context.link()
    if (!link) return
    void call(link)
      .catch((error) => this.addNotice(`${failed}: ${describeError(error)}`))
      .then(() => this.sync())
  }

  /** The room, task and, where the gateway reported them, the member and turn a retry names. */
  private taskParams(taskId: string): Record<string, unknown> {
    const task = this.retryTasks.get(taskId)
    return { room_id: this.roomId, task_id: taskId, ...(task ? { member_id: task.member, execution_generation: task.generation } : {}) }
  }

  async rename(name: string, link: Link) {
    await link.request('groups.rename', { room_id: this.roomId, event_id: uuid().toLowerCase(), name })
  }

  async disband(link: Link) {
    await link.request('groups.disband', stopParams(this.roomId))
  }

  // MARK: - Settings (RoomThread+Settings.swift)

  /** `groups.state`'s `context`, and the routing the room service takes (`readRoomSettings`). */
  readSettings(result: unknown) {
    const read = readRoomSettings(result)
    this.settings = read.settings
    this.routingModes = read.routingModes
    this.maxContinues = read.maxContinues
  }

  /** The lead's member ID, while the lead picks who answers. */
  get leadId(): string | null {
    return this.settings?.routing === 'lead' ? this.settings.leadId : null
  }

  /** Saves the room's settings for everyone in it. Members see them from the next message. */
  async save(changed: RoomSettings, link: Link) {
    const result = await link.request('groups.context', settingsParams(changed, this.roomId, this.routingModes.length > 0))
    const context = field(result, 'context')
    this.settings = context === undefined ? changed : parseRoomSettings(context)
    this.update()
  }

  /** The same with no gateway, for the demo. */
  adopt(changed: RoomSettings) {
    if (sameSettings(changed, this.settings)) return
    this.settings = changed
    this.update()
  }

  /** The discussion paused at its cap, while it can still carry on. */
  get pause(): PausedDiscussion | null {
    const pause = this.state.pause
    if (!pause || this.maxContinues === null || pause.grant > this.maxContinues || this.answeredPauses.has(pause.id)) return null
    return pause
  }

  /** How many more times `pause` can carry on, this one included. */
  continuesLeft(pause: PausedDiscussion): number {
    return Math.max((this.maxContinues ?? 0) - pause.grant + 1, 0)
  }

  /** Lets the Bots carry on a discussion the gateway paused at its cap, for one more budget. */
  carryOn(pause: PausedDiscussion) {
    const link = this.context.link()
    if (!link) return
    this.answeredPauses.add(pause.id)
    this.update()
    void link
      .request('groups.continue', { room_id: this.roomId, discussion_event_id: pause.discussionId })
      .catch((error) => {
        this.answeredPauses.delete(pause.id)
        this.addNotice(`The discussion didn’t carry on: ${describeError(error)}`)
      })
      .then(() => this.sync())
  }

  /** Leaves a paused discussion where it stopped. Nothing is told to the gateway: the offer only goes from this browser, until the page next loads. */
  leavePaused(pause: PausedDiscussion) {
    this.answeredPauses.add(pause.id)
    this.update()
  }

  // MARK: - The app model

  cacheEntry(): CachedRoom {
    return { lastViewed: this.lastViewed, unreadCount: this.unreadCount, preview: this.preview }
  }

  dispose(): void {
    this.disposed = true
  }

  /** The demo's sidebar states, for a room without events. */
  showDemo(state: DemoRoomState) {
    this.demo = { ...this.demo, ...state }
    this.phase = 'ready'
    if (state.preview !== undefined) this.cachedPreview = state.preview
    if (state.unreadCount !== undefined) this.unreadCount = state.unreadCount
    this.update()
  }

  /** The demo and tests: a room already showing `events` (Swift's `RoomThread.sample`). */
  showDemoRoom(events: unknown[], settings: RoomSettings | null = null, options: { maxContinues?: number; retries?: Record<string, string | null> } = {}) {
    this.settings = settings
    this.routingModes = settings === null ? [] : [...roomRoutings]
    this.maxContinues = options.maxContinues ?? null
    this.state.apply(events.map(parseRoomEvent).filter((event): event is RoomEvent => event !== null))
    const retries = options.retries ?? {}
    this.retries = Object.keys(retries).sort()
    this.retryMembers = new Map(Object.entries(retries).flatMap(([taskId, member]) => (member === null ? [] : [[taskId, member] as const])))
    this.phase = 'ready'
    this.update()
  }
}
