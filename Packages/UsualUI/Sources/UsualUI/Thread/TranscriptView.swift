import HermesKit
import SwiftUI

/// The scrolling conversation: bubbles for you and the agent, tool calls folded into one line each,
/// and system notices centred.
struct TranscriptView: View, @MainActor Equatable {
    let thread: ChatThread
    let agentName: String
    var jump: MessageJump? = nil
    var jumped: () -> Void = {}
    /// The last item there was when the waiting cards appeared; `-1` for none, `nil` with no cards.
    @State private var cardsAfter: Int?
    @State private var window = TranscriptWindow()
    /// A message a search jumped to, kept in what's shown.
    @State private var target: Int?
    /// The transcript load `target` counts in: a reload numbers the items afresh.
    @State private var targetLoad: Int?
    /// The message the chat was marked unread from on this device, gone back to on opening it.
    @State private var returnJump: MessageJump?
    /// What this copy of the chat opened at (`openingSpot`).
    @State private var opening = OpeningLine()
    #if os(macOS)
        /// Shown before: a kept chat shown again is opened with `again`.
        @State private var hasOpened = false
        @Environment(\.isOwnChatWindow) private var isOwnWindow
        /// Heights of cards you can answer, for `GrowsOnly` when one of them leaves.
        @State private var answeredCards = AnsweredCardHeights()
        @State private var thoughts = TurnThoughts()
    #endif
    /// Read only at the opening's moments, to tell whether you typed since.
    @Environment(\.drafts) private var drafts
    #if os(macOS)
        @Environment(\.conversationSight) private var sight
    #endif
    @AppStorage(AppPreferences.advancedViewKey) private var showsTools = false

    var body: some View {
        let items = thread.state.items
        // Found once: every row asks whether the line goes above it.
        let newLine = newLineID
        // Before the chat places its line, the page holds the one it opens at.
        let shown = TranscriptWindow.shown(
            in: items, showingTools: showsTools, keeping: keptFailures, exchanges: exchanges)
        let start = window.start(
            in: items, including: target ?? newLine ?? ConversationOpening.opensAt(thread.openingLine, in: items),
            shown: shown, exchanges: exchanges)
        // Short of the newest after a jump far up.
        let end = window.end(in: items)
        let kept = keptFailures
        let rows = Self.rows(
            of: items, cardsAt: cardsIndex, from: start, until: end < items.count ? end : nil, folding: exchanges,
            showingTools: showsTools, keeping: kept)
        #if os(macOS)
            // A dropped line's message is gone: the divider is not drawn above a later one.
            let lineRow = Self.newLineRow(in: rows, items: items, line: newLine, from: start)
        #else
            let lineRow = Self.newLineRow(in: rows, items: items, line: newLine)
        #endif
        let _ = BuiltTranscripts.note(
            thread.contactID, items: items.count, built: end - start, reloads: thread.transcriptLoad)
        // A reloaded transcript numbers its items afresh, so a position kept by item would now
        // point at an older message: start over at the newest one.
        ConversationScroll(
            reload: thread.transcriptLoad, arrival: { arrival }, answeredCards: answeredCardMeasure,
            quietArrival: { callLines },
            sent: MessageCount(load: thread.transcriptLoad, count: thread.state.items.count(where: \.isYours)),
            received: MessageCount(load: thread.transcriptLoad, count: thread.state.items.count(where: \.isFromOthers)),
            jump: jump ?? returnJump,
            jumped: {
                if jump == nil { returnJump = nil } else { jumped() }
            },
            fillEarlier: {
                window.fill(
                    TranscriptWindow.fillLot, in: items, including: target, shown: shown, exchanges: exchanges)
            },
            needsFill: {
                window.needsFill(in: items, including: target, shown: shown, exchanges: exchanges)
            },
            loadEarlier: {
                window.loadEarlier(in: items, including: target, shown: shown, exchanges: exchanges)
            },
            hasEarlier: {
                window.hasEarlier(in: items, including: target, shown: shown, exchanges: exchanges)
            },
            later: { window.showLater($0, in: thread.state.items) },
            hasLater: { window.hasLater(in: thread.state.items) },
            needsNewestPage: { window.needsNewestPage(in: thread.state.items) },
            latest: {
                target = nil
                window.showNewest(thread.state.items)
            },
            trim: { id in
                #if os(macOS)
                    let held =
                        target ?? newLineID
                        ?? ConversationOpening.opensAt(thread.openingLine, in: thread.state.items)
                    _ = window.keep(from: id, in: thread.state.items, including: held)
                #else
                    _ = window.keep(from: id, in: thread.state.items)
                #endif
            },
            opening: openingSpot, loading: isLoading, held: heldByYou, lineLoads: thread.lineLoads,
            earlierAnchor: { window.firstID }
        ) {
            if let banner = thread.banner {
                NoticeLine(text: banner)
            }
            if thread.state.items.isEmpty, !thread.state.isRunning, thread.queue.isEmpty {
                EmptyChatStart(agentName: agentName) { [thread] in thread.send($0) }
            }
            // A hidden line's date goes to the next line shown.
            let dates = DateLabels.labels(
                for: showsTools ? items : items.filter { !$0.isHidden(showingTools: false, keeping: kept) })
            // One ForEach, so an item or card keeps its view (and what you typed in a card) as the
            // cards move.
            ForEach(rows, id: \.id) { row in
                Group {
                    switch row {
                    case .item(let index, _):
                        self.row(at: index, in: items, dates: dates, newLine: lineRow, keeping: kept)
                    case .exchange(let exchange, _): self.row(exchange, in: items, dates: dates, newLine: lineRow)
                    case .live: live
                    case .cards: cards
                    }
                }
                .modifier(RowHighlight(ids: row.items.map { items[$0].map(\.id) } ?? []))
                .growsIn(row.isVoiceCall(in: items))
                .row(of: row.id)
            }
            // What you wrote while the chat couldn't reach the gateway: last, as it goes last.
            let outbox = thread.outbox
            if !outbox.isEmpty, end == items.count {
                OutboxBubbles(thread: thread, messages: outbox).row(of: -3)
            }
        }
        .environment(\.waitingAsks, thread.waitingAsks)
        .onAppear { window.hold(items) }
        .onDisappear {
            BuiltTranscripts.forget(thread.contactID)
            #if os(macOS)
                // The pane or this window is gone. A window of its own closing leaves the main
                // window's copy be: that chat's line stays while the main window still shows it.
                // iPhone's opening still clears the line when the chat is opened again.
                if !isOwnWindow { thread.left() }
            #endif
        }
        .modifier(
            WhenShown(
                waiting: waiting, agentName: agentName, opened: opened,
                left: {
                    #if os(macOS)
                        thread.left()
                    #endif
                })
        )
        #if os(macOS)
            .onChange(of: sight.isShown) { _, shown in
                guard shown else { return }
                let line = thread.openingLine?.itemID(in: items) ?? thread.newLine?.itemID(in: items)
                if let line { window.reachOpening(line, in: items) }
            }
            // The window reaches up to the NEW line without moving `firstID`. Once the line
            // goes, that reach would fall back to the newest page and the chat shown again
            // would not be where it was left. Keep the rows the line held, while it's hidden.
            .onChange(of: newLineID) { was, now in
                if let was, now == nil { window.reachOpening(was, in: items) }
            }
        #endif
        .modifier(
            ConversationHaptics(
                sends: thread.sends, replies: items.count(where: \.isBotReply), running: thread.state.isRunning,
                load: thread.transcriptLoad)
        )
        .onChange(of: thread.transcriptLoad) {
            // A jump that came with this load stays; one from before would point at another
            // message now. Kept on iPhone, as it always was, with the rest of the far jump
            // (`TranscriptWindow.jumpsApart`).
            if TranscriptWindow.jumpsApart, targetLoad != thread.transcriptLoad { target = nil }
            resetWindow()
        }
        .onChange(of: items.isEmpty) { resetWindow() }
        #if os(macOS)
            .onChange(of: thread.state.live.thought, initial: true) { _, thought in
                let kept = keptFailures
                let shown = thread.state.items.last { !$0.isHidden(showingTools: showsTools, keeping: kept) }
                thoughts.heard(thought, after: shown?.id)
            }
            // A reload numbers the items afresh.
            .onChange(of: thread.transcriptLoad) { thoughts.forget() }
        #endif
        .onChange(of: jump ?? returnJump, initial: true) { _, jump in
            guard let jump else { return }
            target = jump.itemID
            targetLoad = thread.transcriptLoad
            goToTarget()
        }
        .onChange(of: hasCards, initial: true) { cardsAfter = hasCards ? items.last?.id ?? -1 : nil }
        .onChange(of: thread.transcriptLoad) { if hasCards { cardsAfter = items.last?.id ?? -1 } }
        // The chat's widgets talk back to it.
        .environment(\.widgetChat, thread)
        .environment(\.widgetSuccession, WidgetSuccession(items))
    }

    /// Back to the newest page, with the message a jump went to, if any, kept in a window of its own.
    /// Mac: a reload that opens at the end doesn't reach up to a NEW line far above; that line
    /// comes back when the reader scrolls up to it. A chat that opens at its line still holds it.
    private func resetWindow() {
        #if os(macOS)
            if thread.openingLine == nil {
                window.followEnd(items)
            } else {
                window.reset(items)
            }
        #else
            window.reset(items)
        #endif
        goToTarget()
    }

    private func goToTarget() {
        guard let target else { return }
        let kept = keptFailures
        window.go(
            to: target, in: items,
            shownAt: TranscriptWindow.shown(
                in: items, showingTools: showsTools, keeping: kept, exchanges: exchanges),
            exchanges: exchanges)
    }

    /// The same chat and jump: `jumped` is a new closure on each update, and comparing it ran the
    /// body again, and laid every message out again, each time the chat was shown or hidden.
    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.thread === rhs.thread && lhs.agentName == rhs.agentName && lhs.jump == rhs.jump
    }

    /// Opening the chat reads it, unless a search is taking you somewhere already.
    private func opened() {
        #if os(macOS)
            // A kept chat shown again, or a window of its own beside the main window's copy.
            // Leaving already cleared the unread line; a window of its own still keeps it.
            let itemID = thread.opened(again: hasOpened || isOwnWindow)
            hasOpened = true
        #else
            let itemID = thread.opened()
        #endif
        if let itemID, jump == nil {
            returnJump = MessageJump(contactID: thread.contactID, itemID: itemID)
        }
    }

    /// What the chat opens at, at one of the opening's moments (`ConversationOpening`): the row
    /// the NEW line goes above, from the line found as it opened. Nothing with a jump.
    private func openingSpot(_ moment: ConversationOpening.Moment) -> ConversationOpening.Spot? {
        guard jump == nil, returnJump == nil else { return nil }
        let edits = drafts?.edits(of: thread.contactID) ?? 0
        guard let line = opening.line(at: moment, now: thread.openingLine, edits: edits) else { return nil }
        let lineID = line.itemID(in: items)
        #if os(macOS)
            // The shown-again report runs before SwiftUI hears the sight change, so the window
            // reaches the line here, not in `onChange`.
            if moment == .shownAgain, let lineID { window.reachOpening(lineID, in: items) }
            let shown = TranscriptWindow.shown(
                in: items, showingTools: showsTools, keeping: keptFailures, exchanges: exchanges)
            let start = window.start(in: items, including: target ?? lineID, shown: shown, exchanges: exchanges)
            let rows = Self.rows(
                of: items, cardsAt: cardsIndex, from: start, folding: exchanges, showingTools: showsTools,
                keeping: keptFailures)
            return ConversationOpening.Spot(row: Self.newLineRow(in: rows, items: items, line: lineID, from: start))
        #else
            let rows = Self.rows(
                of: items, cardsAt: cardsIndex,
                from: window.start(
                    in: items, including: target ?? lineID,
                    shown: TranscriptWindow.shown(
                        in: items, showingTools: showsTools, keeping: keptFailures, exchanges: exchanges),
                    exchanges: exchanges),
                folding: exchanges, showingTools: showsTools, keeping: keptFailures)
            return ConversationOpening.Spot(row: Self.newLineRow(in: rows, items: items, line: lineID))
        #endif
    }

    /// Mac: what the opening reads (`ConversationScroll.loading`, `held`). Not read on iPhone,
    /// which opens at a load's line by `ChatThread.lineLoads` and isn't drawn again as they change.
    private var isLoading: Bool {
        #if os(macOS)
            thread.isOpening
        #else
            false
        #endif
    }

    private var heldByYou: Int {
        #if os(macOS)
            thread.heldByYou
        #else
            0
        #endif
    }

    private var items: [TranscriptItem] { thread.state.items }
    private var newLineID: Int? { thread.newLine?.itemID(in: items) }
    private var exchanges: [BotExchange] { BotExchange.all(in: items) }
    /// The turn running now is one for another Bot: what it does shows inside its folded line.
    private var runsForABot: Bool { thread.state.isRunning && thread.turnIsForABot }
    private var cardsIndex: Int { Self.cardsIndex(in: items, after: cardsAfter) }
    /// Failed background commands the Simple view shows though it hides tool activity.
    private var keptFailures: Set<Int> {
        showsTools ? [] : items.unansweredFailures(running: thread.state.isRunning)
    }

    /// A part of the transcript: an item, an exchange with another Bot folded into one line, the
    /// reply being written with what the turn is doing, or the cards waiting for you.
    enum Row: Equatable {
        case item(index: Int, id: Int)
        case exchange(BotExchange, id: Int)
        case live
        case cards

        /// An item's ID, not its index, which shifts when one is inserted earlier. Item IDs start at 0.
        /// An exchange goes by its first item's.
        var id: Int {
            switch self {
            case .item(_, let id), .exchange(_, let id): id
            case .live: -1
            case .cards: -2
            }
        }

        /// A call's line, which grows in as the call's tray goes (`VoiceCallLine`).
        func isVoiceCall(in items: [TranscriptItem]) -> Bool {
            guard case .item(let index, _) = self, items.indices.contains(index),
                case .voiceCall = items[index].content
            else { return false }
            return true
        }

        /// The items it shows.
        var items: Range<Int>? {
            switch self {
            case .item(let index, _): index..<(index + 1)
            case .exchange(let exchange, _): exchange.items
            case .live, .cards: nil
            }
        }
    }

    /// The row the NEW line goes above: the first one drawn at or after the line's item. A row
    /// Simple view hides doesn't take it; the next one shown does.
    nonisolated static func newLineRow(
        in rows: [Row], items: [TranscriptItem], line: Int?, from start: Int = 0
    ) -> Int? {
        guard let line, let index = items.firstIndex(where: { $0.id == line }) else { return nil }
        // Mac: once the line's message has left what's built, the divider isn't drawn above
        // whichever message is now first. iPhone keeps `main`'s placement.
        #if os(macOS)
            guard index >= start else { return nil }
        #endif
        return rows.first { ($0.items?.upperBound ?? 0) > index }?.id
    }

    /// The items from `start` in order with the cards at `split`, each of `exchanges` as one row.
    /// What's live follows the newest message, so it sits above cards nothing has followed yet. The
    /// cards show wherever they sit, after the whole of an exchange they came in. Without
    /// `showingTools`, tool activity outside an exchange gets no row, except what it `keeping`s.
    /// With an `end` (a window short of the newest) the items stop before it, and what's live and
    /// the cards, which go with the newest, aren't shown.
    nonisolated static func rows(
        of items: [TranscriptItem], cardsAt split: Int, from start: Int = 0, until end: Int? = nil,
        folding exchanges: [BotExchange] = [], showingTools: Bool = true, keeping kept: Set<Int> = []
    ) -> [Row] {
        var rows: [Row] = []
        var index = 0
        while index < items.count {
            if let exchange = exchanges.first(where: { $0.items.lowerBound == index && !$0.items.isEmpty }) {
                rows.append(.exchange(exchange, id: items[index].id))
                index = exchange.items.upperBound
            } else {
                if !items[index].isHidden(showingTools: showingTools, keeping: kept) {
                    rows.append(.item(index: index, id: items[index].id))
                }
                index += 1
            }
        }
        let cut = rows.firstIndex { ($0.items?.lowerBound ?? 0) >= split } ?? rows.count
        let tail: [Row] = cut < rows.count ? [.cards] + rows[cut...] + [.live] : [.live, .cards]
        return (Array(rows[..<cut]) + tail).filter { row in
            guard let shown = row.items else { return end == nil }
            return shown.upperBound > start && shown.lowerBound < end ?? .max
        }
    }

    @ViewBuilder private func row(
        _ exchange: BotExchange, in items: [TranscriptItem], dates: [Int: String], newLine: Int?
    ) -> some View {
        let first = items[exchange.items.lowerBound]
        if first.id == newLine { NewMessagesLine() }
        if let date = dates[first.id] { DateLabel(text: date) }
        let running = runsForABot && exchange.items.upperBound == items.count
        BotExchangeLine(
            exchange: exchange, items: items, agentName: agentName, running: running,
            reveals: target.map { id in items[exchange.items].contains { $0.id == id } } == true
        )
        .transition(.settle)
        .accessibilityElement(children: .contain)
    }

    /// A message's row. This runs for every row on each change to the chat, a word of a reply
    /// included, so it only gathers what the message shows: `ItemView` is built again when that
    /// differs.
    @ViewBuilder private func row(
        at index: Int, in items: [TranscriptItem], dates: [Int: String], newLine: Int?, keeping kept: Set<Int>
    ) -> some View {
        let item = items[index]
        if item.id == newLine { NewMessagesLine() }
        if let date = dates[item.id] { DateLabel(text: date) }
        let isLast = index + 1 == items.count
        if let failure = thread.state.failure, failure.noticeID == item.id {
            // The last turn's failure, with what to do about it, where its notice would be.
            TurnFailureCard(thread: thread, failure: failure, agentName: agentName)
                .transition(item.arrival)
        } else {
            let shown = Self.shown(items, at: index)
            let joins = Self.joins(items, at: index, dates: dates, showingTools: showsTools, keeping: kept)
            ItemView(
                item: shown, agentName: agentName, joinsAbove: joins.above, joinsBelow: joins.below,
                spokenTexts: Self.spokenTexts(of: shown, in: items, at: index),
                working: isLast ? working : nil,
                isWriting: isLast && thread.state.isRunning
            )
            .equatable()
            .transition(item.arrival)
            .accessibilityElement(children: .contain)
            // How long the reply took and in how many steps: what the Bot did on the way, so it
            // goes with tool activity when Settings hides that.
            if showsTools, let time = thread.state.replyTimes[item.id] {
                ReplyTimeLine(time: time).equatable().transition(.settle)
            }
            #if os(macOS)
                if let thought = thoughts.after[item.id] {
                    ThoughtReply(text: thought).transition(.settle)
                }
            #endif
        }
    }

    /// Whether a reply joins the replies shown either side of it: a date between them parts them,
    /// and a hidden tool line doesn't.
    nonisolated static func joins(
        _ items: [TranscriptItem], at index: Int, dates: [Int: String], showingTools: Bool,
        keeping kept: Set<Int> = []
    ) -> (above: Bool, below: Bool) {
        guard items[index].isReply else { return (false, false) }
        func shown(_ item: TranscriptItem) -> Bool { !item.isHidden(showingTools: showingTools, keeping: kept) }
        let above = items[..<index].last(where: shown)
        let below = items[(index + 1)...].first(where: shown)
        return (
            above?.isReply == true && dates[items[index].id] == nil,
            below.map { $0.isReply && dates[$0.id] == nil } ?? false
        )
    }

    /// What the turn is doing, after the newest message. A reply shows whole when it's done.
    @ViewBuilder private var live: some View {
        // A turn for another Bot shows in the exchange's line.
        if !runsForABot {
            if showsTools { LiveCards(live: thread.state.live, thread: thread) }
            // With tools hidden, the activity line that would say what's happening isn't shown.
            if let working, !lastItemIsActivity || !showsTools {
                workingRow(working)
            }
        }
    }

    /// Mac chat: the line under the Bot's name says this, so the row isn't drawn. VoiceOver still
    /// reads it here. iPhone and the panel keep the row.
    @ViewBuilder private func workingRow(_ working: WorkingRow.Words) -> some View {
        #if os(macOS)
            WorkingRow(working, drawn: false)
                .opacity(0)
                .frame(height: 0)
                .clipped()
                .allowsHitTesting(false)
                .accessibilityHidden(false)
        #else
            WorkingRow(working).transition(Self.workingRowTransition)
        #endif
    }

    /// iPhone: the working row is gone at once when it ends, as the reply that takes its place would
    /// show through it. The Mac's fades as before.
    private static var workingRowTransition: AnyTransition {
        #if os(iOS)
            .asymmetric(insertion: .settle, removal: .identity)
        #else
            .settle
        #endif
    }

    /// What the agent is doing, shown in one row: the newest tool line, or a row of its own after
    /// the rest. One row that changes its words, so the chat doesn't grow a row and lose it again
    /// with each tool. `nil` while the agent waits for you.
    private var working: WorkingRow.Words? {
        // A card with nothing after it is what the agent waits for, so it isn't thinking. Once you
        // write after the card, the agent is working on that.
        guard thread.state.isRunning, !hasCards || cardsIndex < items.count else { return nil }
        #if os(macOS)
            // The reasoning is in the conversation (`TurnThoughts`), so VoiceOver isn't read it twice.
            return WorkingRow.plainWords(for: thread.state)
        #else
            return WorkingRow.words(for: thread.state)
        #endif
    }

    /// What the agent waits on you for.
    private var waiting: WaitingCards {
        WaitingCards(
            approvals: thread.approvals.count, questions: thread.questions.count, secrets: thread.secrets.count,
            vault: thread.vaultPrompts.count, connections: thread.connection == nil ? 0 : 1)
    }
    private var hasCards: Bool { waiting != WaitingCards() }

    /// Where the waiting cards sit: after the items there were when they appeared, so a message you
    /// send while one waits, and the answer, come after it like any other message.
    nonisolated static func cardsIndex(in items: [TranscriptItem], after anchor: Int?) -> Int {
        guard let anchor else { return items.count }
        // Undo can remove the anchor itself; an item from another device can land before it.
        return items.lastIndex { $0.id <= anchor }.map { $0 + 1 } ?? 0
    }

    @ViewBuilder private var cards: some View {
        // Not waiting on you, as the rest are: it holds up only what's queued.
        ForEach(thread.lostTurns) { turn in
            LostTurnCard(
                turn: turn, unavailable: thread.canSend ? nil : String(localized: "Not connected to the gateway.")
            ) { Task { await thread.discard(turn) } }
            .transition(.settle)
        }
        VaultCards(thread: thread, agentName: agentName).transition(.settle)
        if let card = thread.connection {
            ConnectCard(thread: thread, card: card, agentName: agentName).transition(.settle)
        }
        ForEach(thread.approvals) { approval in
            ApprovalCard(
                approval: approval, agentName: agentName, showsKeys: approval.id == thread.approvals.first?.id
            ) { thread.answer(approval, with: $0) }
            .transition(.settle)
            #if os(macOS)
                .onGeometryChange(for: CGFloat.self, of: \.size.height) { answeredCards.note(approval.id, $0) }
            #endif
        }
        ForEach(thread.questions) { prompt in
            QuestionCard(
                prompt: prompt, agentName: agentName, answer: { thread.answer(prompt, with: $0) },
                skip: { thread.skip(prompt) },
                answersFromBox: thread.questionTheBoxAnswers?.id == prompt.id
            )
            .transition(.settle)
            #if os(macOS)
                .onGeometryChange(for: CGFloat.self, of: \.size.height) { answeredCards.note(prompt.id, $0) }
            #endif
        }
        ForEach(thread.secrets) { prompt in
            SecretCard(
                prompt: prompt, agentName: agentName, isUnencrypted: thread.isLinkUnencrypted,
                answer: { thread.answer(prompt, with: $0) }, skip: { thread.skip(prompt) }
            )
            .transition(.settle)
            #if os(macOS)
                .onGeometryChange(for: CGFloat.self, of: \.size.height) { answeredCards.note(prompt.id, $0) }
            #endif
        }
    }

    /// Cards you can answer, read where `GrowsOnly` is laid out.
    private var answeredCardMeasure: () -> (count: Int, height: CGFloat) {
        #if os(macOS)
            {
                let ids =
                    thread.approvals.map(\.id) + thread.questions.map(\.id) + thread.secrets.map(\.id)
                return (ids.count, answeredCards.height(of: ids))
            }
        #else
            { (0, 0) }
        #endif
    }

    /// Changes when something arrives at the end of the conversation.
    private var arrival: [Int] {
        [
            thread.state.items.count - callLines, thread.state.isRunning ? 1 : 0,
            thread.vaultPrompts.count, thread.approvals.count, thread.questions.count, thread.secrets.count,
            thread.connection == nil ? 0 : 1,
            thread.state.live.todos.isEmpty ? 0 : 1, thread.state.live.helpers.isEmpty ? 0 : 1,
            thread.outbox.count,
            thread.lostTurns.count,
        ]
    }

    /// Calls' lines (`voiceCall`): no news, so not in `arrival`.
    private var callLines: Int {
        thread.state.items.count { if case .voiceCall = $0.content { true } else { false } }
    }

    /// The item as the chat shows it: a reply with its turn's voice files attached
    /// (`SpokenAudio.delivered`).
    nonisolated static func shown(_ items: [TranscriptItem], at index: Int) -> TranscriptItem {
        guard case .assistant(let text) = items[index].content else { return items[index] }
        var item = items[index]
        item.content = .assistant(SpokenAudio.delivered(text, in: items, replyAt: index))
        return item
    }

    /// The voice memo transcripts for a reply's audio; empty for the rest.
    static func spokenTexts(in items: [TranscriptItem], at index: Int) -> [String: String] {
        spokenTexts(of: shown(items, at: index), in: items, at: index)
    }

    /// `spokenTexts(in:at:)` for the item as already `shown`.
    static func spokenTexts(of shown: TranscriptItem, in items: [TranscriptItem], at index: Int) -> [String: String] {
        guard case .assistant(let text) = shown.content, text.hasBytes(of: "MEDIA:") else { return [:] }
        // The blocks its bubble shows, parsed once for both.
        let audio = MarkdownBlock.blocks(of: text).compactMap { block -> String? in
            guard case .media(let path, _) = block, MediaLoading.kind(of: path) == .audio else { return nil }
            return path
        }
        return SpokenAudio.transcripts(in: items, replyAt: index, audioPaths: audio)
    }

    private var lastItemIsActivity: Bool {
        if case .activity = thread.state.items.last?.content { true } else { false }
    }
}

/// Who wrote a room reply: the name and the agent contact behind the avatar.
struct MemberAuthor: Equatable {
    let name: String
    let contact: Contact
}

extension TranscriptItem {
    /// The room member who wrote it; `nil` for the rest.
    var memberID: String? {
        if case .member(let id, _) = content { id } else { nil }
    }

    /// An agent's message, which joins up with those beside it.
    fileprivate var isReply: Bool {
        if case .assistant = content { true } else { false }
    }

    /// A message you wrote.
    var isYours: Bool {
        if case .user = content { true } else { false }
    }

    /// A message someone else wrote, which the pill over a chat counts while you read further up.
    var isFromOthers: Bool {
        switch content {
        case .assistant, .member, .routine, .botMessage, .pluginCard: true
        default: false
        }
    }

    /// How the item comes in. On iPhone messages are there whole from their first frame: your own
    /// as Send's answer, and a reply in place of the working row, while the conversation glides up
    /// to show it. Faded in, a long reply left the screen blank for its first frames. The Mac's
    /// weren't measured and keep their rise and settle.
    var arrival: AnyTransition {
        switch content {
        #if os(iOS)
            case .user, .assistant: .identity
        #else
            case .user: .rise
            case .assistant: .settle
        #endif
        // The running turn's lines, kept where they were.
        case .progress: .identity
        default: .settle
        }
    }
}

extension View {
    /// Closes most of the gap to the bubble above, when it's from the same agent. Not for the Mac
    /// chat's plain replies, where the gap is all that tells two messages from two paragraphs.
    fileprivate func joined(_ isJoined: Bool) -> some View {
        padding(.top, isJoined ? -8 : 0)
    }
}

/// A message as a conversation shows it.
///
/// Told apart by what it shows, and used with `equatable()` in a conversation: its rows are all
/// made again on each change there, a word of a reply included, and a row that shows what it did
/// is then left alone. Without that SwiftUI still looked into each one, which with a few hundred
/// built took longer than a frame.
struct ItemView: View, Equatable {
    let item: TranscriptItem
    let agentName: String
    var joinsAbove = false
    var joinsBelow = false
    /// Transcripts for a reply's voice memos, by path.
    var spokenTexts: [String: String] = [:]
    /// What the agent is doing now, for the newest tool line to say.
    var working: WorkingRow.Words? = nil
    /// Rooms only: who wrote a member's reply. A value, not a way to look one up, so two rows
    /// can be compared.
    var author: MemberAuthor? = nil
    /// The reply is still coming in. Its dates, places, numbers and paths are found once it's
    /// done, not on each word.
    var isWriting = false
    @Environment(\.highlightedItem) private var highlighted
    @Environment(\.editingFrom) private var editingFrom
    @Environment(\.waitingAsks) private var waitingAsks
    @Environment(\.bubblesOnGlass) private var onGlass
    @Environment(\.tablesMatchBubbles) private var matchesBubbles
    #if os(macOS)
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    #endif

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.item == rhs.item && lhs.agentName == rhs.agentName && lhs.joinsAbove == rhs.joinsAbove
            && lhs.joinsBelow == rhs.joinsBelow && lhs.spokenTexts == rhs.spokenTexts && lhs.working == rhs.working
            && lhs.author == rhs.author && lhs.isWriting == rhs.isWriting
    }

    var body: some View {
        content
            .environment(\.widgetPlace, WidgetPlace(item: item.id, author: item.memberID))
            // Sending the edit removes what follows the message being edited.
            .opacity(editingFrom.map { item.id > $0 } == true ? 0.4 : 1)
            .animation(.easeOut(duration: 0.15), value: editingFrom)
            #if os(macOS)
                // 24 pt between turns: the stack's 12, and this 12 when a reply doesn't join the one
                // above. After a reply it's 32, with the room it leaves for its hover bar.
                .padding(.top, joinsAbove ? 0 : Theme.zoomed(Theme.turnSpacing, for: dynamicTypeSize))
            #endif
            // Behind the row, not over it. A message is outlined round its bubble instead: a box
            // the column's width left a short one sitting at one end.
            .background {
                if highlighted == item.id, !hasBubble { FoundHighlight(item: item.id, cornerRadius: 14) }
            }
            // In the margin beside a message Find matched.
            .overlay(alignment: .leading) { FindMark(item: item.id) }
            .onChange(of: highlighted == item.id, initial: true) { _, found in
                if found { TranscriptAnnouncement.post(TranscriptAnnouncement.found(item)) }
            }
    }

    private var hasBubble: Bool {
        switch item.content {
        case .user: true
        case .assistant(let text), .member(_, let text):
            // A bare pile skips the bubble only where one would be drawn. The Mac chat still
            // wraps it in `AgentBubble`, which holds Find's outline.
            !(PictureRun.isBarePile(of: text)
                && ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles))
        default: false
        }
    }

    private var found: Int? { highlighted == item.id ? item.id : nil }

    @ViewBuilder private var content: some View {
        switch item.content {
        case .user(let text):
            MessageRow(
                item: item, text: QuotedMessage.split(AttachmentRef.split(text).text).text,
                author: String(localized: "You"), agentName: agentName, isMine: true, detectsText: !isWriting
            ) {
                UserBubbleContent(text: text, itemID: item.id)
                    .background {
                        if highlighted == item.id { FoundHighlight(item: item.id, cornerRadius: 24) }
                    }
            }
        case .assistant(let text):
            MessageRow(
                item: item, text: text, author: agentName, agentName: agentName, isMine: false, readsAloud: true,
                detectsText: !isWriting, isWriting: isWriting
            ) {
                let parts = MessageParts.stack(spacing: 8, endsWithCard: SplitReply.endsWithCard(text))
                parts {
                    SplitReply(text: text, joinsAbove: joinsAbove, joinsBelow: joinsBelow, found: found)
                        .environment(\.spokenTexts, spokenTexts)
                    LinkPreviewRow(text: text)
                }
            }
            .joined(joinsAbove && ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles))
        case .member(let id, let text):
            MessageRow(
                item: item, text: text, author: author?.name ?? id, agentName: agentName, isMine: false,
                readsAloud: true, bubbleInset: author == nil ? 0 : 38, detectsText: !isWriting, isWriting: isWriting
            ) {
                HStack(alignment: .top, spacing: 10) {
                    if let author {
                        AgentAvatar(contact: author.contact, size: 28)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        // Each Bot's own colour, as in the room's member list (`MemberColor`).
                        Text(author?.name ?? id)
                            .scaledFont(size: 12.5, weight: .semibold)
                            .foregroundStyle(author.map { MemberColor.color(for: $0.contact) } ?? Theme.secondaryInk)
                        let parts = MessageParts.stack(spacing: 4, endsWithCard: SplitReply.endsWithCard(text))
                        parts {
                            SplitReply(text: text, found: found)
                                // Files a member names live in its own profile.
                                .environment(
                                    \.mediaProfile, author.map { $0.contact.details?.profile ?? $0.contact.id })
                            // A pull request's state is asked of the Bot that wrote it.
                            LinkPreviewRow(text: text)
                                .environment(
                                    \.mediaProfile, author.map { $0.contact.details?.profile ?? $0.contact.id })
                        }
                    }
                }
            }
        case .activity(let steps):
            ActivityLine(steps: steps, agentName: agentName, working: working)
        case .progress(let todos, let helpers):
            VStack(alignment: .leading, spacing: 12) { ProgressLines(todos: todos, helpers: helpers) }
        case .notice(let text):
            NoticeLine(text: text)
        case .viewNotice(let simple, let advanced):
            ViewNoticeLine(simple: simple, advanced: advanced)
        case .approvals(let answers):
            AnsweredApprovalsLine(answers: answers)
        case .voiceCall(let seconds):
            // Just ended: it grows in as the tray goes, which gives up as much room.
            VoiceCallLine(seconds: seconds, arrives: (item.date?.timeIntervalSinceNow ?? -2) > -1)
        case .result(let title, let detail):
            ResultLine(title: title, detail: detail)
        case .routine(let name, let output):
            RoutineLine(item: item, name: name, output: output, agentName: agentName)
        case .botMessage(let from, let text, _):
            BotMessageLine(from: from, text: text)
        case .botAsk(let ask):
            BotAskLine(ask: ask, waiting: waitingAsks.contains(ask.id))
        case .botAnswer(let answers):
            BotAnswerLine(answers: answers)
        case .pluginCard(let card):
            PluginCardLine(card: card)
        case .output(let text):
            MessageRow(item: item, text: text, author: agentName, agentName: agentName, isMine: false) {
                CommandOutput(text: text)
            }
        case .background(let task, let result):
            MessageRow(
                item: item, text: result, author: agentName, agentName: agentName, isMine: false, readsAloud: true,
                detectsText: !isWriting
            ) {
                VStack(alignment: .leading, spacing: 6) {
                    Label {
                        Text("Background task: \(task)").lineLimit(2)
                    } icon: {
                        Image(systemName: "arrow.triangle.branch")
                    }
                    .scaledFont(size: 12.5, weight: .medium)
                    .foregroundStyle(Theme.secondaryInk)
                    SplitReply(text: result)
                }
            }
        }
    }
}

/// Your message on the right of the conversation.
struct UserBubble: View {
    let text: String

    var body: some View {
        HStack(spacing: 0) {
            Spacer(minLength: 64)
            UserBubbleContent(text: text)
        }
    }
}

/// Your message as wide as its text: attachments above the bubble, and inside it what it quotes,
/// each quote with what you said to it.
struct UserBubbleContent: View {
    let text: String
    /// The message it is, for a quote in it to come back to; `nil` while it's being sent.
    var itemID: Int? = nil
    @Environment(\.chatFinder) private var finder
    @Environment(\.sentImages) private var sentImages
    @Environment(\.messageTextSize) private var messageSize
    /// Your message's dates, places, numbers and paths (`MessageRow`).
    @Environment(\.detectedText) private var detectedText
    #if os(iOS)
        private var foundWords = FoundWords()
    #endif

    var body: some View {
        // Attachments travel as `@image:`/`@file:` lines after the text; they show above it. A
        // voice note's transcript rides at the end of the text; it shows under the note instead.
        let (attachments, transcript, parts) = Self.split(text)
        // Audio and video you sent get a player; the rest show as tiles.
        let (playable, tiles) = (
            attachments.filter { $0.kind == .file && MediaLoading.kind(of: $0.path).isPlayable },
            attachments.filter { $0.kind != .file || !MediaLoading.kind(of: $0.path).isPlayable }
        )
        VStack(alignment: .trailing, spacing: 6) {
            ForEach(playable, id: \.path) { ref in
                Group {
                    if VoiceNote.isVoiceNote(ref.path) {
                        AudioMessage(path: ref.path, isVoice: true, transcript: transcript)
                    } else {
                        MediaView(path: ref.path)
                    }
                }
                .padding(10)
                .zoomedFrame(maxWidth: 440)
                .background(Theme.selection, in: RoundedRectangle(cornerRadius: 18))
            }
            if !tiles.isEmpty {
                AttachmentRows(spacing: 6) {
                    ForEach(tiles, id: \.path) { ref in
                        AttachmentTile(
                            kind: ref.kind, name: ref.name, imageData: sentImages[ref.path], gatewayPath: ref.path)
                    }
                }
            }
            if !parts.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(parts.enumerated()), id: \.offset) { index, part in
                        switch part {
                        case .quote(let quote):
                            quoteLine(quote)
                                // A little more room above a quote that follows your words.
                                .padding(.top, index > 0 && !parts[index - 1].isQuote ? 4 : 0)
                        case .text(let words):
                            #if os(macOS)
                                MessageText(content: .mine(words, size: messageSize, found: found))
                            #else
                                // Links underlined in the bubble's own ink: the link colour wouldn't
                                // read on the bubble.
                                let shown = DetectedText.mark(
                                    Links.detect(in: words), with: found, ink: Theme.userBubbleInk
                                ).underliningLinks()
                                InlineLinkReplyText(
                                    text: shown, ink: Theme.userBubbleInk, mine: true,
                                    highlight: foundWords.highlight
                                )
                                .messageFont()
                                .tint(Theme.userBubbleInk)
                                .detectedTextActions(found)
                            #endif
                        }
                    }
                }
                .foregroundStyle(Theme.userBubbleInk)
                .messageTextSelection()
                .padding(.horizontal, Theme.bubblePadding)
                .padding(.vertical, 9)
                .background(Theme.userBubble, in: RoundedRectangle(cornerRadius: 18))
            }
        }
    }

    private var found: [DetectedItem] { detectedText?.items ?? [] }

    /// What you replied to. In a chat or room it shows the message it came from, with a way back.
    @ViewBuilder private func quoteLine(_ quote: String) -> some View {
        let line = Text(quote)
            .scaledFont(size: 13)
            .foregroundStyle(Theme.userBubbleInk.opacity(0.7))
            .lineLimit(2)
            .padding(.leading, 9)
            .overlay(alignment: .leading) {
                Capsule().fill(Theme.userBubbleInk.opacity(0.35)).frame(width: 2)
            }
        if let finder {
            Button {
                finder.follow(quote: quote, from: itemID)
            } label: {
                line.contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            .accessibilityHint(Text("Show the quoted message"))
        } else {
            line
        }
    }
}

struct NoticeLine: View {
    let text: String

    var body: some View {
        Text(text)
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
    }
}

/// A call that came up in this chat, and how long it was, as a date between messages is shown.
/// Only this app keeps it (`TranscriptItem.Content.voiceCall`).
struct VoiceCallLine: View {
    let seconds: Int
    /// The call just ended here: on the Mac the line grows in on the tray's own curve, its gap
    /// above with it (`growsIn`), so the chat above stays where it is while the tray's room becomes
    /// the line's. On iPhone the tray's room goes in one step (`TrayAbove`), and the line comes
    /// whole in the same one, for the conversation's resize glide to carry.
    var arrives = false
    @State private var shown: CGFloat?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    #if os(macOS)
        private var grows: Bool { arrives && !reduceMotion }
    #else
        private let grows = false
    #endif

    var body: some View {
        Reveal(progress: shown ?? (grows ? 0 : 1)) { line }
            .clipped()
            .onAppear {
                guard shown == nil, grows else { return }
                shown = 0
                withAnimation(.smooth(duration: 0.25)) { shown = 1 }
            }
    }

    private var line: some View {
        Label {
            Text("Voice call · \(CallClock.text(seconds))")
        } icon: {
            Image(systemName: "phone.fill")
        }
        .labelStyle(.titleAndIcon)
        .scaledFont(size: 12)
        .foregroundStyle(Theme.secondaryInk)
        .frame(maxWidth: .infinity)
        // As far below what's above it as the conversation's end is above the box's bars.
        .padding(.top, 20)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Voice call, \(CallClock.spoken(seconds))"))
    }
}

/// A notice with a plain form for the Simple view: switching views redraws it in the other.
private struct ViewNoticeLine: View {
    let simple: String
    let advanced: String
    @AppStorage(AppPreferences.advancedViewKey) private var showsTools = false

    var body: some View { NoticeLine(text: showsTools ? advanced : simple) }
}

/// One quiet line for a run of tool calls, or what's happening now; click to see each step.
private struct ActivityLine: View {
    let steps: [ToolStep]
    let agentName: String
    var working: WorkingRow.Words? = nil

    var body: some View {
        let now =
            ActivitySummary.current(in: steps).map { WorkingRow.Words(text: $0, since: working?.since) } ?? working
        let failed = steps.contains { $0.state == .failed }
        FoldedRow(
            symbol: now == nil ? ActivitySummary.symbol(for: steps) : nil,
            tint: failed ? Theme.danger : Theme.secondaryInk,
            openByDefault: now != nil
        ) {
            if let now {
                #if os(macOS)
                    WorkingRow(now, drawn: false)
                        .opacity(0)
                        .frame(height: 0)
                        .clipped()
                        .allowsHitTesting(false)
                        .accessibilityHidden(false)
                #else
                    WorkingRow(now)
                #endif
            } else {
                Text(ActivitySummary.line(for: steps, agent: agentName))
            }
        } rows: {
            // While it runs, only the newest steps, so the line grows by a few rows at most.
            let shown = now == nil ? steps[...] : steps.suffix(Self.liveSteps)
            if shown.count < steps.count {
                Text("\(steps.count - shown.count) earlier steps")
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
            }
            ForEach(shown) { step in
                StepRow(step: step)
            }
        }
    }

    private static let liveSteps = 3
}

private struct StepRow: View {
    let step: ToolStep

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(ActivitySummary.verb(for: step.name))
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1)
                .zoomedFrame(width: 52, alignment: .leading)
            Text(step.context.isEmpty ? step.name : step.context)
                .foregroundStyle(Theme.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            switch step.state {
            case .running:
                ProgressView().controlSize(.mini)
            case .failed:
                Text("failed").foregroundStyle(Theme.danger)
            case .done:
                if let detail = step.summary ?? step.duration.map(ActivitySummary.duration) {
                    Text(detail).foregroundStyle(Theme.secondaryInk).lineLimit(1)
                }
            }
        }
        .scaledFont(size: 12.5, design: .monospaced)
    }
}

/// What a Hermes command printed: terminal text, so monospaced and never wrapped (its columns
/// line up); wide output scrolls sideways.
struct CommandOutput: View {
    let text: String

    var body: some View {
        ScrollView(.horizontal) {
            Text(text)
                .scaledFont(size: 12.5, design: .monospaced)
                .foregroundStyle(Theme.ink)
                .fixedSize()
                .messageTextSelection()
                .padding(12)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.selection.opacity(0.6), in: RoundedRectangle(cornerRadius: 12))
    }
}

/// What a transcript does as it's shown: opening the chat reads it, and a card that comes asking
/// is announced. A kept chat (`RecentChats`) is shown again without being built again. Apart from
/// `TranscriptView`, so showing or hiding one doesn't run its body.
private struct WhenShown: ViewModifier {
    let waiting: WaitingCards
    let agentName: String
    let opened: () -> Void
    var left: () -> Void = {}
    @Environment(\.conversationSight) private var sight

    func body(content: Content) -> some View {
        let shown = sight.isShown
        content
            .onAppear { if shown { opened() } }
            .onChange(of: shown) {
                if shown { opened() } else { left() }
            }
            // A card may be out of sight, or VoiceOver elsewhere in the chat.
            .onChange(of: waiting) { old, new in
                if shown, let text = TranscriptAnnouncement.appeared(from: old, to: new, agent: agentName) {
                    TranscriptAnnouncement.post(text)
                }
            }
    }
}

/// The yellow outline a message found in search gets for a moment, 6 pt outside what it marks.
struct FoundHighlight: View {
    let item: Int
    let cornerRadius: CGFloat
    /// Where the jump scrolls to: one place per message.
    var jumpsHere = true

    var body: some View {
        RoundedRectangle(cornerRadius: cornerRadius)
            .fill(Theme.foundFill)
            .strokeBorder(Theme.foundBorder, lineWidth: 2)
            #if os(macOS)
                .background { if jumpsHere { JumpMarker(item: item) } }
            #endif
            .padding(-6)
            .transition(.opacity)
    }
}
