/**
 * Port of HermesKit/Chat/ChatThread.swift (what the app model and the sidebar read) and
 * ChatThread+ReadState.swift (Mark as Unread, Mark as Read, reads from other devices).
 *
 * One Bot's chat. The app model makes one per Bot that has a chat (`GatewayModel.thread`), keeps
 * it across roster reads like the Mac's thread cache, opens it while the link is up, routes the
 * gateway's events and requests to it, and saves `cacheEntry()` in the offline copy.
 *
 * This is the seam the chat port builds on: it fills in the transcript, opening, sending and the
 * rest, and may change anything private, but keeps every public member below and calls
 * `summaryChanged` / `sidebarChanged` when what the sidebar shows changes.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { ServerRequest } from '@vendor/hermes/json-rpc-channel'
import type { Link } from '@/gateway/link'
import type { Activity } from '@/model/contact'
import type { AgentAlert, CachedThread } from '@/model/chat/cachedThread'
import { findReturnPoint, type NewLine, NewLineKeeper, type ReadableItem, type ReturnPoint, returnPointFor } from '@/model/chat/readState'
import { emptySummary, sameSummary, type SidebarSummary } from '@/model/chat/sidebarSummary'
import { Observable } from '@/model/observable'

/** What a chat gets from its gateway's model. Made by `GatewayModel`; tests make their own. */
export interface ThreadContext {
  readonly gatewayId: string
  /** The demo never connects: a chat there answers with a scripted reply. */
  readonly isDemo: boolean
  /** The socket while the gateway is online, else `null`. Every call about the chat carries `profile()`. */
  link(): Link | null
  /** The Bot's profile name. */
  profile(): string
  /** You've just seen this chat's replies so far, so the gateway can hear of it (`ReadSync.markRead`). */
  wasRead(): void
  /** An open finished, either way, so another chat can start opening. */
  openEnded(): void
  /** Takes the events for a session that came before this chat attached to it. */
  earlyEvents(sessionId: string): GatewayEvent[]
  /** What the sidebar shows of this chat changed: summary, unread count, mark or activity. */
  sidebarChanged(): void
  /** A reply or a request you aren't looking at, for notifications. */
  alert(alert: AgentAlert): void
  /** A request alerted about is over, by its alert's ID. */
  alertWithdrawn(id: string): void
  /** The chat is open under this stored session ID: the plugin hears it's one of Usual Bot's (`UsualPlugin.noteChat`). */
  chatOpened(sessionId: string): void
}

export type ThreadPhase = 'loading' | 'ready' | 'failed'

/** What the demo shows without a transcript: the sidebar's states. */
export interface DemoThreadState {
  unreadCount?: number
  needsYou?: boolean
  working?: boolean
  markedUnread?: boolean
  summary?: Partial<SidebarSummary>
}

export class ChatThread extends Observable {
  readonly contactId: string
  phase: ThreadPhase = 'loading'
  /** Why the chat couldn't load, while `phase` is `failed`. */
  failure: string | null = null
  /** What the sidebar shows of this chat. It changes only when that does (`summaryChanged`). */
  sidebar: SidebarSummary = emptySummary
  /** Replies since you last had this chat on screen. */
  unreadCount = 0
  /** When you last had this chat on screen, or read it on another device (`adoptRead`), in ms. Replies after it count as unread. */
  lastViewed: number | null = null
  /** How far the gateway knows this chat was read, on any device (`ReadSync`). */
  readOnGateway: number | null = null
  /** The gateway holds this chat's read time as 0, Hermes's "unread" (`ReadSync`). */
  unreadOnGateway = false
  /** When the chat was marked unread, here or on another device. Until you open it again it shows unread, with no count, even while on screen. */
  markedUnreadAt: number | null = null
  /** The message Mark as Unread was chosen on, in this browser, which opening the chat goes back to. */
  returnPoint: ReturnPoint | null = null
  /** The live session the gateway routes this chat's events to; `null` while offline or not open yet. */
  sessionId: string | null = null
  /** Where the NEW line goes. */
  protected newLines = new NewLineKeeper()
  private visible = false
  private demo: DemoThreadState | null = null

  constructor(
    readonly context: ThreadContext,
    contactId: string,
    cached?: CachedThread
  ) {
    super()
    this.contactId = contactId
    if (cached) {
      // Show the last known chat straight away; it's replaced once the gateway answers.
      this.lastViewed = cached.lastViewed ?? null
      this.unreadCount = cached.unreadCount
      this.markedUnreadAt = cached.markedUnreadAt ?? null
      this.returnPoint = cached.returnPoint ?? null
      if (cached.summary) this.sidebar = cached.summary
      this.phase = 'ready'
    }
  }

  // MARK: - What the sidebar reads

  get newLine(): NewLine | null {
    return this.newLines.line
  }

  /** Marked unread, here or on another device: shown unread, with no count unless replies came. */
  get isMarkedUnread(): boolean {
    return this.markedUnreadAt !== null
  }

  /** Waiting on you: an approval, a question, a secret, a vault prompt or an app to connect. The chat port overrides this. */
  get needsYou(): boolean {
    return this.demo?.needsYou === true
  }

  /** Anything the Bot is doing in this chat, in the foreground or not. The chat port overrides this. */
  get isBusy(): boolean {
    return this.sidebar.isRunning || this.sidebar.helperRunning || this.demo?.working === true
  }

  /** What the sidebar shows for this Bot. */
  get activity(): Activity {
    if (this.needsYou) return 'needsYou'
    return this.isBusy ? 'working' : 'idle'
  }

  /** Attached to the gateway, so messages can be sent. */
  get isAttached(): boolean {
    return this.sessionId !== null
  }

  /** Not attached, though nothing went wrong: opening, or waiting for the link. */
  get isCatchingUp(): boolean {
    return this.phase !== 'failed' && this.sessionId === null
  }

  /** Opening is under way. The chat port overrides this. */
  get isOpening(): boolean {
    return false
  }

  /** `open` would start opening: not attached and not already opening. */
  get needsOpening(): boolean {
    return this.sessionId === null && !this.isOpening
  }

  /** Set by the gateway model while this chat is on screen and you're looking at the page. */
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

  // MARK: - The gateway (the chat port fills these in)

  /** Finds or creates the Bot's Bot Chat, loads its history and attaches to its events. Safe to call repeatedly. */
  open(_knownId?: string): void {}

  /** Forgets the live session after the socket drops; what's shown stays. */
  detach(): void {
    if (this.sessionId === null) return
    this.sessionId = null
    this.changed()
  }

  /** Lets go of the live session for good (the Bot was renamed or deleted). Resolves once the gateway heard. */
  release(): Promise<void> | null {
    this.detach()
    return null
  }

  /** An event for this chat's live session. */
  apply(_event: GatewayEvent): void {}

  /** A request from the gateway for this chat's session (approval, question, secret, vault prompt). True when it's shown. */
  receive(_request: ServerRequest): boolean {
    return false
  }

  /** The transcript as read state sees it. The chat port overrides this. */
  readableItems(): ReadableItem[] {
    return []
  }

  /** What the offline copy keeps. The chat port adds its own fields. */
  cacheEntry(): CachedThread {
    return {
      summary: this.sidebar,
      lastViewed: this.lastViewed,
      unreadCount: this.unreadCount,
      markedUnreadAt: this.markedUnreadAt,
      returnPoint: this.returnPoint
    }
  }

  /** The gateway model let go of this chat (sign-out, switch, a Bot gone). */
  dispose(): void {
    this.detach()
  }

  // MARK: - Read state (ChatThread+ReadState.swift)

  /** When the newest message that counts as unread arrived: a reply or a background task's answer. */
  get newestUnreadable(): number | null {
    const items = this.readableItems()
    for (let index = items.length - 1; index >= 0; index--) {
      if (items[index].kind === 'assistant' || items[index].kind === 'background') return items[index].date ?? null
    }
    return null
  }

  /**
   * Mark as Unread. Stays until you open the chat again, even while it's on screen, and opening it
   * goes back to `item` in this browser. The gateway model tells the gateway (`ReadSync.markUnread`).
   */
  markUnread(item?: ReadableItem | null) {
    this.markedUnreadAt = Date.now()
    this.returnPoint = returnPointFor(item)
    this.sidebarChanged()
  }

  /** Mark as Read: nothing in the chat counts as unread any more, here or, through the gateway, on your other devices. */
  markRead() {
    this.markedUnreadAt = null
    this.returnPoint = null
    this.markViewed()
  }

  /**
   * The chat was opened: a mark goes, and the message it was marked from, if it's still there, is
   * where to show. Coming back to a window that already shows it isn't opening it.
   */
  opened(): ReadableItem['id'] | null {
    const target = this.returnPoint ? findReturnPoint(this.returnPoint, this.readableItems()) : null
    this.newLines.opened(target === null ? null : this.returnPoint)
    this.returnPoint = null
    if (this.isMarkedUnread) {
      this.markedUnreadAt = null
      if (this.isVisible) this.markViewed()
      else this.sidebarChanged()
    } else {
      this.changed()
    }
    return target
  }

  /** A chat marked unread stays so while on screen; opening it again (`opened`) reads it. */
  markViewed() {
    this.lastViewed = Date.now()
    this.unreadCount = 0
    if (!this.isMarkedUnread) this.context.wasRead()
    this.sidebarChanged()
  }

  /** The gateway's read time is 0: marked unread on another device, or here by a write that got there. Leaves the count alone, as Hermes gives none. */
  adoptUnread() {
    this.unreadOnGateway = true
    if (this.markedUnreadAt === null) {
      this.markedUnreadAt = Date.now()
      this.sidebarChanged()
    }
  }

  /**
   * The chat was read up to `date` (the gateway's time, ms) on another device: what came before it
   * stops counting as unread here, and a mark made before then goes. Never adds to the count.
   */
  adoptRead(date: number) {
    this.unreadOnGateway = false
    this.readOnGateway = Math.max(this.readOnGateway ?? 0, date)
    if (this.markedUnreadAt !== null && date > this.markedUnreadAt) {
      this.markedUnreadAt = null
      this.returnPoint = null
    }
    if (date > (this.lastViewed ?? 0)) {
      this.lastViewed = date
      const newer = this.readableItems().filter((item) => ['assistant', 'background', 'routine'].includes(item.kind) && (item.date ?? 0) > date)
      this.unreadCount = Math.min(this.unreadCount, newer.length)
    }
    this.sidebarChanged()
  }

  // MARK: - Telling the sidebar

  /** Sets what the sidebar shows, telling it only when that changed. */
  protected summaryChanged(summary: SidebarSummary) {
    if (sameSummary(summary, this.sidebar)) return
    this.sidebar = summary
    this.sidebarChanged()
  }

  /** Something the sidebar shows changed: this chat's views and the sidebar hear it. */
  protected sidebarChanged() {
    this.changed()
    this.context.sidebarChanged()
  }

  // MARK: - Demo

  /** The demo's states, before the chat port gives the demo real transcripts. */
  showDemo(state: DemoThreadState) {
    this.demo = { ...this.demo, ...state }
    this.phase = 'ready'
    if (state.unreadCount !== undefined) this.unreadCount = state.unreadCount
    if (state.markedUnread) this.markedUnreadAt = Date.now()
    if (state.summary) this.sidebar = { ...this.sidebar, ...state.summary }
    this.sidebarChanged()
  }
}
