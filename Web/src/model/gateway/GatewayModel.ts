/**
 * Everything the page knows about the gateway in use: its link, the roster, the chats and rooms,
 * read state, the sidebar's arrangement, drafts and the offline copy. The Mac keeps all of this on
 * its one `AppModel` and empties it when you switch; here `AppModel` makes one `GatewayModel` for
 * the gateway in use and lets it go when you leave, which disconnects it fully (decisions.md ›
 * Gateways). What this app keeps (offline copy, drafts, folding, last chat) stays for coming back.
 * The roster loop, event routing and the offline copy live beside this file.
 */
import type { GatewaySummary } from '@shared/api'
import { api } from '@/api'
import { errorWords } from '@/gateway/errors'
import { type GatewayHTTP, gatewayHTTP } from '@/gateway/http'
import { GatewayLink, type Link } from '@/gateway/link'
import { type LinkState, linkStateOf, quietLink } from '@/gateway/linkStatus'
import { watchIdle } from '@/lib/idle'
import { page } from '@/lib/page'
import { local } from '@/lib/storage'
import { ChatThread } from '@/model/chat/ChatThread'
import type { AgentAlert, CachedRoom, CachedThread } from '@/model/chat/cachedThread'
import type { ReadableItem } from '@/model/chat/readState'
import { type Contact, profileOf } from '@/model/contact'
import { Drafts } from '@/model/drafts'
import { Emitter } from '@/model/emitter'
import { canDeleteBot, currentId, editingUnavailable, takenBotNames } from '@/model/gateway/bots'
import { attachFeatures } from '@/model/gateway/attachments'
import { attachChats, chatContext, readBotDeliveries, roomContext } from '@/model/gateway/chats'
import { LinkFollower } from '@/model/gateway/connection'
import { forgetAgent, moveAgent, RosterClock } from '@/model/gateway/roster'
import { ComeBack } from '@/model/gateway/comeBack'
import { ActivityReport, EarlyEvents, handle, route, watchPage } from '@/model/gateway/routing'
import { replayCursors } from '@/model/gateway/sessionsChanged'
import { sidebarContacts } from '@/model/gateway/sidebar'
import { GatewayStore } from '@/model/gateway/store'
import type { GatewayModelEvents, GatewayModelOptions, RoomFactory, ThreadFactory } from '@/model/gateway/types'
import { type GatewayDetails, loadGatewayDetails } from '@/model/gatewayStatus'
import { offlineCache } from '@/model/offline/OfflineCache'
import { Observable } from '@/model/observable'
import { PluginStatus } from '@/model/plugin'
import { type ReadableChat, ReadSync } from '@/model/readSync'
import { panesOf } from '@/model/pane/panes'
import { RoomThread } from '@/model/rooms/RoomThread'
import { roomContactId, type RoomSummary } from '@/model/rooms/room'
import { BotMetaWrite } from '@/model/roster/botMetaWrite'
import { BotPictures } from '@/model/roster/botPictures'
import { RosterHolds } from '@/model/roster/rosterHolds'
import { openBrowserSocket, type SocketFactory } from '@/model/screen/socket'
import type { SidebarBlock } from '@/model/sidebar/blocks'
import { SideChats } from '@/model/sideChats/SideChats'
import { isSideChatId } from '@/model/sideChats/sideChat'
import { SidebarSections } from '@/model/sidebar/SidebarSections'

export type { GatewayModelEvents, GatewayModelOptions, RoomFactory, ThreadFactory } from '@/model/gateway/types'

export class GatewayModel extends Observable {
  readonly id: string
  summary: GatewaySummary
  readonly isDemo: boolean
  /** The socket through our server's relay; `null` in the demo. Send on `onlineLink`. */
  readonly link: Link | null
  /** The gateway's HTTP API through our server; `null` in the demo. */
  readonly http: GatewayHTTP | null
  /** Opens a socket of the gateway's other than the link, by our server's address for it (`relayPath`). */
  readonly openSocket: SocketFactory
  readonly events = new Emitter<GatewayModelEvents>()

  /** The Bots and rooms the gateway reports, in its own terms. Show `sidebarContacts` instead. */
  contacts: Contact[] = []
  /** Bots hidden from the sidebar, here or in the official app. They still work; Settings lists them to show again. */
  hiddenBots: Contact[] = []
  /** Roster reads so far on any link (the offline copy doesn't count). */
  rosterReads = 0
  /** Why the last roster read failed, while the link stays up; `null` once one works. */
  rosterProblem: string | null = null
  /** Version, health and account, once Settings asked (`loadDetails`). */
  details: GatewayDetails | null = null
  /** Profiles with a routine running right now, from the routines feature: the sidebar shows them working. */
  runningRoutineProfiles = new Set<string>()
  /** The chat or room on screen (`setVisibleContact`). Its replies don't count as unread. */
  visibleContactId: string | null = null
  /** @internal The answer under way (`answerFirst`). */
  answering: { id: string; done: Promise<void> } | null = null
  /** A chat to open, from a notification or a Bot renamed while on screen. The view takes it (`takeRequest`). */
  requestedContactId: string | null = null
  /** You've stepped away from this page, though it may still be in front (away.ts). */
  isUserAway = false
  /** The page is showing, though maybe behind another app's window. */
  isPageVisible = page.isVisible
  /** You're at the page (shown and focused): `client.activity` names the chat on screen. */
  isFocused = page.isFocused
  /** @internal Another of the app's windows is in front, with this one beside or behind it (`followOtherPages`). */
  isAnotherInFront = false
  /** Hidden since you were last at it. */
  private wasHidden = !page.isVisible

  readonly sections = new SidebarSections()
  readonly drafts: Drafts
  readonly pictures = new BotPictures()
  readonly plugin = new PluginStatus()
  readonly readSync: ReadSync
  /** One chat per Bot that has one, kept across roster reads. */
  readonly threads = new Map<string, ChatThread>()
  readonly rooms = new Map<string, RoomThread>()
  /** The Bots' side chats, whose chats are theirs and not among `threads`. */
  readonly sideChats: SideChats
  /** Bots made, renamed, re-pictured or deleted here that a roster read may not show yet. */
  rosterHolds = new RosterHolds()
  /** Where Bots renamed on the gateway went, old ID to new (`currentId`). */
  readonly renamedAgents = new Map<string, string>()
  /** Counts finished room edits, so a room list read before one can't undo it. */
  roomEdits = 0
  /** Moves each time the link comes up or goes down; work for an older link stops. */
  connection = 0
  /** The demo's link state (`?demo-link-down`). */
  demoLink: LinkState | null = null

  /** @internal The offline copy and the settings every window shares. */
  readonly store: GatewayStore
  /** @internal */
  readonly rosterClock = new RosterClock()
  /** @internal */
  readonly earlyEvents = new EarlyEvents()
  /** @internal */
  readonly activity = new ActivityReport()
  /** @internal */
  readonly comeBack = new ComeBack()
  private readonly follower = new LinkFollower(this)
  private readonly makeThread: ThreadFactory
  private readonly makeRoom: RoomFactory
  private memo: { contacts: Contact[] | null; blocks: SidebarBlock[] | null } = { contacts: null, blocks: null }
  private started = false
  private cleanups: Array<() => void> = []
  private forgetting = false

  constructor(options: GatewayModelOptions) {
    super()
    this.summary = options.summary
    this.id = options.summary.id
    this.isDemo = options.isDemo ?? false
    const named = () => ({ name: this.summary.name, address: this.summary.address })
    this.link = this.isDemo ? null : (options.makeLink ?? ((id, gateway) => new GatewayLink(id, gateway)))(this.id, named)
    this.http = this.isDemo ? null : options.http === undefined ? gatewayHTTP(this.id) : options.http
    this.openSocket = options.openSocket ?? openBrowserSocket
    this.makeThread = options.makeThread ?? ((context, id, cached) => new ChatThread(context, id, cached))
    this.makeRoom = options.makeRoom ?? ((context, summary, cached) => new RoomThread(context, summary, cached))
    this.drafts = new Drafts(this.isDemo ? null : this.id)
    this.store = new GatewayStore(this, options.cache ?? offlineCache, options.sharedStore ?? { load: api.shared, save: api.saveShared })
    this.sideChats = new SideChats(this)
    this.events.on('agentMoved', ({ from, to }) => this.sideChats.moveBot(from, to))
    this.events.on('agentForgotten', (id) => this.sideChats.forgetBot(id))
    this.readSync = new ReadSync(() => (this.onlineLink ? this.http : null), () => this.readableChats)
    this.readSync.cleared = (id) => this.events.emit('alertsCleared', id)
    this.sections.saveSection = async (profile, placement) => {
      if (!this.isDemo) await BotMetaWrite.setSection(this.requireLink(), profile, placement)
    }
    this.sections.savePin = async (profile, isPinned) => {
      if (!this.isDemo) await BotMetaWrite.setPinned(this.requireLink(), profile, isPinned)
    }
    this.sections.subscribe(() => this.sidebarChanged())
    this.pictures.subscribe(() => this.changed())
    this.plugin.subscribe(() => this.changed())
  }

  // MARK: - Lifecycle

  /** Shows the offline copy, then connects. The demo is shown by `showDemo` and never connects. */
  async start() {
    if (this.started) return
    this.started = true
    if (this.isDemo || !this.link) return
    watchIdle()
    this.cleanups.push(watchPage(this, (visible, focused) => this.pageChanged(visible, focused)))
    this.cleanups.push(this.drafts.follow(), this.sideChats.follow())
    this.store.start()
    await this.store.restore()
    if (!this.started) return
    const link = this.link
    link.replayCursors = () => replayCursors(this)
    this.cleanups.push(
      link.subscribe(() => this.follower.linkChanged()),
      link.onEvent((event) => route(this, event)),
      link.onRequest((request) => handle(this, request)),
      ...attachFeatures(this)
    )
    link.start()
  }

  /** Leaves the gateway: disconnects, and saves what this app keeps for coming back. */
  stop() {
    if (!this.started) return
    this.started = false
    this.connection++
    this.rosterClock.soon()
    for (const cleanup of this.cleanups.splice(0)) cleanup()
    this.link?.stop()
    if (!this.forgetting) this.saveNow()
    this.readSync.reset()
    for (const thread of this.allThreads) thread.dispose()
    for (const room of this.rooms.values()) room.dispose()
    this.store.stop()
  }

  /** Leaves the gateway and deletes what this app kept for it: signing out, or its sign-in ended. */
  async forget() {
    this.forgetting = true
    this.store.discard()
    this.stop()
    this.events.emit('alertsCleared', null)
    this.drafts.clear()
    await GatewayStore.wipe(this.id, this.store.cache)
  }

  get isStarted() {
    return this.started
  }

  /** Writes the offline copy and drafts now, as the page goes away. */
  saveNow() {
    if (this.isDemo) return
    this.store.saveNow()
    this.drafts.save()
  }

  /** The link while it's online, else `null` (always in the demo). */
  get onlineLink(): Link | null {
    return this.link?.isOnline ? this.link : null
  }

  private requireLink(): Link {
    const link = this.onlineLink
    if (!link) throw new Error(errorWords.notConnected)
    return link
  }

  /** How the link stands, for the chat's second line, the strip above the message box and the list's pill. */
  get linkState(): LinkState {
    return this.demoLink ?? (this.link ? linkStateOf(this.link) : quietLink)
  }

  /** Drops the socket and connects again at once: Try Again. */
  reconnect() {
    this.link?.reconnect()
  }

  private pageChanged(visible: boolean, focused: boolean) {
    if (visible === this.isPageVisible && focused === this.isFocused) return
    this.isPageVisible = visible
    this.isFocused = focused
    if (!visible) this.wasHidden = true
    // A window can show before it's in front, and only then is its chat read.
    const cameBack = this.wasHidden && visible && (focused || !page.showsBehindApps)
    this.showVisibleChat()
    if (cameBack) {
      this.wasHidden = false
      this.comeBack.now(this)
    }
    this.reportActivity()
    this.changed()
  }

  // MARK: - The roster

  /** Rooms learn of new messages only from the roster read, so it comes often while one is on screen or at work. */
  get rosterWatchesRooms(): boolean {
    for (const [id, room] of this.rooms) if (this.isOnScreen(id) || room.activity !== 'idle' || room.phase !== 'ready') return true
    return false
  }

  /** Brings the next roster read forward, e.g. when a chat changed elsewhere. */
  readRosterSoon() {
    this.rosterClock.soon()
  }

  /** @internal A roster read's result (`refreshRoster`). */
  adoptRoster(agents: Contact[], hidden: Contact[], rooms: Contact[]) {
    const contacts = [...agents, ...rooms]
    this.rosterReads++
    if (JSON.stringify(contacts) === JSON.stringify(this.contacts) && JSON.stringify(hidden) === JSON.stringify(this.hiddenBots)) return
    this.contacts = contacts
    this.hiddenBots = hidden
    this.sections.reconcile(contacts)
    this.sidebarChanged()
  }

  /** @internal */
  makeRoomThread(summary: RoomSummary, cached?: CachedRoom): RoomThread {
    return this.makeRoom(roomContext(this, roomContactId(summary.id)), summary, cached)
  }

  // MARK: - The sidebar

  /** Contacts as the sidebar shows them: the roster plus each chat's live activity, unread count and newest line. */
  get sidebarContacts(): Contact[] {
    return (this.memo.contacts ??= sidebarContacts(this))
  }

  /** The sidebar's groups: pinned, each section, then the rest. */
  get blocks(): SidebarBlock[] {
    return (this.memo.blocks ??= this.sections.blocks(this.sidebarContacts))
  }

  /** `sidebarContacts` in sidebar order, without sections. */
  get orderedContacts(): Contact[] {
    return this.sections.ordered(this.sidebarContacts)
  }

  /** A chat, room, section or pin changed what the sidebar shows. */
  sidebarChanged() {
    this.memo = { contacts: null, blocks: null }
    this.changed()
  }

  /** The routines feature's word on which profiles have a routine running. */
  setRunningRoutines(profiles: Iterable<string>) {
    const next = new Set(profiles)
    if (next.size === this.runningRoutineProfiles.size && [...next].every((profile) => this.runningRoutineProfiles.has(profile))) return
    this.runningRoutineProfiles = next
    this.sidebarChanged()
  }

  // MARK: - Chats

  /** Every chat, side chats too: for what goes by session, such as the gateway's events. */
  get allThreads(): ChatThread[] {
    return [...this.threads.values(), ...this.sideChats.threads.values()]
  }

  /** A Bot or room by ID, hidden Bots included. By a side chat's ID, its Bot in that chat. */
  contact(id: string): Contact | null {
    if (isSideChatId(id)) return this.sideChats.contact(id)
    return this.contacts.find((contact) => contact.id === id) ?? this.hiddenBots.find((contact) => contact.id === id) ?? null
  }

  /** The chat with a Bot, made when first asked for. Not from a render: making one tells the sidebar. */
  thread(contact: Contact | string): ChatThread {
    const id = typeof contact === 'string' ? contact : contact.id
    let thread = this.threads.get(id) ?? this.sideChats.thread(id) ?? undefined
    if (!thread) {
      thread = this.makeChat(id)
      this.threads.set(id, thread)
      this.sidebarChanged()
    }
    return thread
  }

  existingThread(id: string): ChatThread | null {
    return this.threads.get(id) ?? this.sideChats.threads.get(id) ?? null
  }

  room(id: string): RoomThread | null {
    return this.rooms.get(id) ?? null
  }

  /** @internal */
  makeChat(id: string, cached?: CachedThread): ChatThread {
    const thread = this.makeThread(chatContext(this, id), id, cached)
    thread.isVisible = this.isShown(id)
    // What it held to send before the page last closed (`threadOutbox.ts`).
    thread.restoreOutbox(this.drafts.outbox(id))
    return thread
  }

  /** Finds or creates the Bot's Bot Chat and loads it, once the link is online. */
  openThread(contact: Contact) {
    if (!this.isDemo && !this.onlineLink) return
    this.thread(contact).open(contact.chatId)
  }

  /** The chat you're waiting on: one you're answering from its notification (`answerFirst`), else the one on screen. */
  get awaitedChatId(): string | null {
    return this.answering?.id ?? this.visibleContactId
  }

  /** That chat is still loading, or its answer hasn't gone: other requests wait, as the gateway answers in order. */
  get awaitedChatIsBusy(): boolean {
    return this.answering !== null || (this.visibleContactId !== null && this.threads.get(this.visibleContactId)?.isOpening === true)
  }

  /**
   * Answers in the chat `id` with nothing on screen, before the roster and the other chats: iOS gives
   * an answer from a notification half a minute, and with many Bots those take most of it.
   */
  async answerFirst<T>(id: string, answer: () => Promise<T>): Promise<T> {
    let finished = () => {}
    const mine = { id, done: new Promise<void>((resolve) => (finished = resolve)) }
    this.answering = mine
    try {
      return await answer()
    } finally {
      if (this.answering === mine) this.answering = null
      finished()
      this.attachChats()
    }
  }

  /** Opens the chat you're waiting on from what the last roster said, before this link reads it again. */
  attachAwaitedChat() {
    const awaited = this.contacts.find((contact) => contact.id === this.awaitedChatId)
    if (awaited?.kind === 'agent' && awaited.chatId) this.openThread(awaited)
  }

  /** Keeps every Bot's existing Bot Chat attached, the one you're waiting on first (`attachChats` in `chats.ts`). */
  attachChats(afterOpening = false) {
    attachChats(this, afterOpening)
  }

  /**
   * The chat or room on screen, or `null`; the view sets it as a chat appears and goes. A Bot's chat
   * is made and opened here, even one with no Bot Chat yet, and this app keeps it for next time.
   */
  setVisibleContact(id: string | null) {
    if (id === this.visibleContactId) return
    this.visibleContactId = id
    if (id !== null && !this.isDemo) local.set(GatewayStore.lastChatKey(this.id), id)
    const contact = id === null ? null : this.contact(id)
    if (contact?.kind === 'agent') {
      // Made even while offline: a Bot with no Bot Chat yet is then kept, and opened when the link
      // comes back (`attachChats`).
      this.thread(contact)
      this.openThread(contact)
    }
    this.showVisibleChat()
    readBotDeliveries(this)
    if (id !== null) this.events.emit('alertsCleared', id)
    // A room reads its messages with the roster, which comes often while one is on screen.
    if (id !== null && this.rooms.has(id)) this.readRosterSoon()
    this.reportActivity()
    this.changed()
  }

  /** The chat this app had open last time, if it's still listed. */
  get lastChat(): string | null {
    const id = this.isDemo ? null : local.get(GatewayStore.lastChatKey(this.id))
    return id !== null && this.contact(id) ? id : null
  }

  /** Asks the view to open a chat, e.g. from a notification. */
  requestChat(id: string) {
    const owner = this.sideChats.ownerOf(id)
    if (owner !== id) panesOf(this).open(owner, { kind: 'sideChat', id })
    this.requestedContactId = this.currentId(owner)
    this.changed()
  }

  /** The view took the request. */
  takeRequest(): string | null {
    const id = this.requestedContactId
    this.requestedContactId = null
    return id
  }

  /** Whether a chat is on screen, read or not: it's kept fresh. */
  isOnScreen(id: string): boolean {
    return this.isPageVisible && !this.isUserAway && (id === this.visibleContactId || this.sideChats.isOnScreen(id))
  }

  /**
   * Whether a chat is on screen and you're reading it: not while the page is hidden, you've stepped away from
   * it, or another app is in front, though the window still shows. Presence says the same to the gateway
   * (`presenceOf`): if they differ, your iPhone hears of a reply and this Mac doesn't.
   */
  isShown(id: string): boolean {
    return this.isOnScreen(id) && (this.isFocused || this.isAnotherInFront || !page.showsBehindApps)
  }

  /** @internal Another of the app's windows came to the front, or none is any more. */
  setAnotherInFront(isInFront: boolean) {
    if (isInFront === this.isAnotherInFront) return
    this.isAnotherInFront = isInFront
    this.showVisibleChat()
    this.changed()
  }

  /** @internal You left the page in front and went, or came back (away.ts). */
  setUserAway(away: boolean) {
    if (away === this.isUserAway) return
    this.isUserAway = away
    this.showVisibleChat()
    this.reportActivity()
    this.changed()
  }

  /**
   * Shows the chat on screen as read again, and every other as not on screen. Another chat or room
   * taking this one's place is leaving it: its NEW line goes while it's hidden. Looking away (the
   * page hidden, or no chat on screen) leaves the line.
   */
  private showVisibleChat() {
    const chats: Array<[string, { isVisible: boolean; left(): void }]> = [...this.threads, ...this.rooms, ...this.sideChats.threads]
    for (const [id, chat] of chats) {
      const shown = this.isShown(id)
      if (!shown && !chat.isVisible) continue
      const isLeft = isSideChatId(id) ? !this.sideChats.isOnScreen(id) : this.visibleContactId !== null && this.visibleContactId !== id
      const leaving = chat.isVisible && !shown && isLeft
      chat.isVisible = shown
      if (leaving) chat.left()
    }
  }

  /** @internal A side chat came into view, or went. */
  shownChatsChanged() {
    this.showVisibleChat()
    this.reportActivity()
  }

  /** Tells Hermes whether you're at this page, for the chats on screen (`client.activity`). */
  reportActivity() {
    this.activity.send(this)
  }

  /** @internal A chat or room alerted. */
  heard(alert: AgentAlert, id: string) {
    const contact = isSideChatId(id) ? this.sideChats.contact(id) : this.contacts.find((item) => item.id === id)
    if (contact) this.events.emit('alert', { contact, alert })
  }

  // MARK: - Read state

  /** The Bot Chats whose read state can be shared: Bots with a stored chat and a thread here. */
  get readableChats(): ReadableChat[] {
    return this.contacts.flatMap((contact) => {
      const thread = this.threads.get(contact.id)
      return contact.kind === 'agent' && contact.chatId && thread ? [{ thread, storedId: contact.chatId, profile: profileOf(contact) }] : []
    })
  }

  /**
   * Mark as Unread on a Bot Chat, from its row or one of its messages, which opening it in this
   * browser goes back to. Other devices and the official app see it through Hermes's read time.
   * Rooms have no read time in Hermes, so they don't offer it.
   */
  markUnread(contact: Contact, item?: ReadableItem | null) {
    if (contact.kind !== 'agent') return
    this.thread(contact).markUnread(item)
    this.readSync.markUnread(contact.id)
  }

  /** Mark as Read on a chat's row: what it has stops counting as unread, on every device. */
  markRead(contact: Contact) {
    const thread = contact.kind === 'agent' ? this.threads.get(contact.id) : undefined
    if (!thread) return
    thread.markRead()
    this.events.emit('alertsCleared', contact.id)
  }

  // MARK: - Bots

  /** Why Bots can't be made or changed right now, in words; `null` when they can. */
  get botEditingUnavailable(): string | null {
    return editingUnavailable(this, 'bots')
  }

  /** The profile names on the gateway, which a new Bot can't take. */
  get takenBotNames(): Set<string> {
    return takenBotNames(this)
  }

  /** The rooms `contact` is a member of. */
  roomsIncluding(contact: Contact): Contact[] {
    return this.contacts.filter((room) => room.kind === 'room' && room.memberIds.includes(contact.id))
  }

  /** `id` as it is now: the new ID of a Bot renamed on the gateway since, or `id` itself. */
  currentId(id: string): string {
    return currentId(this.renamedAgents, id)
  }

  /** Whether `contact` can be deleted: the main profile, `default`, can't be. */
  canDeleteBot(contact: Contact): boolean {
    return canDeleteBot(contact)
  }

  /** What this page keeps about a Bot under `old` goes under `next` (renamed on the gateway). */
  moveAgent(old: string, next: string) {
    moveAgent(this, old, next)
  }

  /** Forgets a Bot that's gone. */
  forgetAgent(id: string) {
    forgetAgent(this, id)
  }

  // MARK: - Settings

  /** Loads what Settings › Connection shows. Parts the gateway doesn't answer stay empty. */
  async loadDetails() {
    if (!this.http) return
    this.details = await loadGatewayDetails(this.id, this.http)
    this.changed()
  }

  /** Shows the demo's made-up state (`src/demo`): `apply` sets contacts, chats and rooms. */
  showDemo(apply: (model: GatewayModel) => void) {
    apply(this)
    this.rosterReads = Math.max(this.rosterReads, 1)
    this.sections.reconcile(this.contacts)
    this.sidebarChanged()
  }

  /** @internal Tells views something changed, for the files beside this one. */
  notify() {
    this.changed()
  }
}
