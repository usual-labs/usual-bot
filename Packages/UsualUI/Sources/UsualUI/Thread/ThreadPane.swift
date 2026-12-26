import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// The chat column for one contact: the conversation runs the pane's full height, under the
/// name at the top and the message box at the bottom.
struct ThreadPane: View {
    let contact: Contact
    let members: [Contact]
    /// `nil` for contacts without a chat yet (rooms arrive in a later milestone).
    let thread: ChatThread?
    var open: () -> Void = {}
    /// Shows or hides the agent's profile; `nil` when the contact has none.
    var toggleProfile: (() -> Void)? = nil
    /// A message search chose in this chat, to scroll to.
    var jump: MessageJump? = nil
    var jumped: () -> Void = {}
    /// Another chat you were in, to keep built out of sight; `nil` once it's gone.
    var kept: (Contact.ID) -> KeptChat? = { _ in nil }

    /// The message box's and the conversation's distances from the window's sides, in chats and
    /// rooms. On iPhone the box reaches a little wider than the messages, so the text has room.
    #if os(iOS)
        static let composerMargin: CGFloat = 12
        static let contentMargin: CGFloat = 16
    #else
        static let composerMargin: CGFloat = 20
        static let contentMargin: CGFloat = 20
        /// The header's name and round buttons and the sidebar's footer items are all this tall, so
        /// the window's controls read as one set. The message box is roomier (`MessageBox`).
        static let barItemHeight: CGFloat = 36
        /// The Mac chat header: the name block on the left, the buttons on the right.
        static let headerHeight: CGFloat = 60
        /// How far those controls keep from the window's top and bottom edges: the header's below
        /// the top, on the line of the window buttons; the sidebar footer above the bottom.
        static let barEdgeMargin: CGFloat = 9
        /// The message box's distance from the window's bottom edge: more than the footer's, as in
        /// Grok's app, so the box doesn't sit on the edge (December 2026, the developer's call).
        static let composerBottomMargin: CGFloat = 16
        /// Above the message box with no bar over it. With the conversation's own room under its
        /// last message (`ComposerFloor.clearance` and the messages' 16 pt), the last message ends
        /// 52 pt above the box. Bars keep 8 pt, so the last message stays about 30 pt above them.
        static let composerTopRoom: CGFloat = 28
        static let composerTopRoomUnderBars: CGFloat = 8
    #endif

    /// Files waiting to go with the next message.
    @State private var attachments: [Attachment] = []
    /// What a drop left out, under the message box.
    @State private var attachmentNotice: AttachmentNotice?
    /// The message of yours you're rewriting.
    @State private var editing: TranscriptItem.ID?
    /// An edit or Try Again that removes enough to ask first.
    @State private var rewindRequest: RewindRequest?
    @State private var calling = false
    /// The running call. The tray only draws it: locking can hide the tray, and the call goes on.
    /// The chat or the Bot going away ends it here, so the microphone does not depend on the view.
    @State private var callSession: CallSession?
    #if DEBUG
        /// A call held in one state (`CallShow`), in place of the next real one.
        @State private var shownCall: CallShow?
    #endif
    @State private var isDropTarget = false
    #if os(macOS)
        private static let dropTypes = DroppedItems.types
    #else
        private static let dropTypes: [UTType] = [.fileURL, .image]
    #endif
    @State private var showsComputer = false
    @State private var showsBrowser = false
    @State private var showsExport = false
    @State private var showsAllowed = false
    /// Unobserved: the body keeps what `showing` says, which already counts the chat shown.
    @State private var recent = Unobserved(RecentChats())
    /// The chat on screen now, for a drop's read that ends after you've moved on.
    @State private var openChat = Unobserved<Contact.ID?>(nil)
    /// Which of the kept chats is on screen.
    @State private var sights = KeptSights()
    #if os(macOS)
        /// The kept chats' zooms (`KeptZooms`).
        @State private var keptZooms = KeptZooms()
    #endif
    /// Mac: the room each kept chat leaves for its message box.
    @State private var composerRooms = ComposerRooms()
    /// Find, pins and the other ways through this chat.
    @State private var finder = ChatFinder()
    #if os(macOS)
        /// The terminal drawer (⌘J): open for every Bot's chat until you hide it.
        @AppStorage("showsTerminal") private var showsTerminal = false
        /// The terminal is the Advanced view's.
        @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    #endif
    @Environment(\.screens) private var screens
    @Environment(\.drafts) private var drafts
    @Environment(\.readMarking) private var readMarking
    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.linkStatus) private var linkStatus
    @Environment(\.allowRules) private var allowRules
    /// Siri's voice chat waits behind the lock's cover until you unlock.
    @Environment(\.appIsLocked) private var appIsLocked
    @Environment(\.chatLinking) private var linking
    #if os(macOS)
        @Environment(\.openWindow) private var openWindow
    #endif

    var body: some View {
        // Nothing in the environment here that changes from chat to chat: it would reach every
        // kept conversation and each of its messages on every switch. A conversation gets what
        // is its own chat's from `KeptTranscript`, and the message box below gets its contact.
        content
            #if os(iOS)
                // Flicked left, the conversation opens the profile (`ConversationScroll`).
                .environment(\.showConversationDetails, toggleProfile)
            #endif
            .rewindConfirmation($rewindRequest, agentName: contact.name) { request in
                guard let thread else { return }
                switch request.kind {
                case .edit(let item, let text):
                    editing = nil
                    Task { await thread.edit(item, to: text) }
                case .tryAgain: Task { await thread.tryAgain() }
                }
            }
            .chatFinding(
                finder, chat: contact.id, isRoom: false, items: { [thread] in thread?.state.items ?? [] },
                hasAll: { [thread] in thread?.hasFullHistory ?? false }
            )
            .chatBars(chat: contact.id, measured: tookComposer) {
                namePill
            } actions: {
                browserButton
                computerButton
                #if os(macOS)
                    terminalButton
                #endif
                moreMenu
            } bottom: {
                // The Bot's reply asks you to its computer: the card waits over the message box. On
                // iPhone it leads the message box's strip of bars instead.
                VStack(spacing: 0) {
                    if let card = computerAskCard, !ComposerBar.onPhone || thread?.phase != .ready {
                        card
                            .inConversationColumn(margin: Self.composerMargin)
                            .padding(.bottom, 8)
                            .showsOverComposer()
                            .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                    if let thread, thread.phase == .ready {
                        // Mac chat: the reply line sits in the box (`MessageBox`), so this stack's
                        // measured height grows with it and the last message isn't hidden.
                        Composer(
                            thread: thread, chatID: contact.id, agentName: contact.name,
                            attachments: $attachments, attachmentNotice: $attachmentNotice, quotes: quotesBinding,
                            editing: $editing, confirm: { rewindRequest = $0 },
                            inCall: calling, startCall: { calling = true }, callTray: callTray,
                            showAllowed: offersAllowed ? { showsAllowed = true } : nil,
                            computerAsk: ComposerBar.onPhone ? computerAskCard : nil
                        )
                        .environment(\.chatContact, contact)
                        // Its chips leave Escape to the find bar while it's open.
                        .environment(\.chatFinder, finder)
                        // On the Mac, the context meter's row and gaps below the box add up to this margin too.
                        .inConversationColumn(margin: Self.composerMargin)
                    }
                }
                .animation(.smooth(duration: 0.25), value: thread?.computerAsk?.id)
                // The box's tooltips and the bars' go over the top bar: one sitting on the box's top
                // edge covered the bar there, such as its Stop right over the mic. Only within
                // reach: a tooltip from far down the bars stays by its control.
                .tooltipClearance()
            }
            // Drop files anywhere on the chat to attach them.
            .onDrop(of: Self.dropTypes, isTargeted: $isDropTarget) { providers in
                guard thread?.phase == .ready else { return false }
                // Taken in now: a screenshot's floating thumbnail takes its file away once dropped.
                let dropped = DroppedItems.capture(providers)
                let chat = contact.id
                let openChat = openChat
                Task {
                    var intake = await DroppedItems.deliver(
                        await dropped.load(), droppedOn: chat, open: openChat.value, keepIn: dropped.folder)
                    // Left while that was going on: these weren't for what's open now.
                    if !intake.attachments.isEmpty, openChat.value != chat {
                        intake = await DroppedItems.deliver(intake, droppedOn: chat, open: nil, keepIn: dropped.folder)
                    }
                    guard openChat.value == chat else {
                        // This pane may be gone: the next chat or room to show takes the notice.
                        if let notice = intake.notice { DropNotices.shared.waiting = notice }
                        return
                    }
                    attachments.append(contentsOf: intake.attachments)
                    attachmentNotice = intake.notice
                    if let notice = intake.notice { AccessibilityNotification.Announcement(notice.text).post() }
                }
                return true
            }
            .overlay {
                if isDropTarget, thread?.phase == .ready {
                    RoundedRectangle(cornerRadius: 18)
                        .strokeBorder(Theme.ink.opacity(0.35), style: StrokeStyle(lineWidth: 2, dash: [6, 5]))
                        .padding(10)
                        .allowsHitTesting(false)
                }
            }
            #if os(iOS)
                .fullScreenCover(isPresented: $showsComputer) {
                    if let screen {
                        ScreenView(contact: contact, screen: screen, thread: thread) { showsComputer = false }
                        .environment(\.gatewayOnline, isOnline)
                    }
                }
                .fullScreenCover(isPresented: $showsBrowser) {
                    if let browser {
                        BrowserView(contact: contact, browser: browser, thread: thread) { showsBrowser = false }
                        .environment(\.gatewayOnline, isOnline)
                    }
                }
            #endif
            .task(id: contact.id) { open() }
            // Gone (a room picked, the window closed) or covered (iPhone's pushed profile): a drop
            // still being read keeps its files as copies and says so wherever you are next.
            .onAppear { openChat.value = contact.id }
            .onDisappear { openChat.value = nil }
            .onChange(of: DropNotices.shared.waiting, initial: true) { _, waiting in
                guard let waiting else { return }
                DropNotices.shared.waiting = nil
                attachmentNotice = waiting
                AccessibilityNotification.Announcement(waiting.text).post()
            }
            .onChange(of: contact.id, initial: true) {
                openChat.value = contact.id
                recent.value.use(contact.id)
                PerfCounts.keptChats = recent.value.ids.count
                sights.show(contact.id, of: recent.value.ids)
                #if os(macOS)
                    keptZooms.keep(recent.value.ids)
                #endif
            }
            // Whether the agent has a computer or browser to show, asked again once the gateway is back.
            .task(id: "\(contact.id) \(isOnline)") {
                await screen?.refresh()
                await browser?.refresh()
                #if os(macOS)
                    await terminal?.refresh()
                #endif
            }
            .chatExport(isPresented: $showsExport, contact: contact, thread: thread)
            .sheet(isPresented: $showsAllowed) {
                if let thread, let allowRules {
                    AllowedSheet(list: allowRules.list(contact), thread: thread, agentName: contact.name)
                }
            }
            #if os(macOS)
                .focusedSceneValue(\.showAllowed, offersAllowed ? ShowAllowedCommand { showsAllowed = true } : nil)
            #endif
            #if os(macOS)
                // USUALBOT_SHOW_DROP_NOTICE=1: a dropped screen recording too big to attach, for
                // screenshots of the notice.
                .onAppear {
                    guard ProcessInfo.processInfo.environment["USUALBOT_SHOW_DROP_NOTICE"] == "1" else { return }
                    attachmentNotice = DroppedItems.Problem.notice([
                        DroppedItems.Problem(
                            name: "Screen Recording 2026-12-23 at 14.02.11.mov",
                            reason: .tooLarge(Attachment.fileSizeLimit), kept: DroppedFiles.folder)
                    ])
                }
            #endif
            .onChange(of: contact.id) {
                attachments = []
                attachmentNotice = nil
                callSession?.finish()
                callSession = nil
                calling = false
                #if DEBUG
                    shownCall = nil
                #endif
                showsExport = false
                showsAllowed = false
                editing = nil
                rewindRequest = nil
            }
            // Siri or Shortcuts asked for a voice chat: it starts when the call button would show,
            // after a switch to this chat has put the last one's call away.
            .onChange(of: callAsked, initial: true) { _, asked in
                guard asked else { return }
                thread?.callRequestedAt = nil
                calling = true
            }
            // The message box goes while a chat reloads, and the edit in it.
            .onChange(of: thread?.phase == .ready) { _, ready in
                if !ready { editing = nil }
                calling = CallTray.goesOn(calling, chatReady: ready)
                if !calling {
                    callSession?.finish()
                    callSession = nil
                }
            }
            .onChange(of: calling) { _, on in
                if on, callSession == nil, let thread {
                    #if DEBUG
                        if shownCall != nil { return }
                    #endif
                    callSession = CallSession(thread: thread, profile: contact.details?.profile ?? contact.id)
                }
                if !on {
                    callSession?.finish()
                    callSession = nil
                }
            }
            // The session can end the call itself (5 minutes of silence). The tray goes as End does.
            .onChange(of: callSession?.isOver == true) { _, over in
                if over { calling = false }
            }
            #if DEBUG
                // A call that hears a sound file (`CallFeed`) starts in the first chat that's ready.
                .onChange(of: thread?.phase == .ready, initial: true) { _, ready in
                    if ready, CallFeed.startsCall() { calling = true }
                    if ready, let thread, let show = CallShow.engine(thread: thread) {
                        shownCall = show
                        calling = true
                    }
                }
            #endif
            #if os(macOS)
                .terminalDrawer(
                    isPresented: showsTerminal && terminal != nil, contact: contact, terminal: terminal, thread: thread
                ) { showsTerminal = false }
                .focusedSceneValue(
                    \.terminal,
                    terminal.map { _ in TerminalCommand(isShown: showsTerminal) { showsTerminal.toggle() } })
            #endif
            .environment(\.callTrayShown, calling && thread?.phase == .ready)
            .paneChrome()
    }

    /// The call, for the message box to draw above its row (`CallTray`).
    private var callTray: CallTray? {
        guard calling, thread != nil else { return nil }
        #if DEBUG
            if let shownCall {
                return CallTray(contact: contact, engine: shownCall) {
                    calling = false
                    self.shownCall = nil
                }
            }
        #endif
        guard let callSession else { return nil }
        return CallTray(contact: contact, session: callSession) { calling = false }
    }

    private var callAsked: Bool {
        guard let thread, thread.wantsCall, !appIsLocked else { return false }
        return thread.phase == .ready && thread.isAttached && !thread.state.isRunning
    }

    /// What your next message quotes: messages you're replying to and words you added from them.
    /// They're part of the chat's draft, so they wait for you as its text does.
    private var quotes: [QuotedMessage] {
        get { drafts?[quotes: contact.id].map(QuotedMessage.init) ?? [] }
        nonmutating set { drafts?[quotes: contact.id] = newValue.map(\.saved) }
    }

    private var quotesBinding: Binding<[QuotedMessage]> {
        Binding(get: { quotes }, set: { quotes = $0 })
    }

    /// Adds to what the next message in `chatID` quotes.
    private func addQuote(_ quote: QuotedMessage, to chatID: Contact.ID) {
        var quotes = drafts?[quotes: chatID].map(QuotedMessage.init) ?? []
        quotes.add(quote)
        drafts?[quotes: chatID] = quotes.map(\.saved)
    }

    /// React, reply, edit, try again and undo, for a chat's messages. Kept chats get their own,
    /// which they can't use while out of sight.
    private func actions(contact: Contact, thread: ChatThread) -> MessageActions {
        MessageActions(
            owner: .init(chatID: contact.id, name: contact.name, thread: ObjectIdentifier(thread)),
            canReact: thread.canReact(to:), react: { thread.react($0, to: $1) },
            reply: { item in
                editing = nil
                switch item.content {
                case .user(let text):
                    addQuote(QuotedMessage(author: String(localized: "You"), text: text), to: contact.id)
                case .assistant(let text): addQuote(QuotedMessage(author: contact.name, text: text), to: contact.id)
                case .routine(let name, let output):
                    addQuote(
                        QuotedMessage(author: TranscriptItem.Content.routineLabel(name), text: output), to: contact.id)
                default: break
                }
            },
            quote: { item, selection, reply in
                editing = nil
                let author =
                    switch item.content {
                    case .user: String(localized: "You")
                    case .routine(let name, _): TranscriptItem.Content.routineLabel(name)
                    default: contact.name
                    }
                addQuote(QuotedMessage(author: author, selection: selection, note: reply), to: contact.id)
            },
            canEdit: \.isYours,
            canRetry: { item in item.id == thread.retryReply?.id },
            canRewind: { item in item.id == thread.lastSent?.id },
            rewindUnavailable: { item in
                item.id == thread.retryReply?.id ? thread.tryAgainUnavailable : thread.rewindUnavailable
            },
            edit: { item in
                drafts?[quotes: contact.id] = []
                editing = item.id
                thread.prefill = ChatThread.editableText(of: item)
            },
            retry: { _ in
                editing = nil
                guard let last = thread.lastSent, let cost = thread.rewindCost(of: last) else { return }
                if cost.needsConfirmation {
                    rewindRequest = RewindRequest(kind: .tryAgain, cost: cost)
                } else {
                    Task { await thread.tryAgain() }
                }
            },
            undo: { _ in
                editing = nil
                Task { await thread.undo() }
            },
            markUnread: readMarking.map { marking in { marking.markUnread(contact, $0) } },
            pins: MessagePins.kept(in: drafts, chat: contact.id) {
                $0.isYours ? String(localized: "You") : contact.name
            },
            copyLink: linking.map { linking in { linking.copy(contact.id, message: $0) } })
    }

    /// The name opens the profile, as a contact's name does in Messages.
    @ViewBuilder private var namePill: some View {
        let note = linkStatus.note(catchingUp: thread?.isCatchingUp ?? false)
        let workingSince = thread?.runningProcesses.map(\.startedAt).min()
        let replying = thread?.state.isRunning == true
        if let toggleProfile {
            NamePill(
                contact: contact, members: members, note: note, workingSince: workingSince, replying: replying,
                action: toggleProfile
            )
            .accessibilityHint(Text("Shows routines and details"))
        } else {
            NamePill(
                contact: contact, members: members, note: note, workingSince: workingSince, replying: replying)
        }
    }

    /// The chat's other ways in. On iPhone, Grok's "…" at the top right: the message box has the
    /// call too, so the bar doesn't show it as a button of its own. On the Mac the call starts
    /// here, so Voice Call is first.
    @ViewBuilder private var moreMenu: some View {
        #if os(iOS)
            Menu("More", systemImage: "ellipsis") {
                ChatMoreItems(
                    contact: contact, thread: thread, toggleProfile: toggleProfile, finder: finder,
                    calling: $calling, showsExport: $showsExport, showsAllowed: $showsAllowed)
            }
        #else
            Menu {
                ChatMoreItems(
                    contact: contact, thread: thread, toggleProfile: toggleProfile, finder: finder,
                    calling: $calling, showsExport: $showsExport, showsAllowed: $showsAllowed)
            } label: {
                Label("More", systemImage: "ellipsis")
                    .labelStyle(.iconOnly)
                    .modifier(MacBarGlyph())
            }
            .menuStyle(.button)
            .buttonStyle(.clickable)
            .menuIndicator(.hidden)
            .tip("More", hint: false)
            .accessibilityLabel(Text("More"))
            .testFrame("more")
        #endif
    }

    /// What You've Allowed: a Bot's chat, where the app can find its rules.
    private var offersAllowed: Bool {
        thread != nil && allowRules != nil && contact.kind == .agent
    }

    /// The agent's computer, for agents only.
    private var screen: BotScreen? {
        contact.kind == .agent ? screens?.screen(for: contact) : nil
    }

    /// The agent's browser, for agents only.
    #if os(macOS)
        /// The agent's shell and the commands it ran, for agents only, in the Advanced view: its
        /// button, drawer and ⌘J go with it.
        private var terminal: BotTerminal? {
            contact.kind == .agent && advanced ? screens?.terminal(for: contact) : nil
        }

        /// Opens the terminal drawer. A dot shows while the agent is running a command.
        @ViewBuilder private var terminalButton: some View {
            if terminal != nil {
                let working = thread?.state.isRunningCommand == true
                LiveButton("Terminal", systemImage: "apple.terminal", working: working, isOn: showsTerminal) {
                    showsTerminal.toggle()
                }
                .tip(showsTerminal ? "Hide Terminal" : "Show Terminal", shortcut: .terminal, hint: false)
                .accessibilityHint(
                    working
                        ? Text("\(contact.name) is running a command")
                        : showsTerminal ? Text("Hide Terminal") : Text("Show Terminal")
                )
                .accessibilityLabel(Text("\(contact.name)'s Terminal"))
            }
        }
    #endif

    private var browser: BotBrowser? {
        contact.kind == .agent ? screens?.browser(for: contact) : nil
    }

    /// Opens the agent's computer: a window on the Mac, full screen on iPhone. A dot shows while the
    /// agent is using it.
    @ViewBuilder private var computerButton: some View {
        if let screen, screen.hasScreen {
            let working = thread?.state.isUsingComputer == true
            LiveButton("Computer", systemImage: "display", working: working, action: openComputer)
                .tip("Computer", hint: false)
                .accessibilityHint(
                    working ? Text("\(contact.name) is using its computer") : Text("\(contact.name)'s Computer")
                )
                .accessibilityLabel(Text("\(contact.name)'s Computer"))
        }
    }

    /// The card for the Bot's ask to come to its computer, while its newest reply asks.
    private var computerAskCard: ComputerAskCard? {
        guard let thread, let screen, let ask = thread.computerAsk else { return nil }
        return ComputerAskCard(contact: contact, thread: thread, ask: ask, screen: screen, openScreen: openComputer)
    }

    private func openComputer() {
        #if os(macOS)
            openWindow(id: "bot-screen", value: contact.id)
        #else
            showsComputer = true
        #endif
    }

    /// Opens the agent's browser, for an agent that browses with your real browser profile: a window
    /// on the Mac, full screen on iPhone. A dot shows while the agent is browsing.
    @ViewBuilder private var browserButton: some View {
        if let browser, browser.isAvailable {
            let working = thread?.state.isUsingBrowser == true
            LiveButton("Browser", systemImage: "globe", working: working) {
                #if os(macOS)
                    openWindow(id: "bot-browser", value: contact.id)
                #else
                    showsBrowser = true
                #endif
            }
            .tip("Browser", hint: false)
            .accessibilityHint(working ? Text("\(contact.name) is browsing") : Text("\(contact.name)'s Browser"))
            .accessibilityLabel(Text("\(contact.name)'s Browser"))
        }
    }

    @ViewBuilder private var content: some View {
        // The chats kept out of sight stay under whatever this one shows, so a chat loading or
        // failing doesn't let go of them.
        ZStack {
            keptTranscripts
            switch thread?.phase {
            case nil:
                centred { Text("No messages yet") }
            case .loading:
                centred {
                    VStack(spacing: 0) {
                        ProgressView().controlSize(.small)
                        SlowLoadingNote(name: contact.name, since: thread?.loadingSince)
                    }
                    .padding(.horizontal, 32)
                }
            case .failed(let message):
                centred {
                    VStack(spacing: 10) {
                        Text(message).multilineTextAlignment(.center)
                        Button("Try Again", action: open)
                            .buttonStyle(.clickable(.bordered))
                    }
                    .padding(.horizontal, 32)
                }
            case .ready:
                EmptyView()
            }
        }
        // Showing a kept chat is a switch, not a change to animate.
        .transaction(value: contact.id) { $0.animation = nil }
    }

    /// This chat's transcript and the ones you were in before it (`RecentChats`). Each has its own
    /// identity: every chat numbers its items from 0, so one view would animate one chat's
    /// messages into the next and carry over where you'd scrolled to. They sit in a stack of their
    /// own: bare, a new identity reached the header and message box modified onto `content`, and
    /// every switch built them again too.
    private var keptTranscripts: some View {
        let chats = keptChats
        let hidden = chats.map(\.contact.id).filter { $0 != contact.id }
        return ForEach(chats, id: \.contact.id) { chat in
            let shown = chat.contact.id == contact.id
            HeldWidth(chat: chat.contact.id, order: hidden.firstIndex(of: chat.contact.id)) {
                keptTranscript(chat, shown: shown)
            }
        }
        #if os(macOS)
            .environment(\.keptZooms, keptZooms)
        #endif
    }

    private func keptTranscript(_ chat: KeptChat, shown: Bool) -> some View {
        KeptTranscript(
            chat: chat, sight: sights.sight(of: chat.contact.id, shown: shown),
            composerRoom: composerRooms.room(for: chat.contact.id),
            jump: shown ? jump ?? finder.jump : nil,
            actions: actions(contact: chat.contact, thread: chat.thread),
            editing: shown ? editing : nil,
            jumped: { [finder] in
                jumped()
                finder.jumpTaken()
            }
        )
        // Only what it shows: the pane hands down new closures on every update, and each would
        // have built every kept chat's transcript again.
        .equatable()
    }

    private func tookComposer(_ measure: ComposerMeasure) {
        var rooms = composerRooms
        if rooms.take(measure) { composerRooms = rooms }
    }

    /// The chats to keep built, this one among them once it's ready.
    private var keptChats: [KeptChat] {
        recent.value.showing(contact.id).compactMap { id in
            let chat = id == contact.id ? thread.map { KeptChat(contact: contact, thread: $0) } : kept(id)
            return chat?.thread.phase == .ready ? chat : nil
        }
    }

    private func centred(@ViewBuilder _ content: () -> some View) -> some View {
        content()
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

extension View {
    /// The chat column's look: the pane colour, filling its column.
    func paneChrome() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.pane)
            #if os(macOS)
                .titleBarBackground()
                // The window has no title bar, so the name sits on the line of the window buttons
                // (`ThreadPane.barEdgeMargin`).
                .ignoresSafeArea(.container, edges: .top)
            #endif
    }

    /// Pins `top` (the name), `actions` and `bottom` (the message box) over a conversation that
    /// scrolls beneath them. On iPhone the name and actions ride in the navigation bar, which the
    /// system draws in Liquid Glass; on the Mac they float over the conversation in glass of their
    /// own.
    /// `chat`: whose message box `bottom` is. `measured`: Mac, the box and its bars measured with
    /// that chat, for conversations that leave room for it (`ComposerRooms`).
    func chatBars(
        chat: Contact.ID, measured: ((ComposerMeasure) -> Void)? = nil, @ViewBuilder top: () -> some View,
        @ViewBuilder actions: () -> some View = { EmptyView() }, @ViewBuilder bottom: () -> some View
    ) -> some View {
        modifier(ChatBars(chat: chat, measured: measured, top: top(), actions: actions(), bottom: bottom()))
    }

    #if os(iOS)
        /// Content fades and blurs softly under the bars at the top and bottom, as in Grok's phone
        /// app.
        func softScrollEdges() -> some View {
            scrollEdgeEffectStyle(.soft, for: .all)
        }
    #endif
}

/// The name at the top of a chat or room: avatar and name, which opens the profile or the room's
/// details when there's an `action`. On iPhone it's the navigation bar's title item, in a glass
/// capsule. On the Mac it's plain, with a status line under the name.
struct NamePill: View {
    let contact: Contact
    let members: [Contact]
    /// The link's state, under the name once it has held a moment (`delayedLinkNote`).
    var note: LinkNote? = nil
    /// When the oldest of the commands the Bot left running started, while any run.
    var workingSince: Date? = nil
    /// Mac: a reply is running, so the status line says Working.
    var replying = false
    var action: (() -> Void)?
    @State private var shownNote: LinkNote?
    @Environment(\.botPausing) private var pausing
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

    // On iPhone as tall as the bar's glass buttons beside it; on the Mac as tall as the sidebar's
    // Search and New Room, on the same line as them.
    #if os(iOS)
        private static let height: CGFloat = 44
        private static let avatar: CGFloat = 32
        private static let nameSize: CGFloat = 17
        private static let noteSize: CGFloat = 12
        private static let nameWeight: Font.Weight = .semibold
        private static let leading: CGFloat = 6
        private static let trailing: CGFloat = 18
    #else
        private static let height: CGFloat = 44
        private static let avatar: CGFloat = 32
        private static let nameSize: CGFloat = 16
        private static let noteSize: CGFloat = 12
        private static let nameWeight: Font.Weight = .semibold
        private static let leading: CGFloat = 0
        private static let trailing: CGFloat = 0
    #endif

    var body: some View {
        Group {
            if let action {
                Button(action: macAction(action)) { label }
                    #if os(iOS)
                        // The Mac's is in the View menu.
                        .keyboardShortcut("i", modifiers: .command)
                    #else
                        .buttonStyle(.clickable)
                        // It sits in the window's top strip, where a press that moved a little
                        // dragged the window as well as opening the panel.
                        .keepsWindowStill()
                    #endif
            } else {
                label
            }
        }
        // Sits in the navigation bar between two fixed buttons, so it grows only a little, as the
        // system's own titles do; touch and hold shows the name larger. The Mac's zoom (carried as
        // the Dynamic Type size) grows it with the rest of the window.
        #if os(iOS)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
        #endif
        .accessibilityAddTraits(.isHeader)
        .accessibilityShowsLargeContentViewer()
        .delayedLinkNote(note, into: $shownNote)
        .animation(.smooth(duration: 0.2), value: line)
    }

    private var line: NameLine? {
        NameLine.choose(
            link: shownNote, paused: contact.kind == .agent && pausing?.pauses.isPaused(contact.id) == true,
            workingSince: workingSince, advanced: advanced)
    }

    #if os(macOS)
        private var macStatus: NameLine.MacStatus {
            NameLine.macStatus(
                link: shownNote,
                paused: contact.kind == .agent && pausing?.pauses.isPaused(contact.id) == true,
                replying: replying, isRoom: contact.kind != .agent)
        }
    #endif

    /// On the Mac a click opens or closes the side panel a moment after the button lets go. In the
    /// same update as the release, the button's pressed look turns animation off for its label, so
    /// the name jumped to its new place while the rest of the chat slid. A press from VoiceOver or
    /// accessibility never sets that state and slid either way.
    private func macAction(_ action: @escaping () -> Void) -> () -> Void {
        #if os(macOS)
            { DispatchQueue.main.async(execute: action) }
        #else
            action
        #endif
    }

    private var label: some View {
        HStack(spacing: 8) {
            switch contact.kind {
            case .agent: AgentAvatar(contact: contact, size: Self.avatar)
            case .room: RoomAvatar(members: members, size: Self.avatar, activity: contact.activity)
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(contact.name)
                    .scaledFont(size: Self.nameSize, weight: Self.nameWeight)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                #if os(macOS)
                    macStatusLine
                #else
                    switch line {
                    case .link(let note):
                        LinkNoteLine(note: note, size: Self.noteSize)
                            .transition(.opacity)
                    case .paused:
                        Text("Paused")
                            .scaledFont(size: Self.noteSize)
                            .foregroundStyle(Theme.secondaryInk)
                            .lineLimit(1)
                    case .working(let since):
                        WorkingNameLine(since: since, size: Self.noteSize)
                            .transition(.opacity)
                    case nil:
                        EmptyView()
                    }
                #endif
            }
        }
        .padding(.leading, Self.leading)
        .padding(.trailing, Self.trailing)
        .zoomedFrame(height: Self.height)
        #if os(macOS)
            .contentShape(Rectangle())
        #else
            .contentShape(Capsule())
            // Liquid Glass of its own: iOS draws a bar's title item without any, and a plain name
            // was hard to read over a dark bubble scrolling under it. It answers a press as a button.
            // Behind the label, not around it: glass recolours what it holds, which turned the
            // status dot a paler green with a lighter crescent where it caught the glass's light.
            .background { Color.clear.glassEffect(action == nil ? .regular : .regular.interactive(), in: Capsule()) }
        #endif
        .accessibilityElement(children: .combine)
    }

    #if os(macOS)
        /// The status under the name. Online and Working share one reserved width so the block
        /// stays centred when a reply starts or ends.
        @ViewBuilder private var macStatusLine: some View {
            let status = macStatus
            ZStack(alignment: .leading) {
                if contact.kind == .agent {
                    HStack(spacing: 4) {
                        Circle().fill(Color.clear).frame(width: 6, height: 6)
                        Text("Working").scaledFont(size: Self.noteSize)
                    }
                    .hidden()
                    Text("Online").scaledFont(size: Self.noteSize).hidden()
                }
                switch status {
                case .link(let note):
                    LinkNoteLine(note: note, size: Self.noteSize)
                case .paused:
                    Text("Paused")
                        .scaledFont(size: Self.noteSize)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                case .working:
                    HStack(spacing: 4) {
                        Circle().fill(Theme.online).frame(width: 6, height: 6)
                        Text("Working")
                            .scaledFont(size: Self.noteSize)
                            .foregroundStyle(Theme.secondaryInk)
                    }
                    .lineLimit(1)
                case .online:
                    Text("Online")
                        .scaledFont(size: Self.noteSize)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(1)
                case .none:
                    EmptyView()
                }
            }
        }
    #endif
}

private struct ChatBars<Top: View, Actions: View, Bottom: View>: ViewModifier {
    let chat: Contact.ID
    let measured: ((ComposerMeasure) -> Void)?
    let top: Top
    let actions: Actions
    let bottom: Bottom
    /// Counts clicks and taps on the conversation, so the message box can close its menu.
    @State private var taps = ConversationTaps()
    /// Mac: how tall the message box on screen is.
    @State private var composer = ComposerRoom()
    /// Mac: whether a bar shows over the message box, and whose box it is (`showsOverComposer`).
    @State private var barsOverComposer: ShowsOverComposer.Value?
    #if os(macOS)
        /// Mac: how far down the header's fade reaches (`HeaderFade`).
        @State private var fade = HeaderFade()
        /// Mac: how wide the buttons at the header's trailing end are, with their margin.
        @State private var actionsWidth: CGFloat = 0
        /// Mac: the message box and the bars over it, for the call tray's `PointerHold`.
        @State private var composerStack = ViewProbe.Box()
    #endif
    #if os(iOS)
        @State private var boxLanding = BoxLanding()
    #endif
    /// iPhone: the safe area under the bottom bar, the home indicator's or the keyboard's.
    @State private var bottomInset: CGFloat = 0
    /// iPhone: the window's own bottom safe area, the home indicator's alone (0 without one).
    @State private var homeIndicator: CGFloat = 0

    func body(content: Content) -> some View {
        let conversation = content.simultaneousGesture(TapGesture().onEnded { taps.count += 1 })
            // The Mac's messages take their clicks in AppKit's scroll view, where the gesture
            // above doesn't see them.
            .environment(\.conversationClicks, taps)
        let bottom = bottom.environment(\.conversationTaps, taps.count)
        #if os(macOS)
            // The message box keeps more room above it while no bar is over it; a bar keeps its
            // own spacing to the box and the conversation's to it.
            macBars(conversation) {
                bottom
                    .environment(\.composerStack, composerStack)
                    .background(ViewProbe(box: composerStack))
                    // Built with the bar it's for, so a switch's bars come with the next chat's ID.
                    .transformPreference(ShowsOverComposer.self) { [chat] in $0.chat = chat }
                    .onPreferenceChange(ShowsOverComposer.self) { bars in
                        let animates = ShowsOverComposer.animates(from: barsOverComposer, to: bars)
                        withAnimation(animates ? .smooth(duration: 0.2) : nil) { barsOverComposer = bars }
                    }
                    .padding(
                        .top,
                        barsOverComposer?.shows == true
                            ? ThreadPane.composerTopRoomUnderBars : ThreadPane.composerTopRoom
                    )
                    .padding(.bottom, ThreadPane.composerBottomMargin)
            }
        #else
            iPhoneBottomBar(conversation, bottom.padding(.top, 8).padding(.bottom, iPhoneBottomPadding))
                // A view that reaches past the safe area measures it.
                .background {
                    Color.clear
                        .ignoresSafeArea(.container, edges: .bottom)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.safeAreaInsets.bottom
                        } action: {
                            bottomInset = $0
                            homeIndicator = Self.windowBottomInset
                        }
                }
                .navigationBarTitleDisplayMode(.inline)
                // The system groups the actions in one glass capsule; the name brings its own.
                .toolbar {
                    ToolbarItem(placement: .principal) { top }.sharedBackgroundVisibility(.hidden)
                    ToolbarItemGroup(placement: .topBarTrailing) { actions }
                }
                .environment(\.boxLanding, boxLanding)
        #endif
    }

    #if os(macOS)
        /// The name and actions sit on a solid header; the conversation ends at the hairline under
        /// it. The message box and the bars above it sit on `ComposerFloor`. Not window toolbar
        /// items: those centre on the window, not the chat beside the sidebar (see known issues).
        ///
        /// The message box is drawn over the conversation, and only its height reaches it: as a bar
        /// it was measured again on every switch, and its height changes from chat to chat, which
        /// laid out every kept chat beneath it again too. Each conversation leaves room for its own
        /// chat's box (`ComposerRooms`). The header keeps its bar: it's as tall in every chat.
        private func macBars(_ conversation: some View, @ViewBuilder bottom: () -> some View) -> some View {
            conversation
                .environment(\.composerRoom, composer)
                .environment(\.headerFade, fade)
                // Not clipped: the buttons slide past the chat's edge with a side panel's.
                .paneBar(edge: .top, clips: false) {
                    // Right-click the name: Open in New Window and Copy Link, as on its sidebar row.
                    top.contextMenu { ChatLinkItems(chat: chat, divided: false) }
                        // The name block on the left, its avatar 20 pt into the pane.
                        .padding(.leading, ThreadPane.contentMargin)
                        .padding(.trailing, actionsWidth + 8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        // In a row: an overlay alone would stack the actions on top of each other.
                        .overlay(alignment: .trailing) {
                            HStack(spacing: 8) { actions }.padding(.trailing, ThreadPane.composerMargin)
                                .onGeometryChange(for: CGFloat.self, of: \.size.width) { actionsWidth = $0 }
                                // At the chat's trailing end: with a side panel's edge as it slides.
                                .slidesWithPanelEdge()
                        }
                        .zoomedFrame(height: ThreadPane.headerHeight)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .named(HeaderGlass.space)).maxY
                        } action: { [fade] in
                            fade.end = $0
                        }
                        .background(Theme.pane)
                        .overlay(alignment: .bottom) {
                            Theme.border.frame(maxWidth: .infinity).frame(height: 1).allowsHitTesting(false)
                        }
                }
                .overlay(alignment: .bottom) {
                    // Measured with the chat it was built for, as one value (`ComposerMeasure`).
                    let settled = barsOverComposer?.chat == chat
                    bottom().onGeometryChange(for: ComposerMeasure.self) { [chat] in
                        ComposerMeasure(chat: chat, height: $0.size.height, settled: settled)
                    } action: { measure in
                        composer.height = measure.height
                        measured?(measure)
                    }
                    // The floor spans the pane, not just the box's column.
                    .frame(maxWidth: .infinity)
                    .composerFloor()
                }
                .scrollEdgeEffectStyle(.hard, for: .top)
                .scrollEdgeEffectStyle(.soft, for: .bottom)
                .coordinateSpace(.named(HeaderGlass.space))
        }
    #endif

    #if os(iOS)
        /// The box is a bar the conversation scrolls under, softly blurred as in Grok's phone app,
        /// on the pane's colour (`ComposerFloor`); the top edge fades into it under the name and
        /// buttons. The bar's top `clearance` is the conversation's room above the fade.
        private func iPhoneBottomBar(_ conversation: some View, _ bar: some View) -> some View {
            conversation
                .topEdgeScrim()
                .paneBar(edge: .bottom) {
                    bar.environment(\.keyboardUp, bottomInset > homeIndicator)
                        .composerFloor()
                        .padding(.top, ComposerFloor.clearance)
                }
                .softScrollEdges()
        }

        /// iPhone: with the keyboard down the box reaches a little into the home indicator's area, so
        /// it sits low like other messengers'; with the keyboard up it keeps clear of the keys. The
        /// bar's safe area counts both (see known issues), so the window's, which leaves out the
        /// keyboard, tells them apart. The margin eases between the two over the keyboard's last
        /// 20 pt: a swipe that pulls the keyboard down doesn't end in a jump.
        private var iPhoneBottomPadding: CGFloat {
            let resting: CGFloat = homeIndicator > 0 ? -8 : 12
            let keyboard = max(0, bottomInset - homeIndicator)
            return resting + (10 - resting) * min(1, keyboard / 20)
        }

        private static var windowBottomInset: CGFloat {
            UIApplication.shared.connectedScenes
                .compactMap { ($0 as? UIWindowScene)?.windows.first }
                .first?.safeAreaInsets.bottom ?? 0
        }
    #endif
}

/// The ••• menu's items. iPhone keeps its order; the Mac puts Voice Call first, then Find.
struct ChatMoreItems: View {
    let contact: Contact
    let thread: ChatThread?
    var toggleProfile: (() -> Void)?
    var finder: ChatFinder
    @Binding var calling: Bool
    @Binding var showsExport: Bool
    @Binding var showsAllowed: Bool
    @Environment(\.allowRules) private var allowRules

    private var offersAllowed: Bool {
        thread != nil && allowRules != nil && contact.kind == .agent
    }

    var body: some View {
        #if os(macOS)
            if thread?.phase == .ready, !calling {
                Button("Voice Call", systemImage: "waveform") { calling = true }
                    .testFrame("voiceCall")
            }
            if let toggleProfile {
                Button("View Profile", systemImage: "person.crop.circle", action: toggleProfile)
            }
            ChatAlertsMenu(contact: contact)
            if thread?.phase == .ready {
                Divider()
                Button("Find in Chat", systemImage: "magnifyingglass", action: finder.open)
                    .keyboardShortcut("f")
                    .testFrame("findInChat")
                Button("Go To", systemImage: "list.bullet.indent") { finder.showsOutline = true }
            }
            Divider()
            ChatLinkItems(chat: contact.id, divided: false)
            if thread?.offersExport == true {
                Button("Export Chat", systemImage: "square.and.arrow.up") { showsExport = true }
            }
            if offersAllowed {
                Button("What You've Allowed", systemImage: "checkmark.shield") { showsAllowed = true }
            }
        #else
            if let toggleProfile {
                Button("View Profile", systemImage: "person.crop.circle", action: toggleProfile)
            }
            if thread?.phase == .ready, !calling {
                Button("Voice Call", systemImage: "waveform") { calling = true }
            }
            ChatAlertsMenu(contact: contact)
            ChatLinkItems(chat: contact.id, divided: false)
            if thread?.offersExport == true {
                Button("Export Chat", systemImage: "square.and.arrow.up") { showsExport = true }
            }
            if offersAllowed {
                Button("What You've Allowed", systemImage: "checkmark.shield") { showsAllowed = true }
            }
            if thread?.phase == .ready {
                Section {
                    Button("Find in Chat", systemImage: "magnifyingglass", action: finder.open)
                    Button("Go To", systemImage: "list.bullet.indent") { finder.showsOutline = true }
                }
            }
        #endif
    }
}

/// Counts the clicks and taps on a conversation. An object, so counting one redraws only what
/// reads the count: handed down as a closure it would change on every update of the pane, and
/// every kept conversation would be drawn again.
@MainActor @Observable final class ConversationTaps {
    var count = 0
}

extension EnvironmentValues {
    /// Goes up with each click or tap on the conversation above the message box.
    @Entry var conversationTaps = 0
    /// Where a conversation counts the clicks its own views take.
    @Entry var conversationClicks: ConversationTaps? = nil
    /// The round buttons in the message box: 28 pt on the Mac, larger on iPhone.
    @Entry var composerButtonSize: CGFloat = 28
    /// iPhone: the keyboard is up under the message box. It changes as the keyboard starts to move,
    /// in that move's animation.
    @Entry var keyboardUp = false
}
