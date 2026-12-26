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
        /// The side panels' round buttons and the sidebar's footer items are all this tall, so the
        /// window's controls read as one set. The message box is roomier
        /// (`MessageBox`).
        static let barItemHeight: CGFloat = 36
        /// How far those controls keep from the window's top and bottom edges: the name's below
        /// the top, on the line of the window buttons; the sidebar footer above the bottom.
        static let barEdgeMargin: CGFloat = 9
        /// The Mac chat header: a solid bar with the name block on the left.
        static let headerHeight: CGFloat = 60
        /// The name's room from the left in a chat's own window, past the window's buttons.
        static let ownWindowLeading: CGFloat = 84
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
    /// The call, Find and the sheets, where no side panel shares its own (`ChatControls`).
    @State private var ownControls = ChatControls()
    @Environment(\.chatControls) private var sharedControls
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

    private var controls: ChatControls { sharedControls ?? ownControls }
    private var finder: ChatFinder { controls.finder }
    private var calling: Bool {
        get { controls.calling }
        nonmutating set { controls.calling = newValue }
    }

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
            .chatBars(chat: contact.id, measured: tookComposer, trailingButtons: trailingButtons) {
                namePill
            } actions: {
                #if os(iOS)
                    browserButton
                    computerButton
                    moreMenu
                #endif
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
                            showAllowed: offersAllowed ? { controls.showsAllowed = true } : nil,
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
            .chatExport(isPresented: Bindable(controls).showsExport, contact: contact, thread: thread)
            .sheet(isPresented: Bindable(controls).showsAllowed) {
                if let thread, let allowRules {
                    AllowedSheet(list: allowRules.list(contact), thread: thread, agentName: contact.name)
                }
            }
            #if os(macOS)
                .focusedSceneValue(
                    \.showAllowed, offersAllowed ? ShowAllowedCommand { controls.showsAllowed = true } : nil)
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
                controls.showsExport = false
                controls.showsAllowed = false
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

    /// What a running reply is doing, for the line under the name, on the Mac's bar and in
    /// iPhone's pill. The conversation draws no working row.
    private var replyWords: WorkingRow.Words? {
        guard let thread, thread.state.isRunning else { return nil }
        return WorkingRow.words(for: thread.state)
    }

    /// The name opens the profile, as a contact's name does in Messages.
    @ViewBuilder private var namePill: some View {
        let note = linkStatus.note(catchingUp: thread?.isCatchingUp ?? false)
        let workingSince = thread?.runningProcesses.map(\.startedAt).min()
        let reply = replyWords
        if let toggleProfile {
            NamePill(
                contact: contact, members: members, note: note, workingSince: workingSince, reply: reply,
                action: toggleProfile
            )
            .accessibilityHint(Text("Shows routines and details"))
            #if os(macOS)
                .tip("Profile", shortcut: TipShortcut("i"), hint: false)
                .contextMenu { moreItems }
            #endif
        } else {
            let pill = NamePill(
                contact: contact, members: members, note: note, workingSince: workingSince, reply: reply)
            #if os(macOS)
                // A chat's own window has no profile beside it, so the name opens what's there.
                Menu {
                    moreItems
                } label: {
                    pill
                }
                .menuStyle(.button)
                // Not `.clickable`, which a menu ignores: AppKit then draws its grey box round it.
                .buttonStyle(.plain)
                .clickable()
                .menuIndicator(.hidden)
                .fixedSize()
            #else
                pill
            #endif
        }
    }

    private var moreItems: some View {
        ChatMoreItems(contact: contact, thread: thread, toggleProfile: toggleProfile, controls: controls)
    }

    /// iPhone: the buttons beside the name pill, Browser and Computer when there and More, as
    /// `chatBars`'s actions show them.
    private var trailingButtons: Int {
        #if os(iOS)
            (browser?.isAvailable == true ? 1 : 0) + (screen?.hasScreen == true ? 1 : 0) + 1
        #else
            0
        #endif
    }

    #if os(iOS)
        /// The chat's other ways in, Grok's "…" at the top right: the message box has the call too,
        /// so the bar doesn't show it as a button of its own. On the Mac they're in the Bot's
        /// profile, and in the name's menu.
        private var moreMenu: some View {
            Menu("More", systemImage: "ellipsis") { moreItems }
        }
    #endif

    /// What You've Allowed: a Bot's chat, where the app can find its rules.
    private var offersAllowed: Bool {
        thread != nil && allowRules != nil && contact.kind == .agent
    }

    /// The agent's computer, for agents only.
    private var screen: BotScreen? {
        contact.kind == .agent ? screens?.screen(for: contact) : nil
    }

    #if os(macOS)
        /// The agent's shell and the commands it ran, for agents only, in the Advanced view: its
        /// button, drawer and ⌘J go with it.
        private var terminal: BotTerminal? {
            contact.kind == .agent && advanced ? screens?.terminal(for: contact) : nil
        }
    #endif

    /// The agent's browser, for agents only.
    private var browser: BotBrowser? {
        contact.kind == .agent ? screens?.browser(for: contact) : nil
    }

    #if os(iOS)
        /// Opens the agent's computer, full screen. A dot shows while the agent is using it. The
        /// Mac's is in the profile (`ChatActions`).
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

        /// Opens the agent's browser, full screen, for an agent that browses with your real browser
        /// profile. A dot shows while the agent is browsing.
        @ViewBuilder private var browserButton: some View {
            if let browser, browser.isAvailable {
                let working = thread?.state.isUsingBrowser == true
                LiveButton("Browser", systemImage: "globe", working: working) { showsBrowser = true }
                    .tip("Browser", hint: false)
                    .accessibilityHint(
                        working ? Text("\(contact.name) is browsing") : Text("\(contact.name)'s Browser")
                    )
                    .accessibilityLabel(Text("\(contact.name)'s Browser"))

            }
        }
    #endif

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
    /// system draws in Liquid Glass; on the Mac the name floats over the conversation in glass of its
    /// own, alone: the actions are in the side panel.
    /// `chat`: whose message box `bottom` is. `measured`: Mac, the box and its bars measured with
    /// that chat, for conversations that leave room for it (`ComposerRooms`).
    func chatBars(
        chat: Contact.ID, measured: ((ComposerMeasure) -> Void)? = nil, trailingButtons: Int = 0,
        @ViewBuilder top: () -> some View, @ViewBuilder actions: () -> some View = { EmptyView() },
        @ViewBuilder bottom: () -> some View
    ) -> some View {
        modifier(
            ChatBars(
                chat: chat, measured: measured, top: top(), actions: actions(), trailingButtons: trailingButtons,
                bottom: bottom()))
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
/// details when there's an `action`, in a glass capsule. On iPhone it's the navigation bar's title
/// item; on the Mac it's all there is over the chat.
struct NamePill: View {
    let contact: Contact
    let members: [Contact]
    /// The link's state, under the name once it has held a moment (`delayedLinkNote`).
    var note: LinkNote? = nil
    /// When the oldest of the commands the Bot left running started, while any run.
    var workingSince: Date? = nil
    /// What the running reply is doing (`NameLine.reply`).
    var reply: WorkingRow.Words? = nil
    var action: (() -> Void)?
    /// Tests: iPhone's sizes and words in a Mac window.
    var metrics = Metrics.here
    @State private var shownNote: LinkNote?
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false
    /// iPhone: the room between the bar's buttons, which the pill never goes past.
    @Environment(\.namePillRoom) private var room

    /// On iPhone as tall as the bar's glass buttons beside it. On the Mac it's the bar's name block,
    /// as in 0.13.4: a 32 pt avatar, the name in 16 pt semibold and a 12 pt line under it.
    struct Metrics {
        var onPhone: Bool
        var height: CGFloat = 44
        var avatar: CGFloat = 32
        var nameSize: CGFloat
        var noteSize: CGFloat = 12
        var leading: CGFloat
        var trailing: CGFloat

        static let phone = Metrics(onPhone: true, nameSize: 17, leading: 6, trailing: 18)
        static let mac = Metrics(onPhone: false, nameSize: 16, leading: 0, trailing: 0)
        static var here: Metrics { ComposerBar.onPhone ? phone : mac }
    }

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
        NameLine.choose(link: shownNote, reply: reply, workingSince: workingSince, advanced: advanced)
    }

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
        // iPhone: never wider than the bar's room, whatever the name or the line (`NamePillRoom`).
        UpToWidth(maximum: room ?? .infinity) { content }
            #if os(macOS)
                // Solid, on the bar: avatar, name and line are one target, and the rest of the bar is
                // free (the window's double-click).
                .contentShape(Rectangle())
            #else
                .contentShape(Capsule())
                // Liquid Glass of its own: iOS draws a bar's title item without any, and a plain name
                // was hard to read over a dark bubble scrolling under it. It answers a press as a
                // button. Behind the label, not around it: glass recolours what it holds, which turned
                // the status dot a paler green with a lighter crescent where it caught the glass's
                // light.
                .background {
                    Color.clear.glassEffect(action != nil ? .regular.interactive() : .regular, in: Capsule())
                }
            #endif
            .accessibilityElement(children: .combine)
            .testFrame("name")
    }

    private var content: some View {
        PillTrailing(room: room, roomy: metrics.trailing) { inner }
            .zoomedFrame(height: metrics.height)
    }

    private var inner: some View {
        HStack(spacing: 8) {
            switch contact.kind {
            // The header's avatar, on iPhone's pill as on the Mac's bar, shows its badge unless it
            // only repeats the line beside it (`unlessTheLineSaysIt`). A room's line never says a
            // Bot is replying, so on the Mac its avatar keeps every mark.
            case .agent:
                AgentAvatar(contact: contact.with(activity: contact.activity.unlessTheLineSaysIt), size: metrics.avatar)
                    .testFrame("pillAvatar")
            case .room:
                RoomAvatar(
                    members: members, size: metrics.avatar,
                    activity: metrics.onPhone ? contact.activity.unlessTheLineSaysIt : contact.activity)
            }
            // The name and its line share a leading edge, the line's mark under the name's first
            // letter, on iPhone's pill (beside the back button since #421) as on the Mac's bar.
            VStack(alignment: .leading, spacing: 0) {
                Text(contact.name)
                    .scaledFont(size: metrics.nameSize, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                    .testFrame("nameWords")
                // A room too narrow for the line keeps the name (`NamePillRoom.lineNeeds`).
                if (room ?? .infinity) >= NamePillRoom.lineNeeds {
                    switch line {
                    case .link(let note):
                        LinkNoteLine(note: note, size: metrics.noteSize)
                            .transition(.opacity)
                    case .working(let since):
                        WorkingNameLine(since: since, size: metrics.noteSize, short: metrics.onPhone)
                            .transition(.opacity)
                    case .reply(let words, let since):
                        ReplyNameLine(words: words, since: since, size: metrics.noteSize)
                            .transition(.opacity)
                    case nil:
                        // The line is always there for a Bot, so its name doesn't move as a reply
                        // starts or ends.
                        if let idle = Self.idleWords(contact.kind, members: members.count, onPhone: metrics.onPhone) {
                            IdleNameLine(
                                words: idle, mark: contact.kind == .agent ? .dot : .none, size: metrics.noteSize)
                        }
                    }
                }
            }
        }
        .padding(.leading, metrics.leading)
    }

    /// The line at rest, as 0.13.4's Mac bar had it: a Bot is Online; a room says how many Bots
    /// it has on the Mac, and nothing on iPhone, whose pill keeps its room for the name.
    static func idleWords(_ kind: Contact.Kind, members: Int, onPhone: Bool) -> String? {
        switch kind {
        case .agent: String(localized: "Online")
        case .room where onPhone: nil
        case .room: String(AttributedString(localized: "^[\(members) Bot](inflect: true)").characters)
        }
    }
}

private struct ChatBars<Top: View, Actions: View, Bottom: View>: ViewModifier {
    let chat: Contact.ID
    let measured: ((ComposerMeasure) -> Void)?
    let top: Top
    let actions: Actions
    /// iPhone: how many buttons `actions` shows, for the name pill's room (`NamePillRoom`).
    let trailingButtons: Int
    let bottom: Bottom
    /// Counts clicks and taps on the conversation, so the message box can close its menu.
    @State private var taps = ConversationTaps()
    /// Mac: how tall the message box on screen is.
    @State private var composer = ComposerRoom()
    /// Mac: whether a bar shows over the message box, and whose box it is (`showsOverComposer`).
    @State private var barsOverComposer: ShowsOverComposer.Value?
    #if os(macOS)
        /// Mac: how far down the header reaches (`HeaderFade`).
        @State private var fade = HeaderFade()
        @Environment(\.isOwnChatWindow) private var isOwnWindow
        /// Mac: the message box and the bars over it, for the call tray's `PointerHold`.
        @State private var composerStack = ViewProbe.Box()
    #endif
    #if os(iOS)
        @State private var boxLanding = BoxLanding()
        /// The chat's width, read on its content outside the toolbar: the name pill's room
        /// (`NamePillRoom`). A toolbar item is told only its own slot.
        @State private var barWidth: CGFloat = 0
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
                .onGeometryChange(for: CGFloat.self) {
                    $0.size.width
                } action: {
                    barWidth = $0
                }
                .toolbar {
                    ToolbarItem(placement: .principal) {
                        let room = NamePillRoom.width(barWidth: barWidth, trailingButtons: trailingButtons)
                        // The item is the whole room, the pill on its leading edge: iOS then puts it in
                        // one place in every state, beside the back button, where a pill as wide as
                        // its text was centred when it cleared both neighbours and moved as its line
                        // grew (`NamePillRoom`).
                        top.environment(\.namePillRoom, room)
                            .frame(width: room, alignment: .leading)
                    }
                    .sharedBackgroundVisibility(.hidden)
                    ToolbarItemGroup(placement: .topBarTrailing) { actions }
                }
                .environment(\.boxLanding, boxLanding)
        #endif
    }

    #if os(macOS)
        /// The name block sits on a solid bar, its avatar 20 pt into the pane, with a hairline under
        /// it; the conversation ends there, and never passes under the name (legibility over
        /// glass, the developer's call, December 2026). Nothing else is in the bar: the chat's
        /// actions are in the profile the name opens, and the rest of the bar is left free of hit
        /// targets. The message box and the bars above it sit on `ComposerFloor`. Not window
        /// toolbar items: those centre on the window, not the chat beside the sidebar (see known
        /// issues).
        ///
        /// The message box is drawn over the conversation, and only its height reaches it: as a bar
        /// it was measured again on every switch, and its height changes from chat to chat, which
        /// laid out every kept chat beneath it again too. Each conversation leaves room for its own
        /// chat's box (`ComposerRooms`). The header keeps its bar: it's as tall in every chat.
        private func macBars(_ conversation: some View, @ViewBuilder bottom: () -> some View) -> some View {
            conversation
                .environment(\.composerRoom, composer)
                .environment(\.headerFade, fade)
                // Not clipped: the name stays at the pane's edge while the chat slides beside a panel.
                .paneBar(edge: .top, clips: false) {
                    top
                        .staysAtPaneLeadingEdge()
                        // In a chat's own window the window's buttons are at its left.
                        .padding(.leading, isOwnWindow ? ThreadPane.ownWindowLeading : ThreadPane.contentMargin)
                        .padding(.trailing, ThreadPane.contentMargin)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .zoomedFrame(height: ThreadPane.headerHeight)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .named(HeaderGlass.space)).maxY
                        } action: { [fade] in
                            fade.end = $0
                        }
                        // Its empty part is the title bar's: a double-click there zooms or minimises.
                        // Over the fill, which the hosting view otherwise answered for, and under
                        // the name, which keeps its clicks (as 0.13.4's solid bar didn't).
                        .titleBarBackground()
                        .background(Theme.pane)
                        .overlay(alignment: .bottom) { SlidingHairline() }
                        .testFrame("header")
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

/// The items of iPhone's ••• menu, and on the Mac of the name's own menu: a right-click, or a click
/// in a chat's own window, which has no profile beside it.
struct ChatMoreItems: View {
    let contact: Contact
    let thread: ChatThread?
    /// iPhone's View Profile; on the Mac a click on the name does that.
    var toggleProfile: (() -> Void)?
    let controls: ChatControls
    @Environment(\.allowRules) private var allowRules

    private var offersAllowed: Bool {
        thread != nil && allowRules != nil && contact.kind == .agent
    }

    var body: some View {
        #if os(macOS)
            ChatActions(contact: contact, thread: thread, controls: controls, look: .items)
            Divider()
            ChatAlertsMenu(contact: contact)
            if offersAllowed {
                Button("What You've Allowed", systemImage: "checkmark.shield") { controls.showsAllowed = true }
            }
            Divider()
            ChatCopyItems(contact: contact, thread: thread, controls: controls)
        #else
            if let toggleProfile {
                Button("View Profile", systemImage: "person.crop.circle", action: toggleProfile)
            }
            if thread?.phase == .ready, !controls.calling {
                Button("Voice Call", systemImage: "waveform") { controls.calling = true }
            }
            ChatAlertsMenu(contact: contact)
            ChatCopyItems(contact: contact, thread: thread, controls: controls)
            if offersAllowed {
                Button("What You've Allowed", systemImage: "checkmark.shield") { controls.showsAllowed = true }
            }
            if thread?.phase == .ready {
                Section {
                    Button("Find in Chat", systemImage: "magnifyingglass", action: controls.finder.open)
                    Button("Go To", systemImage: "list.bullet.indent") { controls.finder.showsOutline = true }
                }
            }
        #endif
    }
}

/// Open in New Window (Mac), Copy Link and Export Chat: in the chat's menu, and in the ••• of the
/// Mac's profile panel.
struct ChatCopyItems: View {
    let contact: Contact
    let thread: ChatThread?
    let controls: ChatControls

    var body: some View {
        ChatLinkItems(chat: contact.id, divided: false)
        if thread?.offersExport == true {
            Button("Export Chat", systemImage: "square.and.arrow.up") { controls.showsExport = true }
        }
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
