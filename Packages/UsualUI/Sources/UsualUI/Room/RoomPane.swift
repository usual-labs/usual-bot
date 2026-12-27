import Foundation
import HermesKit
import SwiftUI

/// A room: you and several agents in one conversation. Messages without an @mention go to every
/// agent; with mentions, only to those named.
struct RoomPane: View {
    let contact: Contact
    /// The room's members as sidebar contacts, for the header.
    let members: [Contact]
    let room: RoomThread
    /// Every agent on the gateway by profile, to give room members their sidebar look.
    let agents: [Contact.ID: Contact]
    /// Bots hidden from the sidebar, whose chats the room's panel can't open.
    var hidden: Set<Contact.ID> = []
    /// A member's skills, for the `/` menu; `nil` where there are none to show.
    var skills: (Contact) -> SkillList? = { _ in nil }
    /// The members' subscription limits, to warn when one is nearly used up.
    var planLimits: PlanLimitOverview?
    /// A message search chose in this room, to scroll to.
    var jump: MessageJump? = nil
    var jumped: () -> Void = {}
    /// A file to show beside the room, from the ⌥Space panel.
    var requestedFile: FileRequest? = nil
    var openedRequestedFile: () -> Void = {}

    @State private var showsInfo = false
    /// As in a chat: the newest page, and earlier ones from Load earlier messages.
    @State private var window = TranscriptWindow()
    /// A message a search jumped to, kept in what's shown.
    @State private var jumpedTo: MessageJump?
    /// Find, pins and the other ways through this room.
    @State private var finder = ChatFinder()
    /// Files waiting to go with the next message, where the gateway takes them.
    @State private var attachments: [Attachment] = []
    @State private var attachmentNotice: AttachmentNotice?
    /// Mac: the room each room's conversation leaves for its message box, as in a chat.
    @State private var composerRooms = ComposerRooms()
    /// A reply asked for: the box takes the keyboard and shows which chip it went to.
    @State private var quoteAsk = QuoteAsk()
    @Environment(\.drafts) private var drafts
    @Environment(\.roomEditing) var roomEditing
    #if os(macOS)
        @Environment(\.conversationSight) private var sight
        @Environment(\.isOwnChatWindow) private var isOwnWindow
        /// Heights of cards you can answer, for `GrowsOnly` when one of them leaves.
        @State var answeredCards = AnsweredCardHeights()
    #endif
    @Environment(\.linkStatus) private var linkStatus
    @Environment(\.chatLinking) private var linking
    @AppStorage(AppPreferences.advancedViewKey) private var showsTools = false

    var body: some View {
        content
            .environment(\.messageActions, actions)
            .environment(\.showConversationDetails) { showsInfo = true }
            // Rooms read their whole log, so Find reaches all of it.
            .chatFinding(
                finder, chat: contact.id, isRoom: true, items: { [room] in room.state.items }, hasAll: { true }
            )
            .chatBars(chat: contact.id, measured: tookComposer, trailingButtons: room.phase == .ready ? 1 : 0) {
                NamePill(contact: contact, members: members, note: linkStatus.note()) { showsInfo.toggle() }
                    .accessibilityHint(Text("Shows the room's members"))
                    #if os(macOS)
                        .tip("Room Details", shortcut: TipShortcut("i"), hint: false)
                        .contextMenu { moreItems }
                    #endif
            } actions: {
                #if os(iOS)
                    if room.phase == .ready {
                        Menu("More", systemImage: "ellipsis") { moreItems }
                    }
                #endif
            } bottom: {
                if room.phase == .ready {
                    VStack(spacing: 0) {
                        // Brings its own space below, and takes none while hidden.
                        ConnectionNotice(subject: contact.name, asOf: nil)
                        VStack(spacing: Self.composerBarSpacing) {
                            if let limit = planLimits?.warning(for: members) {
                                PlanLimitNotice(
                                    warning: limit.warning,
                                    text: limit.warning.roomText(members: limit.members.map(\.name))
                                )
                                .showsOverComposer()
                            }
                            MessageBox(
                                conversation: contact.id,
                                text: Binding(get: { drafts?[contact.id] ?? "" }, set: { drafts?[contact.id] = $0 }),
                                placeholder: placeholder, isRunning: !room.working.isEmpty, canSend: room.canSend,
                                stopLabel: String(localized: "Stop everyone in \(contact.name)"), mentions: mentions,
                                attaching: attaching,
                                quotes: Binding(get: { quotes }, set: { quotes = $0 }), commands: roomSkills,
                                unsent: Binding(get: { room.unsent }, set: { room.unsent = $0 }),
                                approvalKeys: approvalKeys, send: room.send, stop: room.stop
                            )
                            // Its chips leave Escape to the find bar while it's open.
                            .environment(\.chatFinder, finder)
                            .environment(\.quoteAsk, quoteAsk)
                        }
                    }
                    // The box's tooltips go over the notice above it too, as a chat's go over its bars.
                    .tooltipClearance()
                    // The box stays as you go from room to room; the next room's notice isn't news.
                    .transaction(value: contact.id) { $0.animation = nil }
                    .animation(.smooth(duration: 0.2), value: planLimits?.warning(for: members))
                    .inConversationColumn(margin: ThreadPane.composerMargin)
                }
            }
            .task(id: room.roomID) { await planLimits?.refresh(members) }
            // Replies use up some of the subscription: read its limits again once they end.
            .onChange(of: room.working.isEmpty) { _, idle in
                if idle { Task { await planLimits?.refresh(members) } }
            }
            .onChange(of: room.roomID) {
                showsInfo = false
                attachments = []
                attachmentNotice = nil
            }
            // A drop on a chat read after you'd come here (`DropNotices`), where the box can show it.
            .onChange(of: DropNotices.shared.waiting, initial: true) { _, waiting in
                guard let waiting, room.takesFiles else { return }
                DropNotices.shared.waiting = nil
                attachmentNotice = waiting
                AccessibilityNotification.Announcement(waiting.text).post()
            }
            // Inside the side panel's row: outside, the name drops below the window buttons' line.
            .paneChrome()
            .fileViewer(
                in: contact.id, otherPanel: $showsInfo, requested: requestedFile,
                openedRequested: openedRequestedFile
            )
            #if os(macOS)
                .focusedSceneValue(
                    \.chatPanel,
                    ChatPanelCommand(title: showsInfo ? "Hide Room Details" : "Show Room Details") {
                        showsInfo.toggle()
                    }
                )
                .sidePanel(
                    isPresented: showsInfo, widthKey: "roomDetailsWidth", idealWidth: Self.panelWidth,
                    widthRange: 260...400, closeTitle: "Close Room Details", keepsBuilt: true
                ) {
                    showsInfo = false
                } panel: {
                    panel
                }
            #else
                // Pushed, as a Bot's profile is. A compact inspector drops the name from the bar.
                .navigationDestination(isPresented: $showsInfo) {
                    panel
                }
            #endif
            // Read new events while the room is on screen: often where the gateway doesn't say when
            // the room moves, and now and then as a backstop where it does (`groups.changed`).
            .task(id: room.roomID) {
                while !Task.isCancelled {
                    await room.sync()
                    try? await Task.sleep(for: room.pollInterval)
                }
            }
    }

    /// The room panel's width until you drag it.
    static let panelWidth: CGFloat = 300
    /// Between cards over the message box. Mac: 8 pt, as the chat's bars.
    #if os(macOS)
        private static let composerBarSpacing: CGFloat = 8
    #else
        private static let composerBarSpacing: CGFloat = 6
    #endif

    private var moreItems: some View {
        RoomMoreItems(chat: contact.id, finder: finder, isReady: room.phase == .ready)
    }

    private var panel: some View {
        RoomPanel(
            room: contact, members: members, thread: room, planLimits: planLimits, hidden: hidden,
            everyone: agents.values.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending },
            finder: finder)
    }

    @ViewBuilder private var content: some View {
        switch room.phase {
        case .loading:
            ProgressView().controlSize(.small).frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed(let message):
            VStack(spacing: 10) {
                Text(message).multilineTextAlignment(.center)
                Button("Try Again") { Task { await room.sync() } }
                    .buttonStyle(.clickable(.bordered))
            }
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
            .padding(.horizontal, 32)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .ready:
            // As in a chat: one room's messages mustn't animate into the next. In a stack of its
            // own, so the header and message box aren't built again with them.
            ZStack { transcript.leavesRoomForComposer(composerRooms.room(for: contact.id)).id(contact.id) }
        }
    }

    private func tookComposer(_ measure: ComposerMeasure) {
        var rooms = composerRooms
        if rooms.take(measure) { composerRooms = rooms }
    }

    private var target: Int? { jumpedTo?.contactID == contact.id ? jumpedTo?.itemID : nil }

    private var transcript: some View {
        let items = room.state.items
        let newLineID = room.newLine?.itemID(in: items)
        // Before the room places its line, the page holds the one it opens at.
        let shown = TranscriptWindow.shownInRoom(in: items, showingTools: showsTools)
        let start = window.start(
            in: items, including: target ?? newLineID ?? ConversationOpening.opensAt(room.openingLine, in: items),
            shown: shown)
        // Short of the newest after a jump far up: what's at the end (sending, replying, cards)
        // isn't shown then.
        // Not before the start, should what was shown go from the middle.
        let end = max(window.end(in: items), start)
        #if os(macOS)
            let lineRow = Self.newLineRow(
                in: items, from: start, showingTools: showsTools, line: newLineID, dropped: true)
        #else
            let lineRow = Self.newLineRow(in: items, from: start, showingTools: showsTools, line: newLineID)
        #endif
        BuiltTranscripts.note(contact.id, items: items.count, built: end - start, reloads: 0)
        return ConversationScroll(
            arrival: { arrival }, answeredCards: answeredCardMeasure,
            // A message stays the same count from sending to the room confirming it.
            sent: MessageCount(count: room.state.items.count(where: \.isYours) + room.pending.count),
            received: MessageCount(count: room.state.items.count(where: \.isFromOthers)),
            jump: jump ?? finder.jump,
            jumped: { [finder] in
                jumped()
                finder.jumpTaken()
            },
            fillEarlier: {
                window.fill(TranscriptWindow.fillLot, in: room.state.items, including: target, shown: shown)
            },
            needsFill: { window.needsFill(in: room.state.items, including: target, shown: shown) },
            loadEarlier: { window.loadEarlier(in: room.state.items, including: target, shown: shown) },
            hasEarlier: { window.hasEarlier(in: room.state.items, including: target, shown: shown) },
            later: { window.showLater($0, in: room.state.items) },
            hasLater: { window.hasLater(in: room.state.items) },
            needsNewestPage: { window.needsNewestPage(in: room.state.items) },
            latest: {
                jumpedTo = nil
                window.showNewest(room.state.items)
            },
            trim: { id in
                #if os(macOS)
                    let held =
                        target ?? room.newLine?.itemID(in: room.state.items)
                        ?? ConversationOpening.opensAt(room.openingLine, in: room.state.items)
                    _ = window.keep(from: id, in: room.state.items, including: held)
                #else
                    _ = window.keep(from: id, in: room.state.items)
                #endif
            },
            opening: { moment in
                #if os(macOS)
                    openingSpot(moment)
                #else
                    openingSpot
                #endif
            },
            earlierAnchor: { window.firstID }
        ) {
            if !room.driverRunning {
                NoticeLine(
                    text: String(localized: "The gateway's room service isn't running, so Bots won't answer."))
            }
            if room.state.items.isEmpty, room.pending.isEmpty {
                NoticeLine(text: String(localized: "Say hello to everyone."))
                    .padding(.top, 40)
            }
            let dates = DateLabels.labels(
                for: showsTools ? room.state.items : room.state.items.filter { !$0.isToolActivity })
            ForEach(items[start..<end].filter { showsTools || !$0.isToolActivity }) { item in
                Group {
                    if item.id == lineRow { NewMessagesLine() }
                    if let date = dates[item.id] { DateLabel(text: date) }
                    if let quote = room.state.replyTo(item.id) { replyQuote(quote, in: item.id) }
                    if let files = room.state.files[item.id] {
                        RoomFilesRow(files: files, room: room, isMine: item.isYours)
                            .padding(.leading, item.isYours ? 0 : Self.memberInset)
                    }
                    // Files alone have no words to show.
                    if item.content != .user("") {
                        ItemView(
                            item: item, agentName: contact.name, author: item.memberID.flatMap(author),
                            isWriting: room.isBusy && item.id == room.state.items.last?.id
                        )
                        .equatable()
                        .transition(Self.arrival(of: item))
                        .accessibilityElement(children: .contain)
                    }
                }
                .modifier(RowHighlight(ids: [item.id]))
                .row(of: item.id)
            }
            if end == items.count { ending }
        }
        .environment(\.widgetSuccession, WidgetSuccession(room.state.items))
        .modifier(
            ConversationHaptics(
                sends: room.sends, replies: room.state.items.count(where: \.isBotReply),
                running: room.isBusy || !room.pending.isEmpty)
        )
        // Each room's transcript is its own view, so this runs as each one opens.
        .onAppear {
            window.hold(room.state.items)
            room.opened()
        }
        .onDisappear {
            BuiltTranscripts.forget(contact.id)
            #if os(macOS)
                // A room's window of its own closing leaves the main window's copy be.
                if !isOwnWindow { room.left() }
            #endif
        }
        #if os(macOS)
            .onChange(of: sight.isShown) { _, shown in
                guard shown else { return }
                let line =
                    room.openingLine?.itemID(in: room.state.items) ?? room.newLine?.itemID(in: room.state.items)
                if let line { window.reachOpening(line, in: room.state.items) }
            }
            // As in a chat: the rows the NEW line held stay once the line goes.
            .onChange(of: room.newLine?.itemID(in: room.state.items)) { was, now in
                if let was, now == nil { window.reachOpening(was, in: room.state.items) }
            }
        #endif
        .onChange(of: room.state.items.isEmpty) {
            #if os(macOS)
                if room.openingLine == nil {
                    window.followEnd(room.state.items)
                } else {
                    window.reset(room.state.items)
                }
            #else
                window.reset(room.state.items)
            #endif
            goToTarget()
        }
        .onChange(of: jump ?? finder.jump, initial: true) { _, new in
            guard let new else { return }
            jumpedTo = new
            goToTarget()
        }
        .onChange(of: room.approvals.count) { old, new in
            guard let asking = room.approvals.last,
                let text = TranscriptAnnouncement.appeared(
                    from: WaitingCards(approvals: old), to: WaitingCards(approvals: new),
                    agent: author(asking.memberID)?.name ?? asking.memberID)
            else { return }
            TranscriptAnnouncement.post(text)
        }
    }

    /// Shows the message a jump went to (`TranscriptWindow.go`).
    private func goToTarget() {
        guard let target else { return }
        window.go(
            to: target, in: room.state.items,
            shownAt: TranscriptWindow.shownInRoom(in: room.state.items, showingTools: showsTools))
    }

    /// Cards you can answer, read where `GrowsOnly` is laid out.
    private var answeredCardMeasure: () -> (count: Int, height: CGFloat) {
        #if os(macOS)
            {
                let ids = room.approvals.map(\.id)
                return (ids.count, answeredCards.height(of: ids))
            }
        #else
            { (0, 0) }
        #endif
    }

    /// Changes when something arrives at the end of the room.
    private var arrival: [Int] {
        [
            room.state.items.count, room.pending.count, room.working.count, room.retries.count,
            shownPause == nil ? 0 : 1,
        ]
    }

    /// What the room opens at (`ConversationOpening`): the message the NEW line goes above. A room
    /// has no saved copy that a load replaces, so its one moment is the first.
    #if os(macOS)
        private func openingSpot(_ moment: ConversationOpening.Moment) -> ConversationOpening.Spot? {
            guard jump == nil, finder.jump == nil, let line = room.openingLine else { return nil }
            let items = room.state.items
            let lineID = line.itemID(in: items)
            if moment == .shownAgain, let lineID { window.reachOpening(lineID, in: items) }
            let start = window.start(in: items, including: target ?? lineID)
            let row = Self.newLineRow(
                in: items, from: start, showingTools: showsTools, line: lineID, dropped: true)
            return ConversationOpening.Spot(row: row)
        }
    #else
        private var openingSpot: ConversationOpening.Spot? {
            guard jump == nil, finder.jump == nil, let line = room.openingLine else { return nil }
            let items = room.state.items
            let lineID = line.itemID(in: items)
            let start = window.start(in: items, including: target ?? lineID)
            let row = Self.newLineRow(in: items, from: start, showingTools: showsTools, line: lineID)
            return ConversationOpening.Spot(row: row)
        }
    #endif

    /// The message the NEW line goes above: the first one shown from the line's on. A tool line
    /// Simple view hides doesn't take it; the next message shown does.
    /// Mac, `dropped`: the line's message has left what's built, so the divider isn't drawn
    /// above a later message. iPhone keeps `main`'s placement.
    nonisolated static func newLineRow(
        in items: [TranscriptItem], from start: Int, showingTools: Bool, line: Int?, dropped: Bool = false
    ) -> Int? {
        guard let line, let index = items.firstIndex(where: { $0.id == line }) else { return nil }
        if dropped, index < start { return nil }
        return items[max(index, start)...].first { showingTools || !$0.isToolActivity }?.id
    }

    /// How far a member's words sit in from its avatar's edge (`ItemView`).
    private static let memberInset: CGFloat = 38

    /// iPhone: messages are there whole from their first frame, as in a chat
    /// (`TranscriptItem.arrival`); notices, tool lines and the rest settle in. The Mac's all settle.
    private static func arrival(of item: TranscriptItem) -> AnyTransition {
        #if os(iOS)
            switch item.content {
            case .user, .assistant: .identity
            default: .settle
            }
        #else
            .settle
        #endif
    }

    /// Over a reply, what it answers; clicking it shows that message, with the way back to the reply.
    private func replyQuote(_ quote: RoomReplyTo, in reply: Int) -> some View {
        let writer = quote.memberID.flatMap(author)
        return RoomReplyQuote(
            author: writer?.name ?? quote.memberID.map(room.state.name) ?? String(localized: "You"),
            text: quote.text, color: writer.map { MemberColor.color(for: $0.contact) } ?? Theme.secondaryInk
        ) {
            finder.follow(original: quote.itemID, from: reply)
        }
        .padding(.leading, Self.memberInset)
    }

    /// Files go with a message where the gateway takes them (Hermes 0.22.7 and later).
    private var attaching: AttachmentSending? {
        guard room.takesFiles else { return nil }
        return AttachmentSending(
            attachments: $attachments, notice: $attachmentNotice, canSend: room.canSend,
            isUploading: room.pending.contains { !$0.files.isEmpty },
            send: { await room.send($0, files: $1) }, fileLimit: RoomThread.maxFileBytes,
            messageLimit: RoomThread.maxMessageBytes, filesProblem: RoomThread.filesProblem)
    }

    /// A member's name and avatar: the agent's own from the sidebar when it's on this gateway.
    func author(_ memberID: String) -> MemberAuthor? {
        // A Bot that has left still wrote its messages.
        guard let member = room.state.anyMember(memberID) else { return nil }
        if let profile = member.profile, let agent = agents[profile] {
            var settled = agent
            settled.activity = .idle
            return MemberAuthor(name: agent.name, contact: settled)
        }
        return MemberAuthor(
            name: room.state.name(memberID), contact: Contact(id: member.profile ?? member.id, name: member.handle))
    }

    /// What your next message quotes; quoting an agent sends it to that agent only. Kept in the
    /// room's draft, with its text.
    private var quotes: [QuotedMessage] {
        get { drafts?[quotes: contact.id].map(QuotedMessage.init) ?? [] }
        nonmutating set { drafts?[quotes: contact.id] = newValue.map(\.saved) }
    }

    /// Reply and copy; rooms have no reactions.
    private var actions: MessageActions {
        MessageActions(
            reply: { item in
                switch item.content {
                case .member(let id, let text):
                    let handle = room.state.member(id)?.handle
                    quoteAsk.asked(
                        quotes.add(
                            QuotedMessage(author: author(id)?.name ?? handle ?? id, text: text, mention: handle)))
                default:
                    if let quote = QuotedMessage.reply(to: item, agentName: contact.name) {
                        quoteAsk.asked(quotes.add(quote))
                    }
                }
            },
            // As a reply: words from a member's message address that member.
            quote: { item, selection, reply in
                switch item.content {
                case .member(let id, _):
                    let handle = room.state.member(id)?.handle
                    quoteAsk.asked(
                        quotes.add(
                            QuotedMessage(
                                author: author(id)?.name ?? handle ?? id, selection: selection, mention: handle,
                                note: reply)))
                default:
                    quoteAsk.asked(
                        quotes.add(QuotedMessage(author: String(localized: "You"), selection: selection, note: reply)))
                }
            },
            pins: MessagePins.kept(in: drafts, chat: contact.id) { item in
                switch item.content {
                case .member(let id, _): author(id)?.name ?? room.state.member(id)?.handle ?? id
                case .user: String(localized: "You")
                default: contact.name
                }
            },
            copyLink: linking.map { linking in { linking.copy(contact.id, message: $0) } })
    }

    private var mentions: [Mention] {
        room.state.members.compactMap { member in
            author(member.id).map { Mention(id: member.handle, name: $0.name, contact: $0.contact) }
        }
    }

    /// Mac: the oldest approval waiting takes Return, 1 and 2 while the box is empty.
    private var approvalKeys: ApprovalKeys? {
        #if os(macOS)
            guard let approval = room.approvals.first else { return nil }
            return ApprovalKeys(approval.prompt) { room.answer(approval, with: $0) }
        #else
            nil
        #endif
    }

    private var placeholder: String {
        if let approval = room.approvals.first { return ApprovalKeys.placeholder(for: approval.prompt) }
        return switch room.settings?.routing ?? .everyone {
        case .everyone: String(localized: "Ask everyone, or @ one Bot")
        case .lead, .auto: String(localized: "Ask the room, or @ one Bot")
        }
    }

    /// The members' skills after `/`; reloaded each time the menu opens.
    private var roomSkills: SlashCommands {
        let lists = members.compactMap { member in skills(member).map { (member: member, list: $0) } }
        return SlashCommands(
            list: RoomSkills.commands(lists),
            load: { for (_, list) in lists { Task { await list.refresh() } } },
            prefill: .constant(nil))
    }
}

/// The items of a room's ••• menu: iPhone's in the bar, the Mac's in the room's panel and on a
/// right-click of its name. No Voice Call.
struct RoomMoreItems: View {
    let chat: Contact.ID
    let finder: ChatFinder
    /// Loaded, so there's something to find.
    var isReady = true

    var body: some View {
        #if os(macOS)
            if isReady {
                Button("Find in Room", systemImage: "magnifyingglass", action: finder.open)
                    .testFrame("findInRoom")
                Divider()
            }
            ChatLinkItems(chat: chat, divided: false)
        #else
            ChatLinkItems(chat: chat)
            Button("Find in Room", systemImage: "magnifyingglass", action: finder.open)
            Button("Go To", systemImage: "list.bullet.indent") { finder.showsOutline = true }
        #endif
    }
}
