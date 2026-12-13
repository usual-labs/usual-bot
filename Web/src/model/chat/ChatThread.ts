/**
 * Port of HermesKit/Chat/ChatThread.swift (its state and what the app model and the sidebar read)
 * and ChatThread+ReadState.swift (Mark as Unread, Mark as Read, reads from other devices).
 *
 * One Bot's chat: its transcript, whether a turn is running, what it needs from you, and the actions
 * you can take. The app model makes one per Bot that has a chat (`GatewayModel.thread`), keeps it
 * across roster reads, opens it while the link is up, routes the gateway's events and requests to
 * it, and saves `cacheEntry()` in the offline copy.
 *
 * The Swift's extensions are mixins here, one file each (`threadOpening.ts`, `threadEvents.ts`,
 * `threadSending.ts`, `threadQueue.ts`, `threadEdit.ts`, `threadGoal.ts`, `threadSideWork.ts`,
 * `threadCommands.ts`, `threadPrompts.ts`, `threadConnections.ts`, `threadDemo.ts`), merged into
 * this class below. Their methods take `this: ChatThread`, so what they share is public here.
 *
 * Views read `state` (the transcript, `ThreadState`) and the lists beside it, and re-render on
 * `subscribe`. A reply's words don't tell the views: they change `state.draft` and ping `streaming`,
 * so a reply doesn't lay the chat out again a few words at a time (Swift's `applyUnseen`).
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { ServerRequest } from '@vendor/hermes/json-rpc-channel'
import type { Attachment } from '@/model/chat/attachment'
import type { BackgroundProcess } from '@/model/chat/backgroundProcess'
import type { BotDelivery } from '@/model/chat/botTalk'
import { type CachedThread, cachedItemLimit } from '@/model/chat/cachedThread'
import type { ChatModel, ChatModelProvider, ChatUsage, PromptCache } from '@/model/chat/chatModel'
import type { ConnectionCard } from '@/model/chat/connectionRequest'
import type { Goal } from '@/model/chat/goal'
import type { ApprovalPrompt, ClarifyPrompt, SecretPrompt, VaultPrompt } from '@/model/chat/prompts'
import { type BackgroundTask, cachedQueued, type QueuedMessage, type SideQuestion } from '@/model/chat/queuedMessage'
import { findReturnPoint, type NewLine, NewLineKeeper, type ReadableItem, type ReturnPoint, returnPointFor } from '@/model/chat/readState'
import { emptySummary, sameSummary, type SidebarSummary } from '@/model/chat/sidebarSummary'
import type { SlashCommand } from '@/model/chat/slashCommand'
import { summarizeState } from '@/model/chat/summary'
import { type ChatBranch, ThreadBranches } from '@/model/chat/threadBranches'
import { ThreadCommands } from '@/model/chat/threadCommands'
import { ThreadComputer } from '@/model/chat/threadComputer'
import { ThreadConnections } from '@/model/chat/threadConnections'
import { ThreadDemo } from '@/model/chat/threadDemo'
import { ThreadEdit } from '@/model/chat/threadEdit'
import { ThreadEvents } from '@/model/chat/threadEvents'
import { ThreadFailures } from '@/model/chat/threadFailures'
import { ThreadGoal } from '@/model/chat/threadGoal'
import { ThreadHeldQueue } from '@/model/chat/threadHeldQueue'
import { ThreadHelpers } from '@/model/chat/threadHelpers'
import { ThreadOpening } from '@/model/chat/threadOpening'
import { ThreadOutbox } from '@/model/chat/threadOutbox'
import { ThreadPrompts } from '@/model/chat/threadPrompts'
import { ThreadQueue } from '@/model/chat/threadQueue'
import { ThreadSending } from '@/model/chat/threadSending'
import { ThreadSideWork } from '@/model/chat/threadSideWork'
import { applyMixins, type DemoThreadState, StreamSignal, type ThreadContext, type ThreadPhase } from '@/model/chat/threadContext'
import { type BackgroundResult, ThreadState } from '@/model/chat/threadState'
import { type HistoryMessage, itemText } from '@/model/chat/transcriptItem'
import type { Activity } from '@/model/contact'
import { Observable } from '@/model/observable'

export { type DemoThreadState, StreamSignal, type ThreadContext, type ThreadPhase } from '@/model/chat/threadContext'

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export interface ChatThread
  extends ThreadOpening,
    ThreadEvents,
    ThreadSending,
    ThreadQueue,
    ThreadHeldQueue,
    ThreadOutbox,
    ThreadEdit,
    ThreadGoal,
    ThreadSideWork,
    ThreadBranches,
    ThreadCommands,
    ThreadPrompts,
    ThreadConnections,
    ThreadDemo,
    ThreadFailures,
    ThreadHelpers,
    ThreadComputer {}

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class ChatThread extends Observable {
  readonly contactId: string
  phase: ThreadPhase = 'loading'
  /** Why the chat couldn't load, while `phase` is `failed`. */
  failure: string | null = null
  /** What the sidebar shows of this chat. It changes only when that does. */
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
  /** The stored conversation the live session holds, as the last attach said; `null` before one did, and after starting over (`freshChat.ts`). */
  storedSessionId: string | null = null

  /** The transcript. Replaced, or changed and followed by `update()`. */
  state = new ThreadState()
  /** Pinged as a reply's words arrive (`state.draft`). */
  readonly streaming = new StreamSignal()
  /** Shown above the transcript, e.g. when older history couldn't be loaded. */
  banner: string | null = null
  /** Vault prompts waiting for you: unlock a password manager, save a login, enter a code. */
  vaultPrompts: VaultPrompt[] = []
  /** Commands waiting for your decision, oldest first. */
  approvals: ApprovalPrompt[] = []
  /**
   * What you allowed with “Allow in this chat”, while this page is open. Hermes has no call to read or
   * take such a grant back; it ends when the chat starts over or the gateway restarts, which the page
   * can't see, so this is what you chose, not what's in force. Not cached.
   */
  allowedInChat: string[] = []
  /** ✕ on the line above the message box hid it. The list stays in What You've Allowed. */
  hidesAllowedLine = false
  /** When the failed turn tries again by itself (ms), while it waits for a limit to lift (`threadFailures.ts`). */
  retryAt: number | null = null
  /** Hermes answers `subagent.list`, so helpers can be stopped and told things (`threadHelpers.ts`). */
  helperControls = false
  /** Helpers with a Stop or a message on its way, by ID. */
  busyHelpers = new Set<string>()
  /** The Bot's computer is on and can be opened, for its card (`computerAsk.ts`). Set by the screen's view. */
  computerReady = false
  /** The computer ask you skipped or answered, by its ID. */
  skippedComputerAsk: string | null = null
  /** Questions the Bot asked through its clarify tool, waiting for your answers. */
  questions: ClarifyPrompt[] = []
  /** Secrets and sudo passwords the gateway is waiting for. Never cached. */
  secrets: SecretPrompt[] = []
  /** Apps the Bot asked to connect, while Hermes waits on them. Kept while offline, as a sign-in may be under way. */
  connection: ConnectionCard | null = null
  /** Goes up each time the gateway's copy of the transcript replaces the one on screen. Item IDs count from the start of each copy, so a view keyed by them starts over with it. */
  transcriptLoad = 0
  /** Attachments are on their way to the gateway; the message goes out once they're there. */
  isUploading = false
  /** Images sent from this page, by their path on the gateway, so your messages can show them. Not cached. */
  sentImages = new Map<string, Blob>()
  /** Skills and commands this chat's `/` menu offers; loaded by `loadCommands()`. */
  commands: SlashCommand[] = []
  /** Text a command put back for you to edit and send (`/retry`, Edit); the message box takes it and sets this back to `null`. */
  prefill: string | null = null
  /** Files a queued message you're editing put back; the message box takes them and empties this. */
  returnedAttachments: Attachment[] = []
  /** The model this chat runs on; `null` until the gateway says. */
  model: ChatModel | null = null
  /** Where this Bot's commands run (`session.info`'s `terminal_backend`, `terminalBackendOf`); null until the gateway says. */
  terminalBackend: string | null = null
  /** The models this chat can switch to; loaded by `loadModels()`. */
  modelProviders: ChatModelProvider[] = []
  modelsLoadedAt: number | null = null
  /** Your last message is being taken back (`undo()`, `editMessage()`). */
  isRewinding = false
  /** Questions asked on the side (`/btw`), oldest first, until you dismiss them. */
  sideQuestions: SideQuestion[] = []
  /** Tasks running on fresh Bots in the background (`/bg`), oldest first. */
  backgroundTasks: BackgroundTask[] = []
  /** How full the context is and the tokens used; from `loadUsage()` and every reply. */
  usage: ChatUsage | null = null
  /** How long the provider keeps this chat's prompt cached, as Hermes last said. */
  promptCache: PromptCache | null = null
  /** This Bot's messages to other Bots that Hermes says are still unanswered; `null` until it has said (`loadBotDeliveries()`). */
  botDeliveries: BotDelivery[] | null = null
  /** The messages to other Bots this chat had sent when `botDeliveries` was asked for. */
  botDeliveriesChecked = new Set<string>()
  /** Messages waiting for the running reply to end, in the order they'll go, then any held in this browser. */
  queue: QueuedMessage[] = []
  /** The gateway holds its own queue on Stop (`hold_queue`; Hermes 1.0): its lists of what waits carry `queue_held` (`threadHeldQueue.ts`). */
  ownerHoldsQueue = false
  /** The gateway holds what's queued for your Stop, until you resume or send another message. */
  gatewayHoldsQueue = false
  /** Why Stop didn't reach Hermes, while the reply it was for runs on (`StopFailedBar`). */
  stopFailure: string | null = null
  /** A reply was stopped while messages waited in the outbox: they don't go until you send something (`threadOutbox.ts`). */
  outboxPaused = false
  /** The goal the Bot is working toward by itself, as the gateway last reported it. `null` with none. */
  goal: Goal | null = null
  /** Stop, Continue or Clear is on its way to the gateway. */
  isChangingGoal = false
  /** `compress()` is running. */
  isCompressing = false
  /** Background processes the Bot started from this chat that are still running, as `process.list` last said. */
  runningProcesses: BackgroundProcess[] = []
  /** Background processes Stop was asked for and `process.kill` hasn't answered yet, by ID. */
  stoppingProcesses = new Set<string>()
  /** The git checkouts this chat and its helpers work in (Hermes 1.0's `session.worktrees`). */
  branches: ChatBranch[] = []
  /** Goes up each time a turn ends, when an inline widget reads its page again: its Bot may have rewritten it. */
  turnsEnded = 0
  /** When this chat started loading with nothing to show, while it still is (ms). */
  loadingSince: number | null = null
  /** When this chat last let go of its live session: what it shows is the chat as of then (ms). */
  detachedAt: number | null = null
  /** The transcript holds the whole chat as the gateway last sent it, not the offline copy's last messages or an attach without the history. */
  hasFullHistory = false
  /** The gateway attached without the history, as it was over its size limit. */
  historyOmitted = false

  // What the mixins keep. Not for views.
  /** @internal */ processTimer: ReturnType<typeof setTimeout> | null = null
  /** @internal */ processGeneration = 0
  /** @internal The outbox is on its way out, one message after another. */ isSendingOutbox = false
  /** @internal The demo: this chat is reconnecting, and comes back a few seconds after you look at it or write to it. */ demoComesBack = false
  /** @internal The outbox as `context.outboxChanged` last heard it. */ toldOutbox = '[]'
  /** @internal */ branchTimer: ReturnType<typeof setTimeout> | null = null
  /** @internal */ branchGeneration = 0
  /** @internal The gateway refused `session.worktrees` since this chat last attached. */ branchesUnsupported = false
  /** @internal */ announcedRequests = new Set<string>()
  /** @internal Background tasks' answers, kept apart: the gateway's copy of the chat lacks them. Newest last. */ backgroundResults: BackgroundResult[] = []
  /** @internal The newest event seen from the live session, and the numbering it belongs to. */ lastSeq = 0
  /** @internal */ seqEpoch: string | null = null
  /** @internal `lastSeq` is a place in `seqEpoch`'s numbering, 0 included. */ seqKnown = false
  /** @internal The live session before the last drop. */ lastSessionId: string | null = null
  /** @internal */ recoveryGeneration = 0
  /** @internal Where the running turn began, when another device started it. */ elsewhereTurnStart: number | null = null
  /** @internal That turn's message, shown from the gateway's queue before its stored row could be read. */ elsewherePrompt: { itemId: number; text: string } | null = null
  /** @internal Submission IDs of messages sent as turns, not queued. */ sentDirectly = new Set<string>()
  /** @internal Queued messages taken back, or on their way back: the gateway's lists may still have them. */ takenBack = new Set<string>()
  /** @internal The running turn is a widget's prompt: its reply doesn't alert. */ widgetTurnRunning = false
  /** @internal Turns Hermes has queued to carry the goal on, by admission ID. */ goalContinuations: string[] = []
  /** @internal */ isCheckingGoal = false
  /** @internal Counts the goal snapshots taken in, so a slow read can't replace a newer update. */ goalUpdates = 0
  /** @internal Requests as the link handed them over, to answer through when the link can't by ID (tests' fake). */ liveRequests = new Map<string, ServerRequest>()
  /** @internal */ openGeneration = 0
  /** @internal */ openInFlight = false
  /** @internal */ openRetry: ReturnType<typeof setTimeout> | null = null
  /** @internal */ openFailures = 0
  /** @internal Catching up left the chat wrong once: the next open loads it in full. */ forcesFullOpen = false
  /** @internal The session of a chat moved here from another ID letting go of it, which opening waits for. */ released: Promise<void> | null = null
  /** @internal The demo: a sent message gets a scripted reply. */ playsDemoReplies = false
  /** @internal The demo: a widget's prompt was answered. */ demoWidgetAnswered: ((prompt: string) => void) | null = null
  /** @internal The demo: the history a chat holding only its last messages loads when search opens an older one. */ demoFullHistory: HistoryMessage[] | null = null
  /** @internal The demo's sidebar states, before or beside a transcript. */ demoFlags: DemoThreadState | null = null
  /** @internal */ demoTimers = new Set<ReturnType<typeof setTimeout>>()
  /** @internal The stored session `allowedInChat` was chosen in. */ allowedSession: string | null = null
  /** @internal */ retryTimer: ReturnType<typeof setTimeout> | null = null

  /** Where the NEW line goes. */
  protected newLines = new NewLineKeeper()
  private visible = false
  private readable: { items: ThreadState['items']; list: ReadableItem[] } | null = null
  private told = ''

  constructor(
    readonly context: ThreadContext,
    contactId: string,
    cached?: CachedThread
  ) {
    super()
    this.contactId = contactId
    if (!cached) return
    // Show the last known chat straight away; it's replaced once the gateway answers.
    this.lastViewed = cached.lastViewed ?? null
    this.unreadCount = cached.unreadCount
    this.markedUnreadAt = cached.markedUnreadAt ?? null
    this.returnPoint = cached.returnPoint ?? null
    if (cached.summary) this.sidebar = cached.summary
    if (cached.state !== undefined) this.state = ThreadState.fromCache(cached.state)
    if (Array.isArray(cached.sideQuestions)) this.sideQuestions = cached.sideQuestions as SideQuestion[]
    if (Array.isArray(cached.backgroundTasks)) this.backgroundTasks = cached.backgroundTasks as BackgroundTask[]
    if (Array.isArray(cached.backgroundResults)) this.backgroundResults = cached.backgroundResults as BackgroundResult[]
    if (Array.isArray(cached.heldMessages)) this.queue = (cached.heldMessages as QueuedMessage[]).map((item) => ({ ...item, isHeld: true }))
    this.goal = (cached.goal as Goal | null | undefined) ?? null
    this.usage = (cached.usage as ChatUsage | null | undefined) ?? null
    this.phase = 'ready'
    if (cached.state !== undefined) this.sidebar = summarizeState(this.state, false)
  }

  // MARK: - What the sidebar reads

  get newLine(): NewLine | null {
    return this.newLines.line
  }

  /** Marked unread, here or on another device: shown unread, with no count unless replies came. */
  get isMarkedUnread(): boolean {
    return this.markedUnreadAt !== null
  }

  /** Waiting on you: an approval, a question, a secret, a vault prompt or an app to connect. */
  get needsYou(): boolean {
    const waiting = this.approvals.length + this.questions.length + this.secrets.length + this.vaultPrompts.length > 0
    return waiting || this.connection !== null || this.computerAsk !== null || this.demoFlags?.needsYou === true
  }

  /** Anything the Bot is doing in this chat, in the foreground or not. From the summary, so the sidebar doesn't read every chat's state. */
  get isBusy(): boolean {
    // Between a goal's replies the Bot is still at work on it.
    return (
      this.sidebar.isRunning ||
      this.goalPhase === 'working' ||
      this.isCompressing ||
      this.backgroundTasks.length > 0 ||
      this.runningProcesses.length > 0 ||
      this.sideQuestions.some((question) => question.answer.kind === 'waiting') ||
      this.sidebar.helperRunning ||
      this.demoFlags?.working === true
    )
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

  /** Opening is under way. */
  get isOpening(): boolean {
    return this.openInFlight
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
    this.comeBackInDemo()
  }

  /** Attached and loaded, so messages can be sent. */
  get canSend(): boolean {
    return this.phase === 'ready' && this.sessionId !== null
  }

  /** The demo: no gateway, so a chat answers with a scripted reply. */
  get isDemo(): boolean {
    return this.playsDemoReplies && this.context.link() === null
  }

  // MARK: - The gateway

  /** Finds or creates the Bot's Bot Chat, loads its history and attaches to its events. Safe to call repeatedly. */
  open(knownId?: string): void {
    this.openChat(knownId ?? null)
  }

  /** Forgets the live session after the socket drops; what's shown stays. The next `open` catches up. */
  detach(): void {
    this.detachSession()
  }

  /** Lets go of the live session for good (the Bot was renamed or deleted). Resolves once the gateway heard. */
  release(): Promise<void> | null {
    return this.releaseSession()
  }

  /** An event for this chat's live session. */
  apply(event: GatewayEvent): void {
    this.applyEvent(event)
  }

  /** A request from the gateway for this chat's session (approval, question, secret, vault prompt). True when it's shown. */
  receive(request: ServerRequest): boolean {
    return this.receiveRequest(request)
  }

  /** The transcript as read state sees it. */
  readableItems(): ReadableItem[] {
    const items = this.state.items
    if (this.readable?.items !== items) {
      this.readable = { items, list: items.map((item) => ({ id: item.id, kind: item.content.kind, text: itemText(item.content), date: item.date })) }
    }
    return this.readable.list
  }

  /** What the offline copy keeps: the last messages, held messages, side work and the goal. Never prompts or secrets. */
  cacheEntry(): CachedThread {
    return {
      state: this.state.trimmed(cachedItemLimit),
      summary: this.sidebar,
      lastViewed: this.lastViewed,
      unreadCount: this.unreadCount,
      markedUnreadAt: this.markedUnreadAt,
      returnPoint: this.returnPoint,
      sideQuestions: this.sideQuestions,
      backgroundTasks: this.backgroundTasks,
      backgroundResults: this.backgroundResults.slice(-20),
      heldMessages: this.queue.filter((item) => item.isHeld).map(cachedQueued),
      goal: this.goal,
      usage: this.usage
    }
  }

  /** The gateway model let go of this chat (sign-out, switch, a Bot gone). */
  dispose(): void {
    this.detach()
    for (const timer of this.demoTimers) clearTimeout(timer)
    this.demoTimers.clear()
    if (this.retryTimer) clearTimeout(this.retryTimer)
  }

  /** After any change: works out what the sidebar shows again, tells it when that changed, and tells the views. */
  update() {
    // What waits to send is kept with the drafts, so a reload doesn't lose it.
    const outbox = this.outbox
    const waiting = outbox.length === 0 ? '[]' : JSON.stringify(outbox.map(cachedQueued))
    if (waiting !== this.toldOutbox) {
      this.toldOutbox = waiting
      this.context.outboxChanged?.(outbox.map(cachedQueued))
    }
    const summary = summarizeState(this.state, this.turnIsForABot)
    if (!sameSummary(summary, this.sidebar)) this.sidebar = summary
    // With how many requests wait: the tab's title and the app badge count each one, so one answered
    // while another waits changes them though the chat still needs you.
    const requests = [this.approvals.length, this.questions.length, this.secrets.length, this.vaultPrompts.length, this.connection?.request.id ?? '', this.computerAsk?.id ?? ''].join(',')
    const told = `${this.activity}|${this.unreadCount}|${this.markedUnreadAt}|${requests}|${JSON.stringify(this.sidebar)}`
    if (told !== this.told) {
      this.told = told
      this.context.sidebarChanged()
    }
    this.changed()
  }

  /** A notice in the transcript, and the views told. */
  notice(text: string) {
    this.state.addNotice(text)
    this.update()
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

  /** Mark as Unread. Stays until you open the chat again, even while it's on screen, and opening it goes back to `item` in this browser. */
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

  /** The chat was opened: a mark goes, and the message it was marked from, if it's still there, is where to show. */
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

  /** The gateway's read time is 0: marked unread on another device. Leaves the count alone, as Hermes gives none. */
  adoptUnread() {
    this.unreadOnGateway = true
    if (this.markedUnreadAt === null) {
      this.markedUnreadAt = Date.now()
      this.sidebarChanged()
    }
  }

  /** The chat was read up to `date` (ms) on another device: what came before it stops counting as unread here, and a mark made before then goes. */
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

  /** The demo's sidebar states, for a chat with no transcript of its own. */
  showDemo(state: DemoThreadState) {
    this.demoFlags = { ...this.demoFlags, ...state }
    this.phase = 'ready'
    if (state.unreadCount !== undefined) this.unreadCount = state.unreadCount
    if (state.markedUnread) this.markedUnreadAt = Date.now()
    if (state.summary) this.sidebar = { ...this.sidebar, ...state.summary }
    this.sidebarChanged()
  }
}

applyMixins(ChatThread, [
  ThreadOpening,
  ThreadEvents,
  ThreadSending,
  ThreadQueue,
  ThreadHeldQueue,
  ThreadOutbox,
  ThreadEdit,
  ThreadGoal,
  ThreadSideWork,
  ThreadBranches,
  ThreadCommands,
  ThreadPrompts,
  ThreadConnections,
  ThreadDemo,
  ThreadFailures,
  ThreadHelpers,
  ThreadComputer
])
