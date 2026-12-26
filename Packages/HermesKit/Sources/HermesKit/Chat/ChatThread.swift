import Foundation
import Observation
import os

/// One agent's chat: its transcript, whether a turn is running, what it needs from you,
/// and the actions you can take.
@MainActor
@Observable
public final class ChatThread {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    public let contactID: Contact.ID
    public internal(set) var state = ThreadState() {
        didSet { summarize() }
    }
    /// What the sidebar shows of this chat. It changes only when that does.
    public private(set) var sidebar = SidebarSummary()
    public private(set) var phase: Phase = .loading
    /// Shown above the transcript, e.g. when older history couldn't be loaded.
    public private(set) var banner: String?
    /// Vault prompts waiting for you: unlock a password manager, save a login, enter a code.
    public internal(set) var vaultPrompts: [VaultPrompt] = []
    /// Commands waiting for your decision, oldest first.
    public private(set) var approvals: [ApprovalPrompt] = []
    /// What you allowed with “Allow in this chat”, while this app runs. Hermes has no call to read
    /// or take such a grant back; it ends when the chat is compressed or the gateway restarts, which
    /// the app can't see, so this is what you chose, not what's in force. Not cached. Emptied when
    /// the chat opens on another stored session, whose grants start from none.
    public private(set) var allowedInChat: [String] = []
    /// ✕ on the line above the message box hid it. The list stays in What You've Allowed.
    public private(set) var hidesAllowedLine = false
    /// The stored session `allowedInChat` was chosen in.
    private var allowedSession: String?
    /// Questions the agent asked through its clarify tool, waiting for your answers.
    public private(set) var questions: [ClarifyPrompt] = []
    /// Secrets and sudo passwords the gateway is waiting for. Never cached.
    public internal(set) var secrets: [SecretPrompt] = []
    /// Apps the agent asked to connect, while Hermes waits on them. Kept while offline, with its
    /// answers held back, as a sign-in may be under way in the browser.
    public internal(set) var connection: ConnectionCard?
    /// The Bot's screen is on and the gateway has a still of it (`BotScreen.offersHandoff`), so a
    /// reply asking you to its computer becomes a card (`ChatThread+Computer.swift`).
    public internal(set) var computerReady = false
    /// The ask you skipped, by `ComputerAsk.id`.
    var skippedComputerAsk: String?
    /// A reply newly asks you to the Bot's computer; the app checks the computer is there.
    @ObservationIgnored var computerAsked: (() -> Void)?
    /// The Bot started one of Hermes Mobile's `mobile_*` tools, which waits on the iPhone.
    @ObservationIgnored var phoneToolStarted: (() -> Void)?
    /// Agent replies since you last had this chat on screen.
    public internal(set) var unreadCount = 0
    /// Goes up each time the gateway's copy of the transcript replaces the one on screen. Item
    /// IDs count from the start of each copy, so a view keyed by them must start over with it.
    public private(set) var transcriptLoad = 0
    /// Attachments are on their way to the gateway; the message goes out once they're there.
    public private(set) var isUploading = false
    /// Images sent from this device in this run, by their path on the gateway, so your messages
    /// can show them. Not cached: after a relaunch they show by name.
    public private(set) var sentImages: [String: Data] = [:]
    /// Skills and commands this chat's `/` menu offers; loaded by `loadCommands()`.
    public internal(set) var commands: [SlashCommand] = []
    /// Text a command put back for you to edit and send (`/retry`); the message box takes it.
    public var prefill: String?
    /// Files a queued message you're editing put back; the message box takes them.
    public var returnedAttachments: [Attachment] = []
    /// When a voice chat was asked for from outside the chat (Siri, Shortcuts): the chat's pane
    /// starts one once the chat is open and no reply is running, as its call button would, and
    /// clears this. An ask older than `callAskLimit` is let go, so a chat that couldn't open then
    /// doesn't start the microphone when you next open it.
    public var callRequestedAt: Date?
    public static let callAskLimit: TimeInterval = 120

    /// Whether a voice chat asked for from outside the chat still stands.
    public var wantsCall: Bool {
        callRequestedAt.map { Date.now.timeIntervalSince($0) < Self.callAskLimit } ?? false
    }
    /// The model this chat runs on; `nil` until the gateway says.
    public internal(set) var model: ChatModel?
    /// Where this Bot's commands run (`session.info`'s `terminal_backend`); `nil` until the gateway says.
    public internal(set) var terminalBackend: TerminalBackend?
    /// The models this chat can switch to; loaded by `loadModels()`.
    public internal(set) var modelProviders: [ModelProvider] = []
    /// When `modelProviders` last came from the gateway.
    @ObservationIgnored var modelsLoadedAt: Date?
    /// Your last message is being taken back (`undo()`, `edit(_:)`).
    public internal(set) var isRewinding = false
    /// Questions asked on the side (`/btw`), oldest first, until you dismiss them.
    public internal(set) var sideQuestions: [SideQuestion] = []
    /// Tasks running on fresh agents in the background (`/bg`), oldest first.
    public internal(set) var backgroundTasks: [BackgroundTask] = []
    /// How full the context is and the tokens used; from `loadUsage()` and every reply.
    public internal(set) var usage: ChatUsage?
    /// How long the provider keeps this chat's prompt cached, as Hermes last said (`PromptCache`).
    public internal(set) var promptCache: PromptCache?
    /// This Bot's messages to other Bots here that Hermes says are still unanswered; `nil` until
    /// it has said (`loadBotDeliveries()`).
    public internal(set) var botDeliveries: [BotDelivery]?
    /// The messages to other Bots this chat had sent when `botDeliveries` was asked for. One sent
    /// since can't be on that list yet, so it waits by the clock until the next read.
    var botDeliveriesChecked: Set<String> = []
    /// Messages waiting for the running reply to end, in the order they'll go, then any held on
    /// this device (`ChatThread+Queue.swift`), then the ones written while the chat couldn't reach
    /// the gateway (`ChatThread+Outbox.swift`).
    public internal(set) var queue: [QueuedMessage] = [] {
        didSet {
            let outbox = queue.filter { $0.outbox != nil }
            if outbox != oldValue.filter({ $0.outbox != nil }) { outboxChanged?(outbox) }
        }
    }
    /// The messages you sent that the outbox kept to send later. What it takes back from before
    /// the app quit (`restoreOutbox`) isn't counted: you didn't just send it.
    public internal(set) var heldByYou = 0
    /// Set by the app: the outbox changed, to keep on the device (`Drafts`).
    var outboxChanged: (([QueuedMessage]) -> Void)?
    /// The outbox is on its way out, one message after another.
    @ObservationIgnored var isSendingOutbox = false
    /// A reply was stopped while messages waited: they don't go until you send something.
    var outboxPaused = false
    /// The gateway holds its own queue on Stop (`hold_queue`; Hermes 1.0): its lists of what
    /// waits carry `queue_held` (`ChatThread+Queue.swift`).
    var ownerHoldsQueue = false
    /// What waits on the gateway is held there by your Stop, as its lists last said.
    var gatewayHoldsQueue = false
    /// Why Stop didn't reach the gateway, while the reply runs on. The chat offers Retry.
    public internal(set) var stopFailure: String?
    /// Turns the gateway lost when it stopped partway through them, which hold up the queue
    /// until you let them go (`ChatThread+Failures.swift`).
    public internal(set) var lostTurns: [LostTurn] = []
    /// When the failed turn is tried again by itself, once its limit lifts. On this device only.
    public internal(set) var retryAt: Date?
    @ObservationIgnored var retryTimer: Task<Void, Never>?
    /// Lost turns on their way to being let go: the gateway's lists may still have them.
    @ObservationIgnored var discarding: Set<String> = []
    /// The goal the Bot is working toward by itself, as the gateway last reported it
    /// (`ChatThread+Goal.swift`). `nil` with none, and on a gateway without goals.
    public internal(set) var goal: Goal?
    /// Stop, Continue or Clear is on its way to the gateway.
    public internal(set) var isChangingGoal = false
    /// `compress()` is running.
    public internal(set) var isCompressing = false
    /// Background processes the agent started from this chat that are still running, as
    /// `process.list` last said (`ChatThread+Processes.swift`).
    public internal(set) var runningProcesses: [BackgroundProcess] = []
    /// Processes Stop is on its way to the gateway for, by ID.
    public internal(set) var stoppingProcesses: Set<String> = []
    @ObservationIgnored var processCheck: Task<Void, Never>?
    /// The gateway answered `subagent.list` for this chat, so it can also stop, steer and show
    /// a helper (`ChatThread+Helpers.swift`). Older gateways and the dashboard can't.
    var helperControls = false
    /// Helpers Stop or a message is on its way to the gateway for, by helper ID.
    public internal(set) var busyHelpers: Set<String> = []
    /// The git checkouts this chat and its helpers work in (`ChatThread+Branches.swift`). Empty on
    /// Hermes 0.23, which can't say.
    public internal(set) var branches: [ChatBranch] = []
    /// Hermes refused `session.worktrees`: it isn't asked again until the next attach.
    @ObservationIgnored var branchesUnsupported = false
    @ObservationIgnored var branchCheck: Task<Void, Never>?
    /// Set by the app: whether vault secrets would cross the network unencrypted. Assumes so until told.
    var gatewayIsUnencrypted: @MainActor () -> Bool = { true }
    /// The chat is open, under this stored session ID: the app tells the plugin it's one of its
    /// chats (`UsualPlugin.noteChat`). A message sent before the plugin hears goes without the
    /// chat context, and the next one carries it.
    var chatOpened: ((String) -> Void)?
    /// Set by the app: a background task finished, with its task and result (or failure).
    var backgroundTaskFinished: ((_ task: String, _ result: String) -> Void)?
    /// Set by the app: a goal ended without you: done, out of turns, or unable to go on.
    var goalEnded: ((_ goal: String, _ outcome: String) -> Void)?
    /// Set by the app: a reply or a request you aren't looking at.
    var alert: ((AgentAlert) -> Void)?
    /// Set by the app: a request alerted about is over, by its alert's ID.
    var alertWithdrawn: ((String) -> Void)?
    /// Set by the app: you sent a message here (the share sheet's order and suggestions).
    var messageSent: (() -> Void)?
    /// How many messages you've sent here, counted once each by `noteSent()` whichever way they
    /// went. The iPhone taps for each (`ConversationHaptics`).
    public private(set) var sends = 0

    /// You sent a message here.
    func noteSent() {
        sends += 1
        messageSent?()
    }
    /// The requests already alerted about. The gateway sends waiting ones again on every attach.
    var announcedRequests: Set<String> = []
    /// Background tasks' answers, also kept apart from the transcript: the gateway's copy of the
    /// chat doesn't have them, so they're put back whenever it reloads. Newest last.
    var backgroundResults: [BackgroundResult] = []
    /// Set by the app: a background task's answer from its stored session, `nil` while it runs.
    var storedAnswer: ((_ taskID: String) async -> String?)?
    /// Set by the app: the gateway this chat is on.
    var gateway: (@MainActor () -> GatewayAddress?)?
    /// Set by the app: how `/restart` restarts Hermes (`ChatThread+Restart`).
    var restarter: HermesRestarter?
    /// When `/restart` last said replies were running, so the next one goes ahead.
    var restartArmedAt: Date?
    /// What `/restart`'s warning is timed by. Tests move it.
    @ObservationIgnored var now: @MainActor () -> Date = { .now }
    /// The gateway process's event numbering (`gateway.ready`'s `replay_epoch`); set by the app.
    var replayEpoch: String?
    /// The newest event seen from the live session, and the numbering it belongs to, so a short
    /// drop can be replayed (`ChatThread+Recovery.swift`).
    var lastSeq = 0
    var seqEpoch: String?
    /// `lastSeq` is a place in `seqEpoch`'s numbering, 0 included: the snapshot gave it, or an
    /// event did. An idle chat's snapshot says 0, and it has to be able to catch up from there,
    /// or every chat with nothing new loads in full each time the app comes back.
    var seqKnown = false
    /// The live session before the last drop.
    var lastSessionID: String?
    var recovery: Task<Void, Never>?
    /// Where the running turn began, when another device started it and this one hasn't seen
    /// what was asked.
    var elsewhereTurnStart: Int? {
        didSet { summarize() }
    }
    /// That turn's message, shown from the gateway's queue before its stored row could be read.
    var elsewherePrompt: (itemID: Int, text: String)?
    var turnTiming = TurnTiming()

    /// The gateway is the one that keeps a queue of messages (the canonical protocol).
    var queuesOnGateway = false
    /// The gateway answered that it has no `session.export`, so Export isn't offered again.
    var exportUnsupported = false
    /// The gateway serves Hermes's own Webapp, where provider sign-ins and keys are set: one on
    /// the canonical protocol does.
    var servesWebapp = false
    /// Submission IDs of messages sent as turns, not queued. The gateway lists every message as
    /// queued for a moment before it starts, these included.
    var sentDirectly: Set<String> = []
    /// Queued messages taken back, or on their way back: the gateway's lists may still have them.
    var takenBack: Set<String> = []

    /// Goes up each time a turn ends, when an inline widget reads its page again: its agent may
    /// have rewritten it (`ChatThread+Widgets.swift`).
    public private(set) var turnsEnded = 0
    /// The running turn is a widget's prompt, which you're looking at the widget for: its reply
    /// doesn't alert.
    var widgetTurnRunning = false

    /// Turns Hermes has queued to carry the goal on, by admission ID (the gateway's listener).
    var goalContinuations: [String] = []
    /// A reply ended and its verdict hasn't come (the dashboard, which judges after the reply).
    var isCheckingGoal = false
    /// Counts the goal snapshots taken in, so a slow read can't replace a newer update.
    var goalUpdates = 0

    /// The live session the gateway routes this chat's events to; `nil` while offline.
    private(set) var sessionID: String?
    var liveSessionID: String? { sessionID }
    /// The transcript holds the whole chat as the gateway last sent it, not the offline cache's
    /// last messages or an attach without the history (`historyOmitted`).
    public internal(set) var hasFullHistory = false
    /// The gateway attached without the history, as it was over its size limit.
    private(set) var historyOmitted = false
    /// When you last had this chat on screen, or read it on another device (`adoptRead(at:)`).
    /// Replies after it count as unread.
    var lastViewed: Date?
    /// How far the gateway knows this chat was read, on any device (`ReadSync`).
    var readOnGateway: Date?
    /// Set by the app: you've just seen this chat's replies so far, so the gateway can hear of it.
    var wasRead: (() -> Void)?
    /// When the chat was marked unread, here or on another device (`ChatThread+ReadState.swift`).
    /// Until you open it again it shows unread, with no count, even while it's on screen.
    var markedUnreadAt: Date?
    /// The message Mark as Unread was chosen on, on this device, which opening the chat goes back to.
    var returnPoint: ReturnPoint?
    /// The gateway holds this chat's read time as 0, Hermes's "unread" (`ReadSync`).
    var unreadOnGateway = false
    /// Set by the app while this chat is on screen.
    var isVisible = false {
        didSet {
            guard isVisible else {
                if oldValue {
                    newLines.wentOffScreen()
                    dropOpening(why: "left")
                    traceOpening("chat.shown", "chat=\(Trace.tag(contactID)) visible=0")
                }
                return
            }
            if !oldValue {
                newLines.cameOnScreen(unread: unreadCount, since: lastViewed)
                // Attached, no load is coming (`open` refuses).
                readBeforeLoad = isAttached ? nil : lastViewed ?? .distantFuture
                traceOpening(
                    "chat.shown",
                    Trace.fields(
                        "chat=\(Trace.tag(contactID))", "visible=1", "attached=\(isAttached ? 1 : 0)",
                        "unread=\(unreadCount)", "line=\(newLines.placed ? "placed" : "none")",
                        "read_kept=\(readBeforeLoad == nil ? "none" : "set")",
                        lastViewed.map { "read_age_s=\(Int(Date.now.timeIntervalSince($0)))" } ?? "",
                        "running=\(state.isRunning ? 1 : 0)",
                        detachedAt.map { "detached_age_s=\(Int(Date.now.timeIntervalSince($0)))" } ?? ""))
            }
            markViewed()
            #if DEBUG
                comeBackInDemo()
            #endif
        }
    }
    /// Opening a chat sets it each time; only a move of the line itself redraws the chat, which
    /// may be kept built out of sight and shown again.
    @ObservationIgnored var newLines = NewLineKeeper() {
        didSet { if newLines.line != newLine { newLine = newLines.line } }
    }
    /// Where the NEW line goes (`NewLineKeeper`).
    public private(set) var newLine: NewLine?

    /// Another chat took this one's place, or its window closed: the NEW line goes while this
    /// chat is hidden. Looking away (the window behind another, the app hidden, the screen
    /// locked) is `isVisible` going false without this. Still on screen (a window of its own
    /// shows it while the main window's copy is left): the line stays there.
    public func left() {
        guard !isVisible else { return }
        newLines.left()
    }
    /// The read time the chat had as it came on screen, kept for the load that settles its
    /// opening (`placeLineAfterLoad`); `.distantFuture` with none, so nothing in that load is newer.
    @ObservationIgnored var readBeforeLoad: Date?
    /// Ends the opening before a load settles it: you did something that makes the end yours.
    func dropOpening(why: String) {
        guard readBeforeLoad != nil else { return }
        readBeforeLoad = nil
        traceOpening("chat.read_kept_dropped", "chat=\(Trace.tag(contactID)) why=\(why)")
    }
    /// How a chat opened, for a problem report: an event on iPhone, where a load decides it; on
    /// the Mac, which shows chats far more often and decides in the view, only while recording.
    func traceOpening(_ name: String, _ fields: String) {
        if placesLineAfterLoad { Trace.event(name, fields) } else { Trace.verbose(name, fields) }
    }
    /// Counts the loads that left the chat on screen with a NEW line (`placeLineAfterLoad`).
    /// iPhone's conversation opens at the line after each.
    public internal(set) var lineLoads = 0
    /// iPhone only: the Mac opens at the end of what it has as it comes on screen, as before.
    #if os(iOS)
        var placesLineAfterLoad = true
    #else
        var placesLineAfterLoad = false
    #endif

    private var openTask: Task<Void, Never>?
    /// Which open `openTask` is: one let go of mid-open (`detach`) can be followed by another, which
    /// the first mustn't clear when it ends.
    @ObservationIgnored private var openToken = 0
    /// The next try after an open timed out (`openFailed`).
    @ObservationIgnored private var openRetry: Task<Void, Never>?
    @ObservationIgnored private var openFailures = 0
    /// The socket an opening found closed. The link says online until its next roster read, and
    /// every opening that ends asks the chats to open again (`openEnded`): on this socket that
    /// failed at once, thousands of times a second. The chat waits for the next socket instead.
    @ObservationIgnored private weak var lostChannel: JSONRPCChannel?
    /// Catching up left the chat wrong once: the next open loads it in full.
    @ObservationIgnored private var forcesFullOpen = false
    /// When this chat started loading with nothing to show, while it still is: the page says why
    /// it's slow once it has taken a while.
    public private(set) var loadingSince: Date?
    /// When this chat last let go of its live session: what it shows is the chat as of then.
    public internal(set) var detachedAt: Date?
    /// Not attached, though nothing went wrong: opening, or waiting for the link.
    public var isCatchingUp: Bool {
        if case .failed = phase { return false }
        return sessionID == nil
    }
    /// Opening is under way: the gateway's copy of the transcript may be on its way.
    public var isOpening: Bool { openTask != nil }
    /// `open` would start opening: not attached and not already opening.
    var needsOpening: Bool { sessionID == nil && openTask == nil }
    /// Set by the app: an open finished, either way, so another chat can start opening.
    var openEnded: (() -> Void)?
    /// Set by the app: takes the events for a session that came before this chat attached to it.
    var earlyEvents: ((String) -> [GatewayEvent])?
    /// The session of a chat moved here from another ID letting go of it, which opening waits for.
    var released: Task<Void, Never>?
    let channel: @MainActor () -> JSONRPCChannel?

    private static let log = Logger(subsystem: "UsualBot", category: "chat")

    init(contactID: Contact.ID, cached: CachedThread? = nil, channel: @escaping @MainActor () -> JSONRPCChannel?) {
        self.contactID = contactID
        self.channel = channel
        if let cached {
            // Show the last known transcript straight away; it is replaced once the gateway answers.
            state = cached.state
            lastViewed = cached.lastViewed
            unreadCount = cached.unreadCount
            markedUnreadAt = cached.markedUnreadAt
            returnPoint = cached.returnPoint
            usage = cached.usage
            sideQuestions = cached.sideQuestions ?? []
            backgroundTasks = cached.backgroundTasks ?? []
            backgroundResults = cached.backgroundResults ?? []
            queue = cached.heldMessages ?? []
            goal = cached.goal
            phase = .ready
            // An initializer doesn't run `state`'s `didSet`.
            summarize()
        }
    }

    /// Attached to the gateway, so messages can be sent.
    public var isAttached: Bool { sessionID != nil }

    /// What the sidebar shows for this agent.
    public var activity: Contact.Activity {
        if !approvals.isEmpty || !questions.isEmpty || !secrets.isEmpty || !vaultPrompts.isEmpty || connection != nil
            || computerAsk != nil
        {
            return .needsYou
        }
        return isBusy ? .working : .idle
    }

    /// Anything the Bot is doing in this chat, in the foreground or not.
    var isBusy: Bool {
        // Between a goal's replies the Bot is still at work on it.
        // From the summary, so the sidebar, which asks for every chat, doesn't read their states.
        sidebar.isRunning || goalPhase == .working || isCompressing || !backgroundTasks.isEmpty
            || !runningProcesses.isEmpty || sideQuestions.contains { $0.answer == .waiting }
            || sidebar.helperRunning
    }

    // MARK: - Attaching

    /// Finds or creates the agent's Bot Chat, loads its history and attaches to its events.
    /// Safe to call repeatedly; does nothing while attached or already opening. A chat back from a
    /// short drop takes in only what it missed (`BotChat.catchUp`). One that times out or loses
    /// the link while opening keeps what it shows and tries again (`openFailed`).
    func open(knownID: String?, dialect: GatewayReady.Dialect) {
        guard sessionID == nil, openTask == nil else { return }
        guard let channel = channel(), channel !== lostChannel else { return }
        queuesOnGateway = dialect == .canonical
        // The gateway may have been updated since it said it had no export.
        exportUnsupported = false
        servesWebapp = queuesOnGateway
        if case .failed = phase { phase = .loading }
        if phase == .loading, loadingSince == nil { loadingSince = .now }
        openRetry?.cancel()
        Self.log.notice("Opening chat \(self.contactID, privacy: .private)")
        let point = dialect == .canonical && phase == .ready ? rejoinPoint : nil
        let traced = Trace.begin(
            "chat.open", "chat=\(Trace.tag(contactID)) known=\(knownID != nil) catch_up=\(point != nil)")
        openToken += 1
        let token = openToken
        openTask = Task {
            defer {
                if openToken == token {
                    openTask = nil
                    openEnded?()
                }
            }
            await released?.value
            released = nil
            do {
                // Anything wrong catching up, the full load below is what the chat did before.
                if let point,
                    let (opened, missed) = try? await BotChat.catchUp(
                        profile: contactID, from: point, on: channel)
                {
                    rejoin(opened, missed: missed)
                    traced.end("missed=\(missed.count) running=\(opened.running) caught_up=true")
                    return
                }
                let opened = try await BotChat.open(
                    profile: contactID, knownID: knownID, dialect: dialect, on: channel)
                let rejoining = opened.sessionID == lastSessionID
                attach(opened)
                Self.log.notice("Chat ready: \(opened.history.count, privacy: .public) messages")
                traced.end(
                    "messages=\(opened.history.count) running=\(opened.running) rejoined=\(rejoining) omitted=\(opened.historyOmitted)"
                )
            } catch {
                traced.end("error=\(Trace.reason(error))")
                if error as? GatewayError == .disconnected, await !channel.isOpen { lostChannel = channel }
                openFailed(error)
            }
        }
    }

    /// Where this chat left off on its last session, when it can catch up from there: the
    /// transcript on screen came from that session, and the newest event it took in is known.
    private var rejoinPoint: BotChat.RejoinPoint? {
        guard let lastSessionID, let seqEpoch, seqKnown, !forcesFullOpen else { return nil }
        return BotChat.RejoinPoint(sessionID: lastSessionID, epoch: seqEpoch, sequence: lastSeq)
    }

    /// Where this chat will catch up from when it opens on the next link, for `client.hello`.
    var replayCursor: ReplayCursor? {
        guard phase == .ready, let rejoinPoint else { return nil }
        return ReplayCursor(profile: contactID, point: rejoinPoint)
    }

    /// A slow gateway or a lost link isn't a reason to take the chat away: the one on screen
    /// stays, and one still loading keeps loading. Both try again, sooner the first times. Other
    /// errors, such as a Bot deleted or a sign-in gone, show with Try Again.
    private func openFailed(_ error: any Error) {
        Self.log.error("Chat open failed: \(AppModel.describe(error), privacy: .public)")
        // The opening stays for the load that lands: you've been looking at the copy you had.
        guard let gatewayError = error as? GatewayError, [.timedOut, .disconnected].contains(gatewayError) else {
            phase = .failed(AppModel.describe(error))
            loadingSince = nil
            return
        }
        // A lost link reopens every chat once it's back (`lostChannel`).
        guard gatewayError == .timedOut else { return }
        let delay = Backoff.delay(attempt: openFailures + 3)
        openFailures += 1
        openRetry = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            self?.openEnded?()
        }
    }

    /// Takes the session back after a short drop, keeping the transcript on screen: the snapshot's
    /// waiting questions, queue and goal, then the events missed while away and those that came
    /// while this attached. Hermes kept every one of them, so the chat ends as if it never left.
    private func rejoin(_ opened: BotChat.Opened, missed: [GatewayEvent]) {
        sessionID = opened.sessionID
        if let stored = opened.storedID { chatOpened?(stored) }
        model = ChatModel(info: opened.info) ?? model
        terminalBackend = TerminalBackend(info: opened.info) ?? terminalBackend
        adoptOpenState(opened)
        phase = .ready
        loadingSince = nil
        openFailures = 0
        // Replayed all at once, missed events would time the running reply wrong.
        state.beginReplay(missed: !missed.isEmpty)
        for event in missed + (earlyEvents?(opened.sessionID) ?? []) where (event.seq ?? 0) > lastSeq {
            // An event in what was missed let go of the session (reclaimed, or a replay gap): the
            // rest isn't this chat's any more.
            guard sessionID == opened.sessionID else { break }
            apply(event)
        }
        state.endReplay()
        guard sessionID == opened.sessionID else { return }
        // The replay should have ended a reply that ended while away. If the chat still thinks it
        // runs, its copy is wrong somewhere, or the end is among the frames still on their way
        // through `route`: either way, loading it in full is right. So it is when the opening's
        // read time came from a read elsewhere since the drop: the replayed rows are dated as they
        // arrive, so only the gateway's own times say which of them were read there. Either way
        // the full load, not this one, opens the chat.
        let stillRunning = state.isRunning && !opened.running
        if stillRunning || opensOnReplayedDates(missed: missed) {
            Self.log.error("A chat caught up but loads in full")
            Trace.event(
                "chat.reload_full",
                Trace.fields("chat=\(Trace.tag(contactID))", "why=\(stillRunning ? "still_running" : "read_elsewhere")")
            )
            if isVisible { markViewed() }
            forcesFullOpen = true
            detach()
            return
        }
        placeLineAfterLoad(.catchUp)
        if isVisible { markViewed() }
        forcesFullOpen = false
        recoverMissed(rejoined: true, replayed: true)
        checkProcesses()
        checkHelpers()
        checkBranchesOnAttach()
    }

    /// What every attach takes from the gateway's snapshot besides the transcript.
    private func adoptOpenState(_ opened: BotChat.Opened) {
        // The gateway re-sends any question still waiting, so the list starts from its answer.
        adoptVaultPrompts(from: opened.openRequests)
        approvals = opened.openRequests.compactMap(ApprovalPrompt.init)
        questions = opened.openRequests.compactMap(ClarifyPrompt.init)
        secrets = opened.openRequests.compactMap(SecretPrompt.init)
        adoptConnection(opened.pendingConnection)
        goalContinuations = []
        isCheckingGoal = false
        adoptGoalTurns(from: opened.queue)
        adoptQueue(from: opened.queue, attaching: true)
        Task { await loadGoal() }
        announceRequests()
        // Once the attach is done and the chat ready: what was written meanwhile goes.
        Task { flushOutbox() }
    }

    private func attach(_ opened: BotChat.Opened) {
        // The same live session with the same event numbering: what a short drop missed can be replayed.
        let epoch = opened.replayEpoch ?? replayEpoch
        let rejoined = opened.sessionID == lastSessionID && seqEpoch == epoch && seqKnown
        if !rejoined { lastSeq = 0 }
        if let since = opened.lastSequence, epoch != nil {
            lastSeq = max(lastSeq, since)
            seqKnown = true
        } else {
            seqKnown = rejoined
        }
        elsewhereTurnStart = nil
        elsewherePrompt = nil
        // Another stored session (as after a compression) starts with no grants. Not the live ID: the
        // dashboard gives each attach a new one.
        if let stored = opened.storedID {
            if stored != allowedSession {
                allowedInChat = []
                branches = []
            }
            allowedSession = stored
        }
        sessionID = opened.sessionID
        lastSessionID = opened.sessionID
        if let stored = opened.storedID { chatOpened?(stored) }
        seqEpoch = epoch
        model = ChatModel(info: opened.info) ?? model
        terminalBackend = TerminalBackend(info: opened.info) ?? terminalBackend
        var loaded = ThreadState(
            history: opened.history, running: opened.running, inflight: opened.inflight, kept: backgroundResults,
            todoState: opened.todoState)
        loaded.keepLiveDetails(from: state)
        loaded.keepReplySoFar(from: state)
        state = loaded
        transcriptLoad += 1
        banner = opened.historyOmitted ? String(localized: "Earlier messages are too long to load here.") : nil
        historyOmitted = opened.historyOmitted
        hasFullHistory = !opened.historyOmitted
        let load: OpeningLoad = forcesFullOpen ? .reload : .attach
        forcesFullOpen = false
        loadingSince = nil
        openFailures = 0
        adoptOpenState(opened)
        placeLineAfterLoad(load)
        if isVisible {
            markViewed()
        } else if let lastViewed {
            let since = lastViewed.timeIntervalSince1970
            let unreadBefore = unreadCount
            let news = GatewayTurn.news(in: opened.history)
            unreadCount = news.filter { ($0.timestamp ?? 0) > since }.count
            // A running turn alerts when it ends; its rows so far may not be the reply. A routine
            // the Bot didn't answer counts, without an alert: routines stay quiet.
            if unreadCount > unreadBefore, !opened.running, news.last?.role == "assistant" {
                announceReply(in: news)
            }
        } else {
            // First time this device sees the chat: nothing is new here yet. Nobody looked at it, so
            // the gateway isn't told it was read: that would clear it on your other devices.
            lastViewed = Date()
            unreadCount = 0
        }
        phase = .ready
        // What came while the chat attached, after its snapshot: a reply can end then. Without the
        // snapshot's number (the legacy dialect) there's no telling which it already has.
        let early = earlyEvents?(opened.sessionID) ?? []
        if let since = opened.lastSequence {
            state.beginReplay(missed: false)
            for event in early where (event.seq ?? 0) > since {
                guard sessionID == opened.sessionID else { break }
                apply(event)
            }
            state.endReplay()
        }
        guard sessionID == opened.sessionID else { return }
        recoverMissed(rejoined: rejoined)
        checkProcesses()
        checkHelpers()
        checkBranchesOnAttach()
    }

    /// Shows the gateway's copy of the transcript in place of the one on screen.
    func replaceTranscript(with history: [HistoryMessage]) {
        var loaded = ThreadState(history: history, running: false, kept: backgroundResults)
        loaded.keepLiveDetails(from: state)
        state = loaded
        transcriptLoad += 1
    }

    /// Ends this app's live session for a Bot renamed or deleted on the gateway, and forgets it.
    /// Hermes lets one live session hold a chat, so the old one would refuse the chat to the new ID
    /// ("open in another Hermes window"). `nil` when no session was attached.
    func release() -> Task<Void, Never>? {
        defer { detach() }
        guard let sessionID, let channel = channel() else { return nil }
        return Task { _ = try? await channel.call("session.close", params: ["session_id": .string(sessionID)]) }
    }

    /// Forgets the live session after the socket drops; the transcript stays on screen.
    /// The next `open` attaches again and reloads it, so nothing missed while offline is lost.
    func detach() {
        if sessionID != nil { detachedAt = .now }
        openTask?.cancel()
        openTask = nil
        openRetry?.cancel()
        recovery?.cancel()
        processCheck?.cancel()
        processCheck = nil
        branchCheck?.cancel()
        sessionID = nil
        // A reply that ends while the link is down isn't timed.
        turnTiming = TurnTiming()
        vaultPrompts = []
        approvals = []
        questions = []
        secrets = []
    }

    // MARK: - Gateway traffic

    /// The turn now running, or about to end, answers another Bot's message: what it does folds into
    /// that exchange. A turn started on another device after it is yours, its message shown once
    /// it's known.
    public var turnIsForABot: Bool {
        BotExchange.last(in: state.items).map { $0.items.lowerBound >= (elsewhereTurnStart ?? 0) } ?? false
    }

    /// A reply's words, which the app shows whole when the reply ends, not as they stream: they
    /// change the state without telling the views, so a reply doesn't lay the chat out again a few
    /// words at a time, here and in every chat kept behind it. The views hear only of what they
    /// show: the turn's thinking line giving way, or words starting (`TurnStatus`). Calls read the
    /// words as they come by polling `state.draft`.
    private func summarize() {
        let summary = SidebarSummary(state, forABot: turnIsForABot)
        guard summary != sidebar else { return }
        let newAsk = summary.computerAsk != nil && summary.computerAsk != sidebar.computerAsk
        sidebar = summary
        if newAsk { computerAsked?() }
    }

    private func applyUnseen(_ event: GatewayEvent) {
        let live = _state.live
        let started = _state.showsWords
        _state.apply(event)
        if _state.live != live || _state.showsWords != started { withMutation(keyPath: \.state) {} }
    }

    func apply(_ event: GatewayEvent) {
        if let seq = event.seq {
            lastSeq = max(lastSeq, seq)
            seqKnown = true
        }
        if event.type == "session.replay_gap" {
            // This app fell too far behind, and the gateway stopped sending it the chat. The next
            // roster refresh attaches again and reloads it.
            detach()
            return
        }
        if event.type == "session.reclaimed" {
            // Hermes took the live chat back, for every app attached; the stored chat is fine.
            state.addNotice(Self.reclaimedNotice)
            detach()
            return
        }
        if event.type == "request.cancel" {
            withdraw(event.payload)
            announceRequests()
            return
        }
        if event.type == "session.info" {
            model = ChatModel(info: event.payload) ?? model
            terminalBackend = TerminalBackend(info: event.payload) ?? terminalBackend
            adoptGoalTurns(from: event.payload)
            showTurnElsewhere(from: event.payload)
            state.adoptTurnStart(event.payload)
            adoptQueue(from: event.payload)
            notePromptCache(in: event.payload)
            return
        }
        if event.type == "session.control.update" {
            adoptGoal(event.payload["control"], live: true)
            return
        }
        if event.type == "connection.request" || event.type == "connection.update" {
            applyConnection(event)
            announceRequests()
            return
        }
        if event.type == "btw.complete" {
            receiveSideAnswer(event.payload)
            return
        }
        if event.type == "background.complete" {
            receiveBackgroundResult(event.payload)
            return
        }
        turnTiming.observe(event, chat: contactID, runningHere: state.isRunning)
        if event.type == "message.complete", let usage = ChatUsage(event.payload["usage"]) { self.usage = usage }
        if event.type == "message.complete" { notePromptCache(in: event.payload) }
        if event.type == "session.usage" {
            // Between replies too: Hermes's cache keep-alives say so, and so does a switch that empties it.
            notePromptCache(in: event.payload)
            return
        }
        // Sending from here marks the turn running before the gateway says it started. A turn
        // Hermes began itself brings its own line.
        if event.type == "message.start", !state.isRunning, event.payload["display_kind"] == nil {
            elsewhereTurnStart = state.items.count
            elsewherePrompt = nil
        }
        noteBranchEvent(event.type)
        let wasRunning = state.isRunning
        let itemsBefore = state.items.count
        // A reply to another Bot goes back to it; that Bot's report to you is the news.
        let forABot = turnIsForABot
        if event.type == "message.delta" {
            applyUnseen(event)
        } else {
            // A gateway that can't list helpers stops them all with the reply. Marked before the
            // reply ends, so they're kept in the chat as stopped rather than left out.
            if event.type == "message.complete", event.payload["status"] == "interrupted", !helperControls {
                state.live.stopRunningHelpers(at: .now)
            }
            state.apply(event)
        }
        if event.type == "tool.start", event.payload["name"]?.stringValue?.hasPrefix("mobile_") == true {
            phoneToolStarted?()
        }
        if event.type == "message.complete", wasRunning, !isVisible, !forABot,
            let reply = state.items[min(itemsBefore, state.items.count)...].last(where: \.isReply)
        {
            unreadCount += 1
            if !widgetTurnRunning { announce(reply) }
        } else if event.type == "message.complete", wasRunning, !isVisible, !forABot, !widgetTurnRunning,
            let failure = state.failure, failure.reason != .stopped
        {
            // No reply to show, but you'd otherwise wait for one.
            announce(failure)
        }
        if event.type == "message.complete" { cancelRetryIfStale() }
        // A queued message taken back sends one too, with no status: no turn ended.
        if event.type == "message.complete", event.payload["status"] != nil || event.payload["outcome"] != "cancelled" {
            widgetTurnRunning = false
            turnsEnded += 1
            stopFailure = nil
        }
        if event.type == "message.start" { isCheckingGoal = false }
        if event.type == "message.complete" {
            finishTurnElsewhere(event.payload)
            goalReplyEnded(event.payload)
            // The turn may have left a process running, or one it watched may have ended.
            checkProcesses()
            if event.payload["status"] == "interrupted" { helpersAfterStop() }
        }
        #if DEBUG
            if event.type == "message.complete" {
                startNextDemoQueued()
                continueDemoGoal(after: event.payload)
            }
        #endif
        // On the dashboard the next message written offline waits for this.
        if event.type == "message.complete" { outboxAfterReply(event.payload) }
        if isVisible {
            lastViewed = Date()
            if event.type == "message.complete", !isMarkedUnread { wasRead?() }
            // A reply you watched come in: what loads next isn't news.
            if event.type == "message.complete", !state.replayingEvents { dropOpening(why: "watched") }
        }
    }

    func receive(_ approval: ApprovalPrompt) {
        guard !approvals.contains(where: { $0.id == approval.id }) else { return }
        approvals.append(approval)
    }

    func receive(_ prompt: ClarifyPrompt) {
        guard !questions.contains(where: { $0.id == prompt.id }) else { return }
        questions.append(prompt)
    }

    /// The gateway withdrew a request: answered elsewhere, timed out, or the turn ended.
    private func withdraw(_ payload: JSONValue) {
        guard let id = payload["id"]?.stringValue else { return }
        let timedOut = payload["reason"]?.stringValue == "timeout"
        if withdrawVaultPrompt(id, timedOut: timedOut) { return }
        if let index = approvals.firstIndex(where: { $0.id == id }) {
            let approval = approvals.remove(at: index)
            if timedOut {
                state.addNotice(String(localized: "Nobody answered in time, so “\(approval.shortCommand)” didn't run."))
            }
        } else if let index = questions.firstIndex(where: { $0.id == id }) {
            questions.remove(at: index)
            if timedOut { state.addQuestionTimedOut() }
        } else {
            _ = withdrawSecret(id, timedOut: timedOut)
        }
    }

    // MARK: - Your actions

    public var canSend: Bool { phase == .ready && sessionID != nil }

    /// Sends a message. While the agent works, the message steers the running turn instead.
    /// `spoken` marks a call's turn `voice_turn`, as Hermes's own app does: from Hermes 1.0.3 the
    /// model's copy gets a note asking for a short, speakable reply, and the chat keeps the words.
    /// Only a plain new turn carries it; commands, steers and held messages go as typed.
    public func send(_ text: String, spoken: Bool = false) {
        dropOpening(why: "sent")
        // Another message in between: a later `/restart` counts what's running again.
        restartArmedAt = nil
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        Trace.verbose("ui.send", "chat=\(Trace.tag(contactID)) chars=\(text.count) files=0")
        if canSend, let notice = Self.leftOutNotice(for: text) {
            state.addNotice(notice)
            return
        }
        if holdForLater(text) {
            // A command offline goes back in the box instead.
            if !text.hasPrefix("/") { noteSent() }
            return
        }
        // Your Stop holds the queue: this lets it go, and goes after it. Commands run as usual.
        if canSend, queueHeldByStop, !state.isRunning, !text.isEmpty, !text.hasPrefix("/"),
            questionTheBoxAnswers == nil
        {
            return sendBehindHeld(text)
        }
        #if DEBUG
            if canSend, runDemoGoalCommand(text) {
                noteSent()
                return
            }
            if playsDemoReplies, canSend, !text.isEmpty, !state.isRunning {
                state.sendLocally(text)
                noteSent()
                playDemoReply()
                return
            }
            // Nor one to steer: the message shows, as it would.
            if playsDemoReplies, canSend, !text.isEmpty, channel() == nil {
                noteSent()
                state.steerLocally(text)
                return
            }
        #endif
        guard canSend, !text.isEmpty, let sessionID, let channel = channel() else { return }
        // Commands, side questions and answers too: what you wrote went.
        noteSent()
        if let question = Self.sideQuestion(in: text) {
            askOnTheSide(question)
            return
        }
        if let task = Self.backgroundTask(in: text) {
            runInBackground(task)
            return
        }
        if text.split(separator: " ").first?.lowercased() == "/reasoning" {
            runReasoningCommand(text)
            return
        }
        if let command = command(in: text),
            !state.isRunning || Self.goalCommands.contains(command.name.lowercased())
        {
            Task { await run(command, text: text, sessionID: sessionID, channel: channel) }
            return
        }
        if let prompt = questionTheBoxAnswers {
            answer(prompt, with: [prompt.questions[0].id: [text]])
            return
        }
        if state.isRunning {
            steer(text, sessionID: sessionID, channel: channel)
            return
        }
        state.sendLocally(text)
        let extra: [String: JSONValue] = spoken ? ["voice_turn": true] : [:]
        Task { await submit(text, sessionID: sessionID, channel: channel, extra: extra) }
    }

    /// Uploads `attachments` to the chat, then sends them with `text`. Returns whether the message
    /// went out. On a failed upload nothing is sent, a notice says which file and why, and the
    /// caller keeps the draft. While a reply runs, the message and its files wait in the queue: a
    /// running turn takes only text.
    public func send(_ text: String, attachments: [Attachment]) async -> Bool {
        dropOpening(why: "sent")
        restartArmedAt = nil
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !attachments.isEmpty else {
            guard canSend || canHold, !text.isEmpty else { return false }
            send(text)
            return true
        }
        let queueing = state.isRunning
        guard queueing ? takesAttachments : canSendAttachments else { return false }
        Trace.verbose("ui.send", "chat=\(Trace.tag(contactID)) chars=\(text.count) files=\(attachments.count)")
        #if DEBUG
            // No gateway to upload to: the files show by name, and queued ones wait as on one.
            if isDemo {
                noteSent()
                guard queueing else {
                    sendDemo(text, attachments: attachments)
                    return true
                }
                let refs = attachments.map(demoRef(for:))
                for (ref, attachment) in zip(refs, attachments) where ref.kind == .image {
                    sentImages[ref.path] = attachment.data
                }
                enqueue(text, files: refs, originals: attachments)
                return true
            }
        #endif
        guard let sessionID, let channel = channel() else { return false }
        isUploading = true
        defer { isUploading = false }
        var sent: [AttachmentRef] = []
        for attachment in attachments {
            do {
                sent.append(try await Self.upload(attachment, sessionID: sessionID, channel: channel))
            } catch {
                // Images already queued would ride along with the next message: take them back.
                for ref in sent where ref.kind == .image {
                    _ = try? await channel.call(
                        "image.detach", params: ["session_id": .string(sessionID), "path": .string(ref.path)])
                }
                state.addNotice(String(localized: "Couldn't attach \(attachment.name): \(AppModel.describe(error))"))
                return false
            }
        }
        for (ref, attachment) in zip(sent, attachments) where ref.kind == .image {
            sentImages[ref.path] = attachment.data
        }
        noteSent()
        // Still running once the files are up: they wait with the message. Ended meanwhile: they
        // go now, as between turns, unless your Stop holds the queue: then they go after it.
        if queueing, canQueue {
            enqueue(text, files: sent, originals: attachments)
            return true
        }
        if queueHeldByStop {
            gatewayHoldsQueue = false
            enqueue(text, files: sent, originals: attachments)
            return true
        }
        state.sendLocally(
            ([text] + [sent.map(\.line).joined(separator: "\n")]).filter { !$0.isEmpty }
                .joined(separator: "\n\n"))
        await submit(Self.message(text, with: sent), sessionID: sessionID, channel: channel)
        return true
    }

    /// What goes to the agent: queued images reach it with the turn, files only through their
    /// references.
    nonisolated static func message(_ text: String, with sent: [AttachmentRef]) -> String {
        let files = sent.filter { $0.kind == .file }.map(\.line)
        return ([text] + files).filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// Whether `item` can take a reaction: a message in the store, or the newest of its kind, which
    /// the gateway finds without a row. Not when a row Hermes stores as yours (a card, a routine's
    /// result) came after it: the gateway's newest would be that one.
    public func canReact(to item: TranscriptItem) -> Bool {
        guard canSend, let role = Self.role(of: item) else { return false }
        return item.rowID != nil || state.newestIndex(of: role).map { state.items[$0].id } == item.id
    }

    /// Reacts to a message with `emoji`, or clears your reaction with `nil`. The same emoji again
    /// takes it back. Shows at once; a refusal puts the old reactions back with a notice.
    public func react(_ emoji: String?, to item: TranscriptItem) {
        guard canReact(to: item), let sessionID, let channel = channel(), let role = Self.role(of: item) else { return }
        let before = item.reactions
        state.setReactions(Reaction.toggling(emoji, in: before), on: item.id)
        var params: [String: JSONValue] = [
            "session_id": .string(sessionID), "emoji": emoji.map(JSONValue.string) ?? .null, "author": "user",
        ]
        if let rowID = item.rowID {
            params["row_id"] = .number(Double(rowID))
        } else {
            params["newest_role"] = .string(role)
        }
        Task {
            do {
                let result = try await channel.call("message.react", params: .object(params))
                state.setReactions(Reaction.list(result["reactions"]), rowID: result["row_id"]?.intValue, on: item.id)
            } catch {
                state.setReactions(before, on: item.id)
                state.addNotice(String(localized: "Couldn't react: \(AppModel.describe(error))"))
            }
        }
    }

    private static func role(of item: TranscriptItem) -> String? { item.reactionRole }

    /// Attachments go out only between turns, one message at a time.
    /// Not while messages written offline wait: files would go ahead of them.
    public var canSendAttachments: Bool { canSend && !state.isRunning && !isUploading && outbox.isEmpty }

    /// The message box can take files now: between turns, or into the queue behind a reply.
    public var takesAttachments: Bool { canSendAttachments || (canQueue && !isUploading && outbox.isEmpty) }

    /// Sends one file to the gateway: an image into the next turn's queue, anything else into the
    /// chat's workspace. Larger files get longer, at roughly 100 KB/s at worst.
    static func upload(_ attachment: Attachment, sessionID: String, channel: JSONRPCChannel) async throws
        -> AttachmentRef
    {
        if attachment.isTooLarge { throw Attachment.TooLarge(limit: attachment.sizeLimit) }
        let timeout = Duration.seconds(30 + attachment.data.count / 100_000)
        let encoding = Trace.begin("upload.encode", "bytes=\(attachment.data.count)")
        let base64 = attachment.data.base64EncodedString()
        encoding.end(logging: encoding.elapsed >= 100)
        let traced = Trace.begin(
            "upload",
            "kind=\(attachment.kind == .image ? "image" : "file") bytes=\(attachment.data.count) sent_bytes=\(base64.utf8.count)"
        )
        do {
            let ref = try await send(
                attachment, base64: base64, sessionID: sessionID, channel: channel, timeout: timeout)
            let seconds = max(Double(traced.elapsed) / 1000, 0.001)
            traced.end("ok kbps=\(Int(Double(attachment.data.count) / 1024 / seconds))")
            return ref
        } catch {
            traced.end("error=\(Trace.reason(error))")
            throw error
        }
    }

    private static func send(
        _ attachment: Attachment, base64: String, sessionID: String, channel: JSONRPCChannel, timeout: Duration
    ) async throws -> AttachmentRef {
        switch attachment.kind {
        case .image:
            let result = try await channel.call(
                "image.attach_bytes",
                params: [
                    "session_id": .string(sessionID), "content_base64": .string(base64),
                    "filename": .string(attachment.name),
                ], timeout: timeout)
            guard result["attached"]?.boolValue == true, let path = result["path"]?.stringValue else {
                throw GatewayError.invalidResponse
            }
            return AttachmentRef(kind: .image, path: path)
        case .file:
            let result = try await channel.call(
                "file.attach",
                params: [
                    "session_id": .string(sessionID), "name": .string(attachment.name),
                    "data_url": .string("data:application/octet-stream;base64," + base64),
                ], timeout: timeout)
            guard let line = result["ref_text"]?.stringValue, let ref = AttachmentRef(line: line) else {
                throw GatewayError.invalidResponse
            }
            return ref
        }
    }

    /// Answers whether the gateway took the message; when it didn't, the chat says why.
    @discardableResult
    func submit(
        _ text: String, sessionID: String, channel: JSONRPCChannel, extra: [String: JSONValue] = [:]
    ) async -> Bool {
        do {
            var params = ["session_id": JSONValue.string(sessionID), "text": .string(text)].merging(extra) { $1 }
            if queuesOnGateway {
                let id = params["submission_id"]?.stringValue ?? UUID().uuidString
                sentDirectly.insert(id)
                params["submission_id"] = .string(id)
            } else {
                // The dashboard has no such ID; the share extension doesn't send there.
                params["submission_id"] = nil
            }
            let id = params["submission_id"]?.stringValue
            turnTiming.submitted(id, chat: contactID, bytes: text.utf8.count)
            do {
                _ = try await channel.call("prompt.submit", params: .object(params))
                turnTiming.accepted(id, chat: contactID, error: nil)
            } catch {
                turnTiming.accepted(id, chat: contactID, error: error)
                throw error
            }
            return true
        } catch {
            state.addNotice(AppModel.describe(error))
            state.endTurnLocally()
            return false
        }
    }

    private func steer(_ text: String, sessionID: String, channel: JSONRPCChannel) {
        state.steerLocally(text)
        Task { await deliverSteer(text, sessionID: sessionID, channel: channel) }
    }

    /// Steers the running turn with a message already shown as yours. Answers whether the gateway
    /// took it; when it didn't, the chat says why.
    @discardableResult
    func deliverSteer(_ text: String, sessionID: String, channel: JSONRPCChannel) async -> Bool {
        do {
            let result = try await channel.call(
                "session.steer", params: ["session_id": .string(sessionID), "text": .string(text)])
            switch result["status"]?.stringValue {
            case "rejected":
                // The turn ended before the message arrived: send it as the next turn.
                state.beginTurn()
                return await submit(text, sessionID: sessionID, channel: channel)
            case "unconfirmed":
                // Sending it again could ask the agent twice.
                state.addNotice(
                    String(
                        localized:
                            "The Bot may have missed your message. If its reply ignores it, send it again."
                    ))
                return true
            default:
                return true
            }
        } catch {
            state.addNotice(AppModel.describe(error))
            return false
        }
    }

    /// A voice call in this chat came up and lasted `seconds`: its line in the chat, which only
    /// this app keeps (`TranscriptItem.Content.voiceCall`).
    public func addVoiceCall(seconds: Int) {
        state.addVoiceCall(seconds: seconds)
    }

    /// A centred line in this chat, e.g. why a call ended. Only this app keeps it.
    public func addNotice(_ text: String) {
        state.addNotice(text)
    }

    /// Asks the agent to stop the running turn. The gateway confirms with an "interrupted" reply.
    /// Queued messages are held, so stopping doesn't start the next one: by the gateway where it
    /// can, otherwise taken back and held here. Helpers in the background and commands the Bot
    /// left running carry on. A goal isn't stopped by this: Hermes judges what the reply got to
    /// and sends the Bot on (`stopGoal()`).
    public func stop() {
        #if DEBUG
            // The demo's running reply has no gateway to interrupt it.
            if playsDemoReplies, state.isRunning, channel() == nil {
                queue.removeAll(where: \.isFromWidget)
                if ownerHoldsQueue {
                    gatewayHoldsQueue = queue.contains { $0.outbox == nil }
                } else {
                    for index in queue.indices where queue[index].outbox == nil { queue[index].isHeld = true }
                }
                apply(
                    GatewayEvent(
                        type: "message.complete", sessionID: "sample", seq: nil, payload: ["status": "interrupted"]))
                return
            }
        #endif
        guard state.isRunning, let sessionID, let channel = channel() else { return }
        stopFailure = nil
        Task {
            var params: [String: JSONValue] = ["session_id": .string(sessionID)]
            if ownerHoldsQueue {
                // The gateway keeps what's queued there, held, in the same step it stops the reply.
                await dropQueuedWidgetPrompts()
                params["hold_queue"] = true
            } else {
                await holdQueue()
            }
            do {
                _ = try await channel.call("session.interrupt", params: .object(params))
                if goal?.status == .active {
                    state.addNotice(String(localized: "The goal carries on after this reply. Stop Goal ends it."))
                }
            } catch {
                // Still running: the bar over the message box says so, with Retry.
                if state.isRunning { stopFailure = AppModel.describe(error) }
            }
        }
    }

    /// Answers an approval request. The task ends once the gateway has the answer; `nil` when it's
    /// no longer waiting here or there's no link to answer on.
    @discardableResult
    public func answer(
        _ approval: ApprovalPrompt, with choice: ApprovalPrompt.Choice
    ) -> Task<NotificationOutcome, Never>? {
        guard let index = approvals.firstIndex(where: { $0.id == approval.id }) else { return nil }
        let channel = self.channel()
        // The demo has no gateway; its cards answer all the same.
        guard channel != nil || isDemo else { return nil }
        approvals.remove(at: index)
        state.addAnswered(
            AnsweredApproval(command: approval.shortCommand, choice: choice, subject: .init(approval.kind)))
        if choice == .session, !allowedInChat.contains(approval.shortCommand) {
            allowedInChat.append(approval.shortCommand)
            hidesAllowedLine = false
        }
        guard let channel else { return Task { .done } }
        let result: JSONValue = ["choice": .string(choice.rawValue)]
        return Task { await channel.respondConfirmed(to: approval.id, result: result) }
    }

    /// Hides the “Allowed in this chat” line. What Hermes allowed stays allowed, and listed.
    public func hideAllowedInChat() {
        hidesAllowedLine = true
    }

    /// Brings the line back after ✕.
    public func showAllowedLine() {
        hidesAllowedLine = false
    }

    /// Answers the agent's questions. `picked` maps each question ID to the chosen or typed answers.
    /// The task ends once the gateway has them; `nil` when nothing here waits on them.
    @discardableResult
    public func answer(_ prompt: ClarifyPrompt, with picked: [String: [String]]) -> Task<NotificationOutcome, Never>? {
        guard let index = questions.firstIndex(where: { $0.id == prompt.id }), channel() != nil || isDemo else {
            return nil
        }
        let channel = self.channel()
        questions.remove(at: index)
        var answers: [String: JSONValue] = [:]
        for question in prompt.questions {
            let values = picked[question.id] ?? []
            answers[question.id] = values.isEmpty ? .null : .string(ClarifyPrompt.encode(values, for: question))
        }
        state.steerLocally(Self.summary(of: prompt, picked: picked))
        return Task {
            await channel?.respondConfirmed(
                to: prompt.id, result: ["answers": .object(answers), "outcome": "submitted"]) ?? .done
        }
    }

    /// Your answers as your side of the conversation. The card goes once answered, so with several
    /// questions each answer sits under its question; one answer reads as a plain reply.
    static func summary(of prompt: ClarifyPrompt, picked: [String: [String]]) -> String {
        let answered = prompt.questions.compactMap { question in
            picked[question.id]?.joined(separator: ", ").nonBlank.map { (question.text, $0) }
        }
        guard prompt.questions.count > 1 else { return answered.first?.1 ?? "" }
        return answered.map { "\($0.0)\n\($0.1)" }.joined(separator: "\n\n")
    }

    /// The question a message typed in the box answers, as in Grok ("Or answer in the chat below"):
    /// the only one waiting, asking one thing with one answer. Otherwise the card takes the answers,
    /// and a message steers the turn as usual.
    public var questionTheBoxAnswers: ClarifyPrompt? {
        guard questions.count == 1, let prompt = questions.first, prompt.questions.count == 1,
            !prompt.questions[0].allowsMultiple
        else { return nil }
        return prompt
    }

    /// Declines to answer; the agent carries on without the answers.
    public func skip(_ prompt: ClarifyPrompt) {
        guard let index = questions.firstIndex(where: { $0.id == prompt.id }), let channel = channel() else { return }
        questions.remove(at: index)
        state.addNotice(String(localized: "You skipped the question"))
        Task { await channel.respond(to: prompt.id, result: ["outcome": "cancelled"]) }
    }

    /// A chat marked unread stays so while on screen; opening it again (`opened()`) reads it.
    func markViewed() {
        lastViewed = Date()
        unreadCount = 0
        if !isMarkedUnread { wasRead?() }
    }

    // MARK: - Offline cache

    var cacheEntry: CachedThread {
        CachedThread(
            state: state.trimmed(to: CachedThread.itemLimit), lastViewed: lastViewed, unreadCount: unreadCount,
            sideQuestions: sideQuestions, backgroundTasks: backgroundTasks,
            backgroundResults: Array(backgroundResults.suffix(20)), heldMessages: queue.filter(\.isHeld), goal: goal,
            markedUnreadAt: markedUnreadAt, returnPoint: returnPoint, usage: usage)
    }

    #if DEBUG
        /// The demo: a sent message gets a scripted reply, as there's no gateway to answer it.
        var playsDemoReplies = false
        /// How the scripted reply's pauses scale: tests that only want its outcome set 0, so a
        /// busy run can't stretch its ten seconds past their deadline. The steps keep their order.
        var demoReplyPace = 1.0
        /// The demo: a widget's prompt was answered, so its page can change (`DemoWidget`).
        var demoWidgetAnswered: ((String) -> Void)?
        /// The demo keeps a file you send where its player can read it back (`MediaStore.demoFiles`).
        var demoFileSent: ((String, Data) -> Void)?

        /// Where the demo says a file went. A voice note gets a folder of its own, as each one sent
        /// is a new file the player mustn't mix up with the last.
        func demoRef(for attachment: Attachment) -> AttachmentRef {
            let folder =
                VoiceNote.isVoiceNote(attachment.name) ? "demo-\(UUID().uuidString.prefix(8).lowercased())/" : ""
            let ref = AttachmentRef(kind: attachment.kind, path: "/home/hermes/shared/" + folder + attachment.name)
            if ref.kind == .file { demoFileSent?(ref.path, attachment.data) }
            return ref
        }
        /// The demo: the history a chat holding only its last messages loads when search opens an
        /// older one (`loadDemoHistory()`).
        var demoFullHistory: [HistoryMessage]?

        /// The demo: this chat is reconnecting, and comes back a few seconds after you first look at
        /// it or write to it, so what waits to send goes (`ChatThread+Outbox.swift`).
        @ObservationIgnored var demoComesBack = false

        func showDemoReconnecting() {
            sessionID = nil
            detachedAt = .now
            demoComesBack = true
        }

        func comeBackInDemo() {
            guard demoComesBack else { return }
            demoComesBack = false
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(8))
                guard let self, sessionID == nil else { return }
                sessionID = "sample"
                detachedAt = nil
                flushOutbox()
            }
        }

        /// The demo: a message with files shows as sent, as there's no gateway to upload them to.
        func sendDemo(_ text: String, attachments: [Attachment]) {
            let refs = attachments.map(demoRef(for:))
            for (ref, attachment) in zip(refs, attachments) where ref.kind == .image {
                sentImages[ref.path] = attachment.data
            }
            state.sendLocally(
                ([text] + [refs.map(\.line).joined(separator: "\n")]).filter { !$0.isEmpty }.joined(separator: "\n\n"))
            playDemoReply()
        }

        /// Tests and previews: a chat already open and showing `state`.
        static func sample(_ contactID: Contact.ID, state: ThreadState) -> ChatThread {
            let thread = ChatThread(contactID: contactID, channel: { nil })
            thread.state = state
            thread.sessionID = "sample"
            thread.hasFullHistory = true
            thread.gatewayIsUnencrypted = { false }
            thread.phase = .ready
            return thread
        }
    #endif
}
