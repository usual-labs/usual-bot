import Foundation
import Observation
import os

/// The app's top-level state: which gateway it's signed in to, whether the socket is up,
/// and the contacts it reports.
@MainActor
@Observable
public final class AppModel {
    public enum Session: Equatable {
        case signedOut
        case signingIn(GatewayAddress)
        case signedIn(GatewayAddress)
    }

    public enum Link: Equatable {
        case connecting
        case online(GatewayReady.Dialect)
        /// Lost the gateway; retrying in the background.
        case offline(String)
    }

    public internal(set) var session: Session = .signedOut
    public internal(set) var link: Link = .connecting {
        didSet {
            if link.isOnline {
                offlineSince = nil
                linkCode = nil
            } else if offlineSince == nil {
                offlineSince = .now
            }
        }
    }
    /// The last drop's code (`ErrorCode.connection`), until the link is back.
    public internal(set) var linkCode: ErrorCode?
    /// When the link last stopped being online; `nil` while it is.
    public internal(set) var offlineSince: Date?
    /// The device has a route to the network (`watchNetwork()`).
    public internal(set) var hasNetwork = true
    /// The demo shows its link state (`showDemoLinkDown`).
    @ObservationIgnored var showsDemoLink = false
    @ObservationIgnored var networkRoute: String?
    @ObservationIgnored var networkWatcher: NetworkWatcher?
    /// The wait for the next roster read, which `readRosterSoon()` cuts short.
    @ObservationIgnored var rosterWait: Task<Void, Never>?
    @ObservationIgnored var lastRosterRead: ContinuousClock.Instant?
    /// The agents and rooms the gateway reports, in its own terms. Show `sidebarContacts` instead.
    public internal(set) var contacts: [Contact] = [] {
        didSet {
            nameRoomMembers()
            syncVoiceBots()
        }
    }
    /// Bots hidden from the sidebar, here or in the official app. They still work, and still reply
    /// in rooms; Settings lists them to show again.
    public internal(set) var hiddenBots: [Contact] = [] {
        didSet {
            nameRoomMembers()
            syncVoiceBots()
        }
    }
    /// The Advanced view rather than the Simple one (`AppView`). The app sets it from the setting,
    /// so the chat list follows a change at once.
    public var isAdvancedView = AppView.isAdvanced
    /// The chat on screen, if any. Its replies don't count as unread.
    public var visibleContactID: Contact.ID? {
        didSet {
            showVisibleChat()
            let shown = visibleContactID
            let changed = shown != oldValue
            guard shown != nil || changed else { return }
            if changed { reportFocusWhenDrawn() }
            // Every ⌘-Tab away and back sets this; the window's next frame needs only the chat's
            // own state, set above.
            whenDrawn { [weak self] in
                guard let self else { return }
                if let shown { alertsCleared?(shown) }
                // A room reads its messages with the roster, which comes often while one is on screen.
                if let shown, changed, rooms[shown] != nil { readRosterSoon() }
                if changed {
                    // The pane opens its chat only as it appears: one still on screen when you come
                    // back to the app (the notification shade cleared this) would wait for the roster.
                    attachVisibleChat()
                    readBotDeliveries()
                }
            }
        }
    }
    /// Runs what's given after the frame being drawn has gone to the screen (`whenDrawn`). The app
    /// sets it; without it, that work runs at once.
    @ObservationIgnored public var afterFrame: (@MainActor (@escaping @MainActor () -> Void) -> Void)?
    /// A `reportFocusWhenDrawn()` is waiting for the frame.
    @ObservationIgnored var focusReportWaiting = false
    /// How many times `reportFocus()` ran, for tests.
    @ObservationIgnored var focusReports = 0
    /// You've stepped away from this Mac, though the app may still be in front
    /// (`UserIdle.readingAfter`, or the screen off): the chat on screen isn't being read, so it
    /// isn't marked read and the gateway hears none open.
    /// The first input after it reads the chat on screen, as opening it does.
    public internal(set) var isUserAway = false {
        didSet {
            guard isUserAway != oldValue else { return }
            Trace.event(isUserAway ? "user.away" : "user.back")
            showVisibleChat()
        }
    }
    /// How long you've left this Mac alone, and whether its screen is off: `UserIdle` once the app
    /// calls `watchAway()`; tests drive it.
    @ObservationIgnored var idleNow: @MainActor () -> UserIdle.State = { .here }
    /// Not using this Mac (`UserIdle.after`), as last looked: it doesn't hear first.
    @ObservationIgnored var isIdle = false
    @ObservationIgnored var awayWatch: Task<Void, Never>?
    /// Chats on screen in Mac windows of their own (`ChatWindow`), by window, while you're at the
    /// app. Their replies don't count as unread either.
    public internal(set) var windowChats: [String: Contact.ID] = [:] {
        didSet {
            guard windowChats != oldValue else { return }
            showVisibleChat()
            reportFocus()
            for id in Set(windowChats.values).subtracting(oldValue.values) {
                alertsCleared?(id)
                if let contact = contacts.first(where: { $0.id == id }), contact.kind == .agent, contact.chatID != nil {
                    openThread(for: contact)
                }
            }
        }
    }
    /// The Mac windows you're at (`setWindowFocused(_:window:)`).
    @ObservationIgnored var focusedWindows: Set<String> = []
    /// The chat window in front (`setKeyWindow(_:window:)`); `nil` while it's the main window.
    @ObservationIgnored var keyChatWindow: String?
    /// A chat to open, say because you tapped its notification. The window clears it.
    public var requestedContactID: Contact.ID?
    /// A message to show once its chat is open, from a copied link (`ChatLink`). The window clears it.
    public var requestedMessage: MessageRequest?
    /// Why a link couldn't be followed, for the window to show until you dismiss it.
    public var linkNotice: String?
    /// A moment marked as slow for diagnostics (`markSlowMoment`): the window says so briefly.
    public var markedMoments = 0
    /// A file to show beside its chat, asked for from the ⌥Space panel. The window clears it.
    public var requestedFile: FileRequest?
    /// Choose who to write to, asked for by a `usualbot://new` link or the app icon's New Message.
    /// The window (iPhone) or the ⌥Space panel (Mac) clears it.
    public var requestedNewMessage = false
    /// Show "Waiting on you", asked for by a `usualbot://waiting` link, the app icon's Waiting on You
    /// or a widget. The window clears it.
    public var requestedWaiting = false
    /// The gateway whose "You're in" shows, once, after its first sign-in on this device.
    public var youreIn: SavedGateway.ID?
    /// Open Settings › Gateway, from the Mac's Check Hermes… The Settings window clears it.
    public var requestedCheckup = false
    /// Show the Plugins sheet, from the Mac's Plugins… The main window clears it.
    public var requestedPlugins = false
    /// Show Bring Over, asked for by the Mac's File menu or the Welcome. The window clears it.
    public var requestedBringOver = false
    /// Bring Over, before sign-in, asks the Welcome for one of its screens. The Welcome clears it.
    public var requestedWelcomeStep: FirstRunDetour?
    /// Show "What should it help with?" (`FirstBotView`), after "I'm new" signs in. The window
    /// clears it.
    public var requestedFirstBot = false
    /// A Grok Bot import the main Bot is running, until its Bots are here and you've seen them
    /// (`AppModel+BringOver.swift`). Kept on this device, never in the demo.
    public internal(set) var bringingOver: BringingOver? {
        didSet { if !isDemo { BringingOver.save(bringingOver, to: defaults) } }
    }
    /// Version, health and account, once the Machine tab asked for them.
    public internal(set) var gatewayDetails: GatewayDetails?
    /// The last sign-in or connection problem, for the connect screen.
    public internal(set) var problem: String? {
        didSet { if problem == nil { problemCode = nil } }
    }
    /// `problem`'s code (`ErrorCode.signIn`). Set after it: clearing `problem` clears this.
    public internal(set) var problemCode: ErrorCode?
    /// Show Report a Problem, filled in from what asked. The window clears it.
    public var requestedReport: ReportRequest?
    /// Show Ask Hermes (`askHermes(_:)`). The window in front shows it and clears it.
    public var askHermesRequest: AskHermesRequest?
    /// What the user last typed into the gateway field.
    public var gatewayInput: String
    /// The Hermes machines the connect screen offers to connect to, set by the app: the tailnet's
    /// on iPhone, this Mac's on the Mac. `nil` offers none.
    public var hermesFinder: HermesFinder?
    /// Reading the saved sign-in at launch (the Keychain may ask first): a splash, not the connect
    /// screen, shows meanwhile.
    public private(set) var isRestoring: Bool
    /// Set by the app to hear what you aren't looking at, e.g. to notify you. Rooms are contacts too.
    @ObservationIgnored public var agentAlerted: ((Contact, AgentAlert) -> Void)?
    /// A request alerted about is over: answered elsewhere, or withdrawn. Gets the alert's ID.
    @ObservationIgnored public var alertWithdrawn: ((String) -> Void)?
    /// You've seen a chat, or signed out (`nil`), so what was said about it can go.
    @ObservationIgnored public var alertsCleared: ((Contact.ID?) -> Void)?

    /// The gateways this device is signed in to, the one in use among them.
    public internal(set) var gateways: [SavedGateway] = []
    /// Where Cancel goes back to while you add a gateway (`addGateway()`).
    public internal(set) var returnGatewayID: SavedGateway.ID?
    /// How you said you're starting on the Welcome screen, for what follows the first sign-in.
    public var firstRunPath: FirstRunPath?
    /// Gateways not in use that have notifications waiting (`showNews(on:)`).
    public internal(set) var gatewaysWithNews: Set<SavedGateway.ID> = []
    /// A scanned or linked gateway waiting for your yes (`acceptSetup(_:presenter:)`).
    public internal(set) var setupOffer: GatewaySetup?
    /// Why a `usualbot://setup` link couldn't be used.
    public internal(set) var setupProblem: String?
    /// The name a setup code gave the gateway being signed in to (`takeSetupName(for:)`).
    @ObservationIgnored var setupName: (address: GatewayAddress, name: String)?

    let tokenStore: any TokenStore
    let http: any HTTPTransport
    private let makeSocket: GatewayConnector.SocketFactory
    let defaults: UserDefaults
    /// Where the window keeps the open chat (`rememberedKeys`): the app's own defaults, which
    /// `@AppStorage` reads, even when the model's are the demo's.
    let selectionDefaults: UserDefaults
    @ObservationIgnored var gatewayList: GatewayList
    let cache: OfflineCache
    @ObservationIgnored var lastSaved: OfflineCache.Snapshot?
    var auth: AuthSession?
    var signInTask: Task<Void, Never>?
    var linkTask: Task<Void, Never>?
    /// Whether the app is on screen; the socket stays closed while it isn't.
    var isForeground = true
    /// iOS gave the app a moment in the background (`checkIn()`, `warmUp`, a notification's action).
    var isCheckingIn = false
    /// Siri and Shortcuts actions using the link (iPhone, `BackgroundLink`): a check-in ending
    /// meanwhile leaves the link to them.
    @ObservationIgnored public var shortcutsRunning = 0
    /// Voice calls using the link (iPhone): leaving the app keeps the socket while one is live.
    @ObservationIgnored public var callsRunning = 0
    /// The last call ended while the app was away: `BackgroundLink` starts the usual let-go path.
    @ObservationIgnored public var callHoldEnded: (@MainActor () -> Void)?
    /// Text links (`usualbot://chat/<id>?text=`) opened before the drafts were read, which would
    /// replace them: put in the box once they are (`begin`).
    @ObservationIgnored var pendingPrefills: [(id: Contact.ID, text: String)] = []
    /// Notification actions being answered (`answer(_:in:on:within:)`), whose link stays up for them.
    @ObservationIgnored var answeringNotifications = 0
    /// Counts roster reads, so `checkIn()` knows when this link has read the gateway.
    @ObservationIgnored var rosterReads = 0
    /// When the app came back, or a notification was tapped, until the chat on screen is ready: `Trace`'s `resume`.
    @ObservationIgnored var resumedAt: ContinuousClock.Instant?
    /// The socket while the link is online.
    @ObservationIgnored var channel: JSONRPCChannel?
    /// Whether that socket takes `client.activity` (`reportActivity()`).
    @ObservationIgnored var reportsActivity = false
    /// Whether the last `client.activity` named a chat, so "none" is said once.
    @ObservationIgnored var lastActivityHadSessions = false
    /// The gateway process's event numbering, for replaying what a short drop missed.
    @ObservationIgnored private var replayEpoch: String?
    /// Events for a session no chat holds yet, by session: what arrived while a chat attached.
    /// Kept only while some chat is opening; a later opening takes a later snapshot.
    @ObservationIgnored private(set) var earlyEvents: [String: [GatewayEvent]] = [:]
    @ObservationIgnored var threads: [Contact.ID: ChatThread] = [:]
    @ObservationIgnored var routineLists: [Contact.ID: RoutineList] = [:]
    /// The gateway's Hermes version, read once for what its cron routes take (`routineFeatures()`).
    @ObservationIgnored var routineFeatureRead: Task<RoutineFeatures?, Never>?
    @ObservationIgnored var skillLists: [Contact.ID: SkillList] = [:]
    @ObservationIgnored var vaultLists: [Contact.ID: VaultList] = [:]
    @ObservationIgnored var appLists: [Contact.ID: MCPServerList] = [:]
    @ObservationIgnored var connectorLists: [Contact.ID: ConnectorList] = [:]
    @ObservationIgnored var allowLists: [Contact.ID: AlwaysAllowList] = [:]
    /// Every Bot's gateway voice and dictation, for Settings › Voice.
    public let voice: AllBotsVoice
    /// Stills: Settings › Voice writes or confirms as soon as it opens.
    public var demoVoiceWriteOnOpen = false
    public var demoVoiceConfirmOnOpen = false
    /// Bots made, renamed, re-pictured or deleted here that a roster read may not show yet.
    @ObservationIgnored var rosterHolds = RosterHolds()
    /// Where Bots renamed on the gateway (`hermes profile rename`) went, old ID to new, so whatever
    /// still holds an old ID can follow it (`currentID(for:)`).
    @ObservationIgnored var renamedAgents: [Contact.ID: Contact.ID] = [:]
    @ObservationIgnored var rooms: [Contact.ID: RoomThread] = [:] {
        didSet { nameRoomMembers() }
    }
    /// The room calls the gateway takes (`groups.capabilities`), read once per link: an update
    /// restarts the gateway, and so the link.
    @ObservationIgnored var roomCalls: RoomCalls?
    /// Agents' computers, once a chat asked about one.
    @ObservationIgnored var screens: [Contact.ID: BotScreen] = [:]
    /// Agents' browsers (`usual-bot` plugin), once a chat asked about one.
    @ObservationIgnored var browsers: [Contact.ID: BotBrowser] = [:]
    /// Agents' shells (`usual-bot` plugin), once a chat's terminal drawer asked about one.
    @ObservationIgnored var terminals: [Contact.ID: BotTerminal] = [:]
    let makeScreenSocket: ScreenSocketFactory
    /// Chats' messages ready to search (`searchMessages`).
    @ObservationIgnored let messageIndex = MessageIndex()
    /// Each chat's files, images and links, for the Library.
    @ObservationIgnored let libraryIndex = LibraryIndex()
    /// Messages the gateway found in history this device hasn't loaded (`lookUpMessages`).
    let gatewaySearch = GatewaySearch()
    /// Counts finished room edits, so a room list read before one can't undo it.
    @ObservationIgnored var roomEdits = 0
    /// The demo has no gateway, so room edits happen here alone.
    @ObservationIgnored var isDemo = false
    #if DEBUG
        /// Shows the demo's other made-up gateway (`AppModel.demo()`), which nothing connects to.
        @ObservationIgnored var demoSwitch: ((SavedGateway) -> Void)?
        /// `--demo-first-run`'s way in: any sign-in from the Welcome screen enters the demo.
        @ObservationIgnored var demoEnter: (() -> Void)?
    #endif
    /// Images and files agents name in chats, read from the gateway.
    @ObservationIgnored public private(set) lazy var media = MediaStore(
        auth: { [weak self] in self?.auth },
        chat: { [weak self] profile in
            self?.contacts.first { $0.kind == .agent && ($0.details?.profile ?? $0.id) == profile }?.chatID
        })
    /// The state of pull requests and issues replies link to, read from the gateway.
    @ObservationIgnored public private(set) lazy var trackedLinks = TrackedLinkStore(
        auth: { [weak self] in self?.auth }, gateway: { [weak self] in self?.activeGateway?.id })
    @ObservationIgnored public private(set) lazy var voiceLive = VoiceLiveService(auth: { [weak self] in self?.auth })
    @ObservationIgnored public private(set) lazy var transcriber = GatewayTranscriber(
        auth: { [weak self] in self?.auth }, isDemo: { [weak self] in self?.isDemo ?? false })
    @ObservationIgnored public private(set) lazy var speaker = GatewaySpeaker(
        auth: { [weak self] in self?.auth }, isDemo: { [weak self] in self?.isDemo ?? false })
    /// How the gateway reaches you when this app can't.
    @ObservationIgnored public private(set) lazy var push: PushSettings = {
        let push = PushSettings(
            auth: { [weak self] in self?.auth }, relay: { [weak self] in self?.relay },
            gateway: { [weak self] in self?.activeGateway }, defaults: defaults)
        // What marks chats read here is what the gateway hears.
        push.isAway = { [weak self] in self?.isIdle ?? false }
        push.isAwayFromReading = { [weak self] in self?.isUserAway ?? false }
        return push
    }()
    /// This device's entry in Usual's push relay.
    @ObservationIgnored public internal(set) lazy var relay = PushRelay.fromMainBundle()
    /// Bots using this iPhone's Calendar, Reminders, Contacts and location (`AppModel+Phone`).
    @ObservationIgnored public private(set) lazy var phone = makePhoneAccess()
    /// A newer TestFlight build, in TestFlight builds; other builds never ask.
    @ObservationIgnored public internal(set) lazy var update = AppUpdate.fromMainBundle()
    /// What works on the gateway and what's worth doing there, for Settings › Gateway.
    @ObservationIgnored public private(set) lazy var checkup = GatewayCheckup(
        auth: { [weak self] in self?.auth }, channel: { [weak self] in self?.channel },
        profiles: { [weak self] in await self?.checkupProfiles() ?? [] },
        installPlugin: { [weak self] in try await self?.installPlugin() ?? false },
        gatewayCameBack: { [weak self] in await self?.gatewayCameBack() },
        pluginProcess: { [weak self] in self?.push.processNow },
        restartSeen: { [weak self] before, wentQuiet in
            self?.push.restartSeen(since: before, wentQuiet: wentQuiet) ?? false
        })
    /// Token use across Bots, for Settings › Usage.
    @ObservationIgnored public internal(set) lazy var usage = UsageOverview(
        auth: { [weak self] in self?.auth },
        agents: { [weak self] in self?.contacts.filter { $0.kind == .agent } ?? [] })
    /// The messaging apps Hermes runs, and who asks to message the Bots there (`AppModel+Messaging`).
    @ObservationIgnored public internal(set) lazy var messaging = MessagingApps(
        auth: { [weak self] in self?.auth }, defaults: defaults,
        gatewayKey: { [weak self] in self?.auth.map { $0.gateway.baseURL.absoluteString } })
    /// Each Bot's subscription limits, for Settings › Usage and rooms.
    @ObservationIgnored public internal(set) lazy var planLimits = PlanLimitOverview(
        channel: { [weak self] in self?.channel },
        agents: { [weak self] in self?.contacts.filter { $0.kind == .agent } ?? [] })
    /// The Hermes Cloud machines the Hermes in use lists, for Settings › Gateway and Add Gateway.
    @ObservationIgnored public private(set) lazy var cloudMachines = CloudMachines { [weak self] in
        await self?.cloudHome()
    }
    /// The default model, provider sign-ins and keys, for Settings › Model.
    @ObservationIgnored public private(set) lazy var modelSetup = ModelSetup(
        auth: { [weak self] in self?.auth }, channel: { [weak self] in self?.channel })
    /// Whether this gateway can back up and restore Bots (`AppModel+Backups`).
    @ObservationIgnored public private(set) lazy var backups = BotBackups(
        auth: { [weak self] in self?.auth }, isDemo: { [weak self] in self?.isDemo ?? false })
    /// Agents' own pictures from the official app; agents without one keep the app's characters.
    @ObservationIgnored public let pictures = BotPictures()
    /// Which Bots have a routine running right now.
    @ObservationIgnored public private(set) lazy var runningRoutines = RunningRoutines { [weak self] in self?.auth }
    /// Every Bot's routine results filed in the Inbox (`AppModel+Inbox`).
    @ObservationIgnored public internal(set) lazy var inbox = makeInbox(
        GatewayInbox(channel: { [weak self] in self?.channel }, auth: { [weak self] in self?.auth }))
    /// The Inbox's read in a moment, and when it last read every Bot.
    @ObservationIgnored var inboxRead: Task<Void, Never>?
    @ObservationIgnored var inboxReadAt: ContinuousClock.Instant?
    /// Bots the waiting Inbox read will list; `nil` is every Bot.
    @ObservationIgnored var inboxSoonProfiles: Set<String>?
    /// Set when a notification asks for the Inbox; the Mac window that shows it clears it.
    public var requestedInbox = false
    /// How the sidebar is grouped.
    @ObservationIgnored public let sections: SidebarSections
    /// Chats snoozed on this device.
    @ObservationIgnored public let snoozes: ChatSnoozes
    /// Paused Bots, and which of their routines to turn back on (`AppModel+Pause`).
    @ObservationIgnored public let pauses: BotPauses
    /// When the last pause or resume left half-done was taken up again (`settlePauses`).
    @ObservationIgnored var lastPauseSettle: ContinuousClock.Instant?
    /// What's typed and not sent in each chat and room, on this device only.
    @ObservationIgnored public let drafts: Drafts
    /// What you shared from other apps, waiting for you to choose a chat for it.
    @ObservationIgnored public let shared: SharedInbox
    /// Settings › Privacy's lock, which covers the app's chats until you unlock it.
    @ObservationIgnored public let lock: AppLock
    /// The app reaches the gateway through its own Tailscale device (iPhone), which the share
    /// extension can't use: it then hands what you share to the app.
    @ObservationIgnored public var reachesGatewayOnlyInApp = false {
        didSet { if reachesGatewayOnlyInApp != oldValue { publishShareTargets() } }
    }
    /// You messaged a Bot or room: the contact, its conversation ID for the system's share
    /// suggestions (`ShareTargets.conversationID`). Never in the demo.
    @ObservationIgnored public var messageSent: ((Contact, String) -> Void)?
    /// Signing out of a gateway: the system's suggestions for its chats go (the `ShareTargets.key`).
    @ObservationIgnored public var shareSuggestionsForgotten: ((String) -> Void)?
    /// Something the share sheet sent through the app couldn't go as it was, and waits for you.
    @ObservationIgnored public var sharedNeedsYou: (() -> Void)?
    /// How far each Bot Chat was read, shared with your other devices through the gateway.
    @ObservationIgnored lazy var readSync: ReadSync = {
        let sync = ReadSync(auth: { [weak self] in self?.auth }, chats: { [weak self] in self?.readableChats ?? [] })
        sync.cleared = { [weak self] in self?.alertsCleared?($0) }
        return sync
    }()

    /// How often the roster is read with nothing to watch. Each read is a large reply on a socket
    /// whose calls the gateway takes in turn, so on a slow network it holds up the chat behind it.
    /// A change to a chat elsewhere (`sessions.changed`) brings the next read forward.
    static let rosterInterval: Duration = .seconds(30)
    /// How often it's read while rooms need it (`rosterWatchesRooms`), as rooms learn of new
    /// messages only from the roster, and while a notification's check-in waits on it.
    static let busyRosterInterval: Duration = .seconds(5)
    /// Chats opening alongside the one on screen; see `attachChats`.
    static let backgroundOpens = 2
    private static let log = Logger(subsystem: "UsualBot", category: "app")

    public convenience init() {
        self.init(
            tokenStore: KeychainTokenStore.forApp(), http: URLSession.shared, defaults: .standard,
            cache: OfflineCache(), draftsDirectory: Drafts.deviceDirectory, share: .appGroup(),
            selectionDefaults: .standard, lockStore: KeychainAppLockStore())
    }

    /// Sends all gateway traffic, requests and the socket alike, through the session `session`
    /// returns at the time, e.g. one routed through the app's own Tailscale device.
    public convenience init(session: @escaping @Sendable () async throws -> URLSession) {
        self.init(
            tokenStore: KeychainTokenStore.forApp(), http: SessionTransport(session: session), defaults: .standard,
            cache: OfflineCache(), draftsDirectory: Drafts.deviceDirectory, share: .appGroup(),
            selectionDefaults: .standard, lockStore: KeychainAppLockStore(),
            makeSocket: { URLSessionWebSocket(url: $0, session: try await session()) },
            makeScreenSocket: { URLSessionScreenSocket(url: $0, session: try await session()) })
    }

    init(
        tokenStore: any TokenStore, http: any HTTPTransport, defaults: UserDefaults, cache: OfflineCache,
        draftsDirectory: URL? = nil, share: ShareContainer? = nil, selectionDefaults: UserDefaults? = nil,
        lockStore: (any AppLockStore)? = nil,
        makeSocket: @escaping GatewayConnector.SocketFactory = { URLSessionWebSocket(url: $0) },
        makeScreenSocket: @escaping ScreenSocketFactory = { URLSessionScreenSocket(url: $0) }
    ) {
        self.makeScreenSocket = makeScreenSocket
        self.tokenStore = tokenStore
        self.http = http
        self.defaults = defaults
        self.selectionDefaults = selectionDefaults ?? defaults
        let list = GatewayList(defaults: defaults)
        gatewayList = list
        self.cache = cache
        self.makeSocket = makeSocket
        sections = SidebarSections(defaults: defaults)
        snoozes = ChatSnoozes(defaults: defaults)
        pauses = BotPauses(defaults: defaults)
        bringingOver = BringingOver.load(from: defaults)
        drafts = Drafts(directory: draftsDirectory)
        shared = SharedInbox(container: share)
        // The real app's is the Keychain; the demo's and the tests' are kept in memory.
        lock = AppLock(store: lockStore ?? MemoryAppLockStore())
        voice = AllBotsVoice(auth: { nil }, isOnline: { false })
        let active = list.activeAddress
        gatewayInput = active?.baseURL.absoluteString ?? ""
        isRestoring = active != nil
        gateways = list.load()
        drafts.recovered = { [weak self] in self?.restoreOutboxes() }
        sections.save = { [weak self] profile, placement in
            guard let channel = self?.channel else { throw GatewayError.disconnected }
            try await BotMetaWrite.setSection(placement, profile: profile, on: channel)
        }
        sections.savePin = { [weak self] profile, isPinned in
            guard let channel = self?.channel else { throw GatewayError.disconnected }
            try await BotMetaWrite.setPinned(isPinned, profile: profile, on: channel)
        }
        watchSnoozes()
        voice.bind(
            auth: { [weak self] in self?.auth },
            isOnline: { [weak self] in self?.link.isOnline == true })
    }

    /// Resumes the saved session, if this device has one.
    public func restore() async {
        defer { isRestoring = false }
        guard case .signedOut = session, returnGatewayID == nil, let gateway = activeGateway?.address else { return }
        // Off the main thread: macOS can hold a Keychain read behind an access prompt, and the
        // window must stay responsive while it waits.
        let store = tokenStore
        let reading = Trace.begin("launch.keychain")
        let tokens = await Task.detached { try? store.load(for: gateway) }.value
        reading.end(tokens == nil ? "none" : "ok")
        guard case .signedOut = session, returnGatewayID == nil, let tokens else { return }
        let loading = Trace.begin("launch.cache")
        loadCache(for: gateway)
        loading.end("chats=\(threads.count)")
        Trace.first("launch.cached")
        // The saved chat list's first frame.
        let chats = contacts.count
        afterFrame?({ Trace.first("launch.list", "chats=\(chats) since_exec_ms=\(Diagnostics.sinceExec)") })
        begin(authSession(for: gateway, tokens: tokens))
    }

    /// Signs in to the gateway typed into `gatewayInput` through the browser.
    public func signIn(presenter: any SignInPresenter) {
        #if DEBUG
            if let demoEnter { return demoEnter() }
        #endif
        problem = nil
        #if DEBUG
            // The demo's machines are made up, and the demo never contacts anything.
            if isDemo {
                problem = String(localized: "The demo doesn't connect to Hermes. Cancel goes back to it.")
                return
            }
        #endif
        let gateway: GatewayAddress
        do {
            gateway = try GatewayAddress(parsing: gatewayInput)
        } catch {
            problem = Self.describe(error)
            problemCode = .signIn(error)
            return
        }
        session = .signingIn(gateway)
        signInTask = Task {
            do {
                // Signing in again to a saved gateway that lost its sign-in is fine; a second
                // copy of one that has it, or a third gateway, isn't.
                let store = tokenStore
                let saved = gateways.first { $0.address == gateway }
                if saved != nil, await Task.detached(operation: { try? store.load(for: gateway) }).value != nil {
                    throw GatewayListError.alreadyConnected
                }
                if saved == nil, gateways.count >= Self.gatewayLimit { throw GatewayListError.full }
                let status = try await GatewayStatus.fetch(gateway, http: http)
                guard status.supportsNativeSignIn else { throw GatewayError.signInUnsupported }
                let tokens = try await NativeSignIn.run(gateway: gateway, http: http, presenter: presenter)
                try? tokenStore.save(tokens, for: gateway)
                if saved == nil {
                    let added = SavedGateway(address: gateway, name: takeSetupName(for: gateway) ?? newGatewayName)
                    gateways.append(added)
                    offerYoureIn(added)
                }
                gatewayList.save(gateways)
                gatewayList.activeAddress = gateway
                returnGatewayID = nil
                gatewayInput = gateway.baseURL.absoluteString
                if let saved { putBackRemembered(of: saved.id) } else { forgetRemembered() }
                loadCache(for: gateway)
                begin(authSession(for: gateway, tokens: tokens))
            } catch {
                if case .signingIn = session { session = .signedOut }
                if (error as? GatewayError) != .cancelled {
                    problem = Self.describe(error, for: gateway)
                    problemCode = .signIn(error)
                }
            }
        }
    }

    public func cancelSignIn() {
        signInTask?.cancel()
    }

    /// Drops the socket and connects again at once, e.g. after the route to the gateway changed.
    public func reconnect() {
        guard let auth else { return }
        connect(auth)
    }

    /// Signs out of the gateway in use, then goes on to the other one, if there is one.
    public func signOut() {
        guard let gone = activeGateway else {
            leave(forgetting: true)
            session = .signedOut
            return
        }
        alertsCleared?(nil)
        push.forgetAlerts(of: gone.id)
        leave(forgetting: true)
        gateways.removeAll { $0.id == gone.id }
        gatewayList.save(gateways)
        if let next = gateways.first {
            activate(next)
        } else {
            gatewayList.activeAddress = nil
            forgetRemembered()
            // The gateway's gone, so its address mustn't read as filled in on the connect screen.
            gatewayInput = ""
            session = .signedOut
        }
    }

    #if DEBUG
        /// The demo's way in (`AppModel.demo()`): shows this state as signed in and online without
        /// a gateway. Nothing connects, because there is no session to connect with.
        func showDemo(
            gateway: GatewayAddress, contacts: [Contact], threads: [Contact.ID: ChatThread],
            rooms: [Contact.ID: RoomThread], routines: [Contact.ID: RoutineList], skills: [Contact.ID: SkillList],
            vaults: [Contact.ID: VaultList], apps: [Contact.ID: MCPServerList]
        ) {
            isDemo = true
            session = .signedIn(gateway)
            link = .online(.canonical)
            self.contacts = contacts
            self.threads = threads
            self.rooms = rooms
            for (id, thread) in threads {
                wireAlerts(of: thread, id: id)
                // `/restart` in the demo's chats runs the demo's restart.
                wireRestart(of: thread)
            }
            for (id, room) in rooms { wireAlerts(of: room, id: id) }
            routineLists = routines
            skillLists = skills
            vaultLists = vaults
            appLists = apps
            sections.save = { _, _ in }
            sections.savePin = { _, _ in }
            sections.reconcile(contacts)
            push.showDemo()
        }
    #endif

    // MARK: - Connection

    func begin(_ auth: AuthSession) {
        self.auth = auth
        session = .signedIn(auth.gateway)
        sections.load(for: auth.gateway)
        sections.reconcile(contacts)
        snoozes.load(for: auth.gateway)
        pauses.load(for: auth.gateway)
        phone.load(for: auth.gateway)
        drafts.load(for: auth.gateway)
        // Before the gateway answers, so the muted marks show offline too.
        push.loadAlertsIfNeeded()
        for pending in pendingPrefills { prefill(pending.text, in: pending.id) }
        pendingPrefills = []
        restoreOutboxes()
        connect(auth)
    }

    func connect(_ auth: AuthSession) {
        link = .connecting
        linkTask?.cancel()
        linkTask =
            isForeground || isCheckingIn || callsRunning > 0 ? Task { await stayConnected(auth) } : nil
    }

    /// On iPhone the app closes the socket when it goes to the background, where iOS would cut it
    /// anyway, and reconnects when it comes back; open chats reload from the gateway then.
    public func setForeground(_ foreground: Bool) {
        guard foreground != isForeground else { return }
        isForeground = foreground
        Trace.event(foreground ? "app.foreground" : "app.background", Trace.fields("link=\(link.traceName)"))
        resumedAt = foreground ? .now : nil
        // Started while the phone was locked, the drafts may only be readable now.
        if foreground { drafts.readAgainIfUnreadable() }
        showVisibleChat()
        guard let auth else { return }
        if !foreground { saveCache(for: auth.gateway) }
        // A notification woke the app, which connected (`warmUp`): you tapped it, so keep that link.
        if foreground, isCheckingIn, linkTask != nil {
            isCheckingIn = false
            attachVisibleChat()
            return
        }
        connect(auth)
    }

    /// Whether a chat is on screen and you're reading it: its replies don't count as unread, and
    /// it's marked read. Not while the app is away: a chat that loads in the background, say for a
    /// notification, isn't read just because it was the one open when you left. Nor while you're
    /// away from this Mac (`isUserAway`) with the chat still in front.
    func isShown(_ id: Contact.ID) -> Bool {
        !isUserAway && isOnScreen(id)
    }

    /// Whether a chat is on screen, read or not: what to keep up to date.
    func isOnScreen(_ id: Contact.ID) -> Bool {
        isForeground && (id == visibleContactID || windowChats.values.contains(id))
    }

    /// Shows the chat on screen as read again, and every other as not on screen: one that already
    /// isn't is left alone, so the chats out of sight don't hear of it.
    /// Another chat or room taking this one's place (`visibleContactID` now names that other)
    /// is leaving: the NEW line goes while this one is hidden. Looking away sets
    /// `visibleContactID` to `nil` and leaves the line.
    private func showVisibleChat() {
        for (id, thread) in threads {
            let shown = isShown(id)
            if shown || thread.isVisible {
                let leaving = thread.isVisible && !shown && leftTheChat(id)
                thread.isVisible = shown
                if leaving { thread.left() }
            }
        }
        for (id, room) in rooms {
            let shown = isShown(id)
            if shown || room.isVisible {
                let leaving = room.isVisible && !shown && leftTheChat(id)
                room.isVisible = shown
                if leaving { room.left() }
            }
        }
    }

    /// `visibleContactID` names another chat or room: this one was left, not merely looked away
    /// from (`nil`) or unread while you're away from the Mac (still named, `isShown` false).
    private func leftTheChat(_ id: Contact.ID) -> Bool {
        guard let visible = visibleContactID else { return false }
        return visible != id
    }

    /// Work the window's next frame doesn't need: telling the gateway and Notification Center.
    func whenDrawn(_ work: @escaping @MainActor () -> Void) {
        if let afterFrame { afterFrame(work) } else { work() }
    }

    /// Connects, refreshes the roster every few seconds, and reconnects with backoff when the
    /// socket drops. Ends when the task is cancelled or the gateway rejects the session.
    private func stayConnected(_ auth: AuthSession) async {
        let connector = GatewayConnector(auth: auth, makeSocket: makeSocket)
        var attempt = 0
        let linkStarted = ContinuousClock.now
        var droppedAt: ContinuousClock.Instant?
        while !Task.isCancelled {
            do {
                let (channel, ready) = try await connector.connect(attempt: attempt, cursors: replayCursors)
                Trace.event(
                    "link.online",
                    Trace.fields(
                        "attempt=\(attempt)",
                        droppedAt.map { Trace.since($0, "offline_ms") } ?? Trace.since(linkStarted, "since_start_ms"),
                        Trace.since(resumedAt, "since_foreground_ms"), "dialect=\(ready.dialect.rawValue)"))
                droppedAt = nil
                attempt = 0
                Trace.first("launch.online")
                // `connect` starts this link without waiting for the one it replaces to wind down,
                // so chats may still be attached to that one: they'd look attached and never open here.
                if self.channel != nil {
                    forgetEarlyEvents()
                    for thread in threads.values { thread.detach() }
                }
                self.channel = channel
                reportsActivity = ready.reportsActivity
                lastActivityHadSessions = false
                replayEpoch = ready.replayEpoch?.stringValue
                for thread in threads.values { thread.replayEpoch = replayEpoch }
                link = .online(ready.dialect)
                readSync.reconnected()
                for screen in screens.values { screen.linkChanged() }
                // A cached reply may be asking you to a computer this run hasn't looked at.
                for (id, thread) in threads where thread.sidebar.computerAsk != nil { lookAtComputer(of: id) }
                let events = Task { for await event in channel.events { route(event) } }
                let requests = Task { for await request in channel.requests { await handle(request, on: channel) } }
                // The chat on screen is what you're waiting for: it doesn't wait for push settings or
                // the roster, the slowest read.
                // Phone access after it, so the plugin hears which Bots may wake this phone.
                phone.reconnected()
                let pushRefresh = Task {
                    await push.refresh()
                    await answerPhone()
                }
                // Settings › Gateway's mark, and the version an update changed.
                Task {
                    await checkup.refresh()
                    await loadGatewayDetails()
                }
                readMessaging()
                attachVisibleChat()
                defer {
                    pushRefresh.cancel()
                    events.cancel()
                    requests.cancel()
                    Task { await channel.close() }
                    // Only while this is still the link: a newer one keeps its channel and chats.
                    if self.channel === channel {
                        self.channel = nil
                        forgetEarlyEvents()
                        for thread in threads.values { thread.detach() }
                        inbox.detach()
                    }
                }
                var firstRead = true
                while !Task.isCancelled {
                    let roster = Trace.begin("roster", firstRead ? "first=true" : "")
                    try await refreshRosterKeepingLink(on: channel)
                    roster.end(logging: firstRead || roster.elapsed >= 1000)
                    attachChats()
                    readBotDeliveries()
                    runningRoutines.readIfDue()
                    readInboxIfDue()
                    // Chats may have been read elsewhere while this link was down; after that, a
                    // chat that turns unread is looked at on the next read.
                    if firstRead { readSync.somethingChanged() } else { readSync.look() }
                    firstRead = false
                    saveCache(for: auth.gateway, later: true)
                    publishShareTargets()
                    deliverShared()
                    reportFocus()
                    try await waitForRosterRead()
                }
            } catch GatewayError.signInRequired {
                signInEnded(on: auth.gateway)
                return
            } catch {
                guard !Task.isCancelled else { return }
                link = .offline(Self.describe(error, for: auth.gateway))
                linkCode = .connection(error)
                Self.log.error("Gateway link dropped: \(Self.describe(error), privacy: .public)")
                droppedAt = droppedAt ?? .now
                let delay = Backoff.delay(attempt: attempt)
                Trace.event(
                    "link.dropped",
                    "attempt=\(attempt) reason=\(Trace.reason(error)) retry_ms=\(Trace.milliseconds(delay))")
                try? await Task.sleep(for: delay)
                attempt += 1
                link = .connecting
            }
        }
    }

    // MARK: - Chats

    /// Contacts as the sidebar shows them: the roster plus each chat's live activity and unread count.
    /// A chat's newest message stands in for the roster's preview and time when it's newer, so the
    /// row moves as soon as you send and when the reply comes, not at the next roster refresh.
    public var sidebarContacts: [Contact] {
        let routinesRunning = runningRoutines.profiles
        return contacts.map { contact in
            var contact = sections.placed(contact)
            if let thread = threads[contact.id] {
                contact.activity = thread.activity
                contact.unreadCount = thread.unreadCount
                contact.isMarkedUnread = thread.isMarkedUnread
                let summary = thread.sidebar
                if summary.isExchange, let line = summary.line {
                    contact.preview = line.text
                    if let date = line.date, date > contact.lastActive ?? .distantPast { contact.lastActive = date }
                } else if let line = summary.line, let date = line.date,
                    date > contact.lastActive ?? .distantPast
                        || contact.preview.map(summary.isHiddenPreview) == true
                        || contact.preview == GatewayTurn.steerPreview
                {
                    contact.preview = line.text
                    contact.lastActive = date
                }
                // Simple doesn't show a command's or helpers' notice in the chat, so the row shows
                // the newest message instead. The row keeps its time and place.
                if hidesWorkPreview(contact) { contact.preview = summary.line?.text ?? contact.details?.description }
                // The row names what's at work besides the reply: helpers, and between replies the
                // commands left running. Not when that would hide a reply you haven't read.
                if contact.activity == .working, thread.unreadCount == 0, !thread.isMarkedUnread,
                    let working = Self.workingLine(
                        helpers: summary.helpersRunning, processes: thread.runningProcesses,
                        replying: summary.isRunning, advanced: isAdvancedView)
                {
                    contact.preview = working
                }
            } else if let room = rooms[contact.id] {
                contact.activity = room.activity
                contact.unreadCount = room.unreadCount
                contact.preview = room.preview ?? contact.preview
            } else if hidesWorkPreview(contact) {
                // Never opened here: no message to show, so what a silent reply shows.
                contact.preview = contact.details?.description
            }
            // Snoozed, unless it needs you; a chat that came back keeps its place at the top.
            if contact.activity != .needsYou { contact.snoozedUntil = snoozes.until[contact.id] }
            contact.returnedAt = snoozes.returned[contact.id]
            contact.pausedSince = pauses.pause(for: contact.id)?.since
            // A routine runs in a session of its own, which no chat here follows.
            if contact.kind == .agent, contact.activity == .idle,
                routinesRunning.contains(contact.details?.profile ?? contact.id)
            {
                contact.activity = .working
            }
            return contact
        }
    }

    /// Whether the row's preview is a command's or helpers' notice the Simple view leaves out.
    private func hidesWorkPreview(_ contact: Contact) -> Bool {
        !isAdvancedView && contact.preview.map(GatewayTurn.isWorkPreview) == true
    }

    /// What a working Bot's row says besides its last message: in the Advanced view its helpers,
    /// or between replies the commands it left running; in the Simple view only that it's working
    /// in the background, never a command.
    nonisolated static func workingLine(
        helpers: Int, processes: [BackgroundProcess], replying: Bool, advanced: Bool
    ) -> String? {
        if advanced, let line = helperLine(helpers) { return line }
        guard !processes.isEmpty, !replying else { return nil }
        return advanced ? BackgroundProcess.summary(processes) : BackgroundProcess.plainSummary
    }

    /// A Bot's row while helpers work for it.
    nonisolated static func helperLine(_ count: Int) -> String? {
        switch count {
        case 0: nil
        case 1: String(localized: "A helper working")
        default: String(localized: "\(count) helpers working")
        }
    }

    /// The room behind a room contact.
    public func room(for contact: Contact) -> RoomThread? {
        rooms[contact.id]
    }

    /// The chat with `contact`. Call `openThread(for:)` to load it.
    public func thread(for contact: Contact) -> ChatThread {
        if let thread = threads[contact.id] { return thread }
        let thread = makeThread(contact.id, cached: nil)
        threads[contact.id] = thread
        return thread
    }

    func makeThread(_ id: Contact.ID, cached: CachedThread?) -> ChatThread {
        let thread = ChatThread(contactID: id, cached: cached, channel: { [weak self] in self?.channel })
        thread.isVisible = isShown(id)
        wireAlerts(of: thread, id: id)
        thread.storedAnswer = { [weak self] taskID in await self?.storedAnswer(taskID: taskID, profile: id) }
        thread.gateway = { [weak self] in self?.auth?.gateway }
        wireRestart(of: thread)
        thread.replayEpoch = replayEpoch
        thread.wasRead = { [weak self] in self?.whenDrawn { self?.readSync.markRead(id) } }
        thread.earlyEvents = { [weak self] session in self?.takeEarlyEvents(session) ?? [] }
        thread.openEnded = { [weak self] in
            self?.traceOpened(id)
            // Every opening ends here: opened, failed, cancelled, or closed mid-open (`detach`
            // cancels the task, whose defer calls this). A chat that opens later takes a later
            // snapshot, so nothing kept for this opening is needed once none is opening.
            if self?.threads.values.contains(where: \.isOpening) != true {
                self?.forgetEarlyEvents()
            }
            self?.attachChats()
        }
        thread.gatewayIsUnencrypted = { [weak self] in self?.auth?.gateway.isUnencrypted ?? true }
        thread.chatOpened = { [weak self] sessionID in
            guard let self, !self.isDemo, let auth = self.auth else { return }
            Task { await UsualPlugin.noteChat(sessionID, on: auth) }
        }
        thread.phoneToolStarted = { [weak self] in self?.phoneToolStarted(in: id) }
        thread.restoreOutbox(drafts[outbox: id])
        // Only while it's this gateway's chat: one let go of can still finish a send, and the
        // drafts loaded by then may be another gateway's, with a Bot of the same name.
        thread.outboxChanged = { [weak self, weak thread] outbox in
            guard let self, let thread, self.threads[id] === thread else { return }
            self.drafts[outbox: id] = outbox
        }
        thread.computerReady = screens[id]?.offersHandoff ?? false
        thread.computerAsked = { [weak self] in self?.lookAtComputer(of: id) }
        return thread
    }

    /// Gives each chat what it held to send, once the drafts it's kept with are read: chats from
    /// the offline cache are made before that.
    func restoreOutboxes() {
        for (id, thread) in threads {
            thread.restoreOutbox(drafts[outbox: id])
        }
    }

    private func wireAlerts(of thread: ChatThread, id: Contact.ID) {
        thread.alert = { [weak self] in self?.heard($0, from: id) }
        thread.alertWithdrawn = { [weak self] in self?.alertWithdrawn?($0) }
        thread.messageSent = { [weak self] in self?.noteSent(to: id) }
        thread.backgroundTaskFinished = { [weak self] task, result in
            let alert = AgentAlert(
                id: UUID().uuidString, kind: .taskFinished, subtitle: task, preview: AgentAlert.banner(result))
            self?.heard(alert, from: id)
        }
        thread.goalEnded = { [weak self] goal, outcome in
            let alert = AgentAlert(
                id: UUID().uuidString, kind: .goalEnded, subtitle: goal,
                preview: AgentAlert.banner(outcome))
            self?.heard(alert, from: id)
        }
    }

    func wireAlerts(of room: RoomThread, id: Contact.ID) {
        room.alert = { [weak self] in self?.heard($0, from: id) }
        room.alertWithdrawn = { [weak self] in self?.alertWithdrawn?($0) }
        room.messageSent = { [weak self] in self?.noteSent(to: id) }
    }

    private func heard(_ alert: AgentAlert, from id: Contact.ID) {
        guard let contact = contacts.first(where: { $0.id == id }) else { return }
        // A snoozed chat that needs you comes back at once; `watchSnoozes` catches what no alert says.
        if alert.kind == .needsYou { snoozes.wake(id) }
        agentAlerted?(contact, alert)
    }

    /// Keeps every agent's existing Bot Chat attached, so its approvals reach this app and the
    /// sidebar shows when it's working. Agents without a Bot Chat get one only when you open them.
    /// The chat on screen opens at once, and the rest once it's open, `backgroundOpens` at a time:
    /// the gateway answers a socket's requests one by one and each open builds an agent, so opening
    /// every chat together left the last ones, and the roster read behind them, past their timeout.
    /// Opens the chat on screen from what the last roster said, before this link reads it again.
    /// The chat on screen is still loading: other requests wait, as the gateway answers in order.
    var visibleChatIsOpening: Bool {
        visibleContactID.flatMap { threads[$0] }?.isOpening == true
    }

    func attachVisibleChat() {
        guard let visible = contacts.first(where: { $0.id == visibleContactID }),
            visible.kind == .agent, visible.chatID != nil
        else { return }
        openThread(for: visible)
    }

    /// Asks Hermes which of the chat on screen's messages to other Bots are still unanswered, while
    /// any looks it, so a message stops waiting when its answer is settled rather than after a guess.
    func readBotDeliveries() {
        guard case .online = link, let id = visibleContactID, let thread = threads[id],
            !BotAsk.waiting(in: thread.state.items).isEmpty || thread.botDeliveries?.isEmpty == false
        else { return }
        Task { await thread.loadBotDeliveries() }
    }

    func attachChats() {
        guard case .online = link else { return }
        let chats = contacts.filter { $0.kind == .agent && ($0.chatID != nil || threads[$0.id] != nil) }
        if let visible = chats.first(where: { $0.id == visibleContactID }) { openThread(for: visible) }
        // The rest start once it's done (`openEnded`), so it isn't queued behind them.
        guard !visibleChatIsOpening else { return }
        let others = chats.filter { $0.id != visibleContactID }
        var opening = others.filter { threads[$0.id]?.isOpening == true }.count
        for contact in others where opening < Self.backgroundOpens && thread(for: contact).needsOpening {
            openThread(for: contact)
            opening += 1
        }
    }

    /// A background task's answer from its stored session (the task ID is its session ID), or
    /// `nil` while it runs or can't be read: the last stored message, when it's the agent's text.
    private func storedAnswer(taskID: String, profile: String) async -> String? {
        struct Row: Decodable {
            let role: String?
            let content: String?
            let toolCalls: JSONValue?
            let timestamp: Double?
        }
        struct Page: Decodable { let messages: [Row] }
        guard let auth else { return nil }
        let escape = { (text: String) in
            text.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? text
        }
        guard
            let page = try? await auth.json(
                Page.self,
                path:
                    "/api/sessions/\(escape(taskID))/messages?profile=\(escape(profile))&order=latest&limit=5&inline_images=false"
            ),
            let last = page.messages.max(by: { ($0.timestamp ?? 0) < ($1.timestamp ?? 0) }),
            last.role == "assistant", last.toolCalls == nil || last.toolCalls == .array([]) || last.toolCalls == .null,
            let text = last.content?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty
        else { return nil }
        return text
    }

    /// Finds or creates the agent's Bot Chat and loads it, once the link is online.
    public func openThread(for contact: Contact) {
        guard case .online(let dialect) = link else { return }
        thread(for: contact).open(knownID: contact.chatID, dialect: dialect)
    }

    // MARK: - Profile panel

    /// The routines of `contact`'s profile. Call `RoutineList.refresh()` to load them.
    public func routines(for contact: Contact) -> RoutineList {
        if let list = routineLists[contact.id] { return list }
        let list = RoutineList(
            profile: contact.details?.profile ?? contact.id, auth: { [weak self] in self?.auth },
            features: { [weak self] in await self?.routineFeatures() })
        list.offersInbox = inbox.profiles.contains(list.profile)
        routineLists[contact.id] = list
        return list
    }

    /// The skills of `contact`'s profile. Call `SkillList.refresh()` to load them.
    public func skills(for contact: Contact) -> SkillList {
        if let list = skillLists[contact.id] { return list }
        let list = SkillList(profile: contact.details?.profile ?? contact.id, auth: { [weak self] in self?.auth })
        skillLists[contact.id] = list
        return list
    }

    /// The vault of `contact`'s profile. Call `VaultList.refresh()` to load it.
    public func vault(for contact: Contact) -> VaultList {
        if let list = vaultLists[contact.id] { return list }
        let list = VaultList(
            profile: contact.details?.profile ?? contact.id, channel: { [weak self] in self?.channel },
            gatewayIsUnencrypted: { [weak self] in self?.auth?.gateway.isUnencrypted ?? true })
        vaultLists[contact.id] = list
        return list
    }

    /// The MCP servers ("apps") of `contact`'s profile. Call `MCPServerList.refresh()` to load them.
    public func apps(for contact: Contact) -> MCPServerList {
        if let list = appLists[contact.id] { return list }
        let list = MCPServerList(
            profile: contact.details?.profile ?? contact.id, auth: { [weak self] in self?.auth },
            channel: { [weak self] in self?.channel },
            sessionID: { [weak self] in self?.threads[contact.id]?.sessionID },
            gatewayIsUnencrypted: { [weak self] in self?.auth?.gateway.isUnencrypted ?? true })
        appLists[contact.id] = list
        return list
    }

    /// The apps `contact`'s profile connects through the Nous Portal. Call `ConnectorList.refresh()`.
    public func connectors(for contact: Contact) -> ConnectorList {
        if let list = connectorLists[contact.id] { return list }
        let list = ConnectorList(
            profile: contact.details?.profile ?? contact.id, channel: { [weak self] in self?.channel })
        #if DEBUG
            if isDemo { list.showDemo(DemoConnections.connectors) }
        #endif
        connectorLists[contact.id] = list
        return list
    }

    /// Loads what the Machine tab shows. Parts the gateway doesn't answer stay empty.
    public func loadGatewayDetails() async {
        guard let auth else { return }
        let status = try? await GatewayStatus.fetch(auth.gateway, http: http)
        let user = try? await auth.json(SignedInUser.self, path: "/api/auth/me")
        gatewayDetails = GatewayDetails(
            version: status?.version, isHealthy: status?.overall.map { $0 == "ok" }, account: user?.label)
    }

    /// Drops every kept early event, on a new link, when this one ends, or when no chat is opening.
    private func forgetEarlyEvents() {
        earlyEvents = [:]
    }

    /// Hands a chat the events that came for `session` while it attached.
    private func takeEarlyEvents(_ session: String) -> [GatewayEvent] {
        earlyEvents.removeValue(forKey: session) ?? []
    }

    /// Keeps `event` for a session no chat holds yet, capped at 256 events per session.
    private func keepEarly(_ event: GatewayEvent, session sessionID: String) {
        earlyEvents[sessionID, default: []].append(event)
        if earlyEvents[sessionID]!.count > 256 { earlyEvents[sessionID]!.removeFirst() }
    }

    /// Hands an event to the chat whose live session it belongs to.
    func route(_ event: GatewayEvent) {
        if event.type == "cron.changed" {
            // Jobs changed somewhere on the gateway: reload the lists that are loaded.
            for list in routineLists.values where list.phase == .ready { Task { await list.refresh() } }
            runningRoutines.read()
            refreshInboxSoon()
            return
        }
        if event.type == "pairing.changed" || event.type == "platforms.changed" {
            messagingChanged(event.type)
            return
        }
        if event.type == "groups.changed" {
            roomsChanged(event.payload)
            return
        }
        if event.type == "sessions.changed" {
            sessionsChanged(event.payload)
            return
        }
        if event.type.hasPrefix("display.") {
            for screen in screens.values { screen.apply(event) }
            return
        }
        // `session.reclaimed` is broadcast, naming its session only in the payload.
        let named = event.type == "session.reclaimed" ? event.payload["session_id"]?.stringValue : nil
        guard let sessionID = event.sessionID ?? named else { return }
        // A reply to an Inbox result runs in the routine's session, which no chat holds.
        if inbox.route(event) { return }
        guard let thread = threads.values.first(where: { $0.sessionID == sessionID }) else {
            // A chat attaching knows its session only once the reply so far is read; a turn can end
            // meanwhile. Numbered events only, so the chat can tell which its snapshot already has.
            if event.seq != nil, threads.values.contains(where: \.isOpening) {
                keepEarly(event, session: sessionID)
            }
            return
        }
        thread.apply(event)
    }

    /// Answers the gateway's questions: approvals, clarify questions and masked prompts go to their
    /// chat. Masked prompts with no chat to show them are skipped, never declined: the only app
    /// declining settles the request with error text, which the gateway takes for the answer.
    /// Anything else is declined as "not shown here" (4404): the gateway then lets another attached
    /// app, such as the official one, answer, and gives up at once when no app can, so the agent
    /// never waits on Usual Bot. On the canonical protocol any answer settles a request for every
    /// app, a skip included, so a request with no chat here gets none.
    private func handle(_ request: ServerRequest, on channel: JSONRPCChannel) async {
        let thread = threads.values.first { $0.sessionID != nil && $0.sessionID == request.sessionID }
        defer { thread?.announceRequests() }
        let skips = await channel.dialect == .legacy
        if VaultPrompt.methods.contains(request.method) {
            if let thread, let prompt = VaultPrompt(request) {
                thread.receive(prompt)
            } else if skips {
                await channel.respond(to: request.id, result: VaultPrompt.skipped)
            }
            return
        }
        if let thread, let approval = ApprovalPrompt(request) {
            thread.receive(approval)
            return
        }
        if let thread, let prompt = ClarifyPrompt(request) {
            thread.receive(prompt)
            return
        }
        if SecretPrompt.methods.contains(request.method) {
            // Never 4404: when no other app is attached, the gateway answers a decline with a JSON
            // error as the value, and would save that as the secret. An empty value is a skip.
            if let thread, let prompt = SecretPrompt(request) {
                thread.receive(prompt)
            } else if skips {
                await channel.respond(to: request.id, result: ["value": ""])
            }
            return
        }
        await channel.decline(
            request.id, code: 4404, message: "Usual Bot can't answer “\(request.method)” requests.")
    }

    /// Writes the cache as you leave, while the device is still unlocked: the link can stay up a
    /// while after, and by then a locked iPhone refuses the write (`saveCache`).
    public func saveCacheNow() {
        guard let auth else { return }
        saveCache(for: auth.gateway)
    }

    /// Writes the roster and recent messages for next launch, when they changed. `later`: away
    /// from the main thread, for the saves while connected; the rest are as you leave, and must
    /// land before the device locks.
    func saveCache(for gateway: GatewayAddress, later: Bool = false) {
        let built = Trace.begin("cache.save")
        let snapshot = OfflineCache.Snapshot(
            contacts: contacts, threads: threads.filter { $0.value.phase == .ready }.mapValues(\.cacheEntry),
            pictures: pictures.stored)
        guard snapshot != lastSaved else { return built.end(logging: false) }
        // On the main actor, every few seconds while something changes: worth seeing when it's slow.
        defer { built.end("chats=\(snapshot.threads.count)") }
        if later {
            lastSaved = snapshot
            cache.saveLater(snapshot, for: gateway) { [weak self] error in
                Task { @MainActor in self?.saveFailed(snapshot, error) }
            }
            return
        }
        do {
            try cache.save(snapshot, for: gateway)
            lastSaved = snapshot
        } catch CocoaError.fileWriteNoPermission {
            // Locked: the cache's file protection keeps it closed until unlock. Kept on purpose, as
            // the cache holds conversations; `lastSaved` stays, so the next save after unlock writes it.
            Self.log.notice("The offline cache waits for the device to unlock")
        } catch {
            Self.log.error("Couldn't save the offline cache: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// A write `saveLater` couldn't make: the next save tries again.
    private func saveFailed(_ snapshot: OfflineCache.Snapshot, _ error: any Error) {
        if lastSaved == snapshot { lastSaved = nil }
        if case CocoaError.fileWriteNoPermission = error {
            Self.log.notice("The offline cache waits for the device to unlock")
        } else {
            Self.log.error("Couldn't save the offline cache: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// Reads the roster, and skips a read that timed out while the link is still open: a slow
    /// gateway answering other requests first isn't a dead link, and dropping it would open every
    /// chat again. A silent link closes itself (`JSONRPCChannel`'s heartbeat).
    func refreshRosterKeepingLink(on channel: JSONRPCChannel, timeout: Duration = .seconds(30)) async throws {
        do {
            try await refreshRoster(on: channel, timeout: timeout)
        } catch GatewayError.timedOut {
            guard await channel.isOpen else { throw GatewayError.timedOut }
            Self.log.notice("The roster read timed out; keeping the link")
        }
    }

    func refreshRoster(on channel: JSONRPCChannel, timeout: Duration = .seconds(30)) async throws {
        let sent = Date.now
        let result = try await channel.call("profiles.list", params: ["include_sessions": true], timeout: timeout)
        let list = try result.decode(ProfileList.self)
        followProfileChanges(list.profiles)
        adoptGatewayPauses(list.profiles, readAt: sent)
        let all = rosterHolds.apply(to: list.profiles.map(Contact.init(profile:)))
        let hidden = rosterHolds.hidden(among: all, reported: Set(list.profiles.filter(\.isHidden).map(\.name)))
        // Each picture is a request on the gateway's one-at-a-time lane: they wait for the chat
        // you're waiting on, and the next roster read sends them. The cache shows the old ones.
        if !visibleChatIsOpening { pictures.refresh(all, on: channel) }
        hiddenBots = all.filter { hidden.contains($0.id) }
        let agents = all.filter { !hidden.contains($0.id) }
        contacts = agents + (await refreshRooms(on: channel) ?? contacts.filter { $0.kind != .agent })
        sections.reconcile(contacts)
        refreshVoiceIfLoaded()
        rosterReads += 1
        lastRosterRead = .now
        settlePauses()
    }
}
