#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A chat at its end gives rows back on the first update in which nothing else changes the
    /// transcript: never one the rows' arrival spring is drawing, and always one at last. The
    /// spring's time is a hand-turned clock, so no check here depends on how fast the Mac is.
    /// What's drawn mid-animation isn't in reach of a test: these read the laid-out rows and the
    /// scroll view's applied offset, and the motion itself is for the screen.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct RowsBackRestTests {
        private let window = FocusWindow.make(width: 900, height: 600)
        private let clock = HandClock()
        private let sight = ConversationSight(shown: true)
        private let catchUp = ZoomCatchUp()
        private let thread = ChatThread.sample(
            "scribe", state: ThreadState(history: Self.history(240), running: false))
        private var hosting: NSHostingView<Pane>?

        /// The spring's time, turned only by the test. Counts what's waiting on it.
        @MainActor final class HandClock: RowsBackClock {
            private var time: TimeInterval = 1_000
            private var sleepers: [Int: (until: TimeInterval, wake: CheckedContinuation<Void, Never>)] = [:]
            private var next = 0
            /// Sleeps not yet woken or cancelled: what a drop has scheduled.
            var pending: Int { sleepers.count }
            override var now: TimeInterval { time }

            override func sleep(_ seconds: TimeInterval) async {
                let id = next
                next += 1
                let until = time + seconds
                await withTaskCancellationHandler {
                    await withCheckedContinuation { sleepers[id] = (until, $0) }
                } onCancel: {
                    Task { @MainActor in self.wake(id) }
                }
            }

            func advance(_ seconds: TimeInterval) {
                time += seconds
                for (id, sleeper) in sleepers where sleeper.until <= time { wake(id) }
            }

            private func wake(_ id: Int) { sleepers.removeValue(forKey: id)?.wake.resume() }
        }

        struct Pane: View {
            let thread: ChatThread
            let clock: RowsBackClock
            let sight: ConversationSight
            let catchUp: ZoomCatchUp
            var zoom: DynamicTypeSize = .large

            var body: some View {
                TranscriptView(thread: thread, agentName: "Scribe")
                    .environment(\.rowsBackClock, clock)
                    .environment(\.conversationSight, sight)
                    .environment(\.zoomCatchUp, catchUp)
                    .environment(\.windowZoom, zoom)
                    .environment(\.accessibilityEnabled, true)
                    .dynamicTypeSize(zoom)
            }
        }

        private static func history(_ count: Int) -> [HistoryMessage] {
            (0..<count).map { index in
                HistoryMessage(
                    role: index.isMultiple(of: 2) ? "user" : "assistant",
                    text: "Message \(index). The launch note stays short so many fill the window.",
                    timestamp: 1_000 + Double(index))
            }
        }

        // MARK: - Driving the chat

        private mutating func open(zoom: DynamicTypeSize = .large) async throws -> TranscriptScrollView {
            UserDefaults.standard.set(false, forKey: AppView.advancedKey)
            thread.isVisible = true
            let hosting = NSHostingView(
                rootView: Pane(thread: thread, clock: clock, sight: sight, catchUp: catchUp, zoom: zoom))
            self.hosting = hosting
            window.contentView = hosting
            window.setFrameOrigin(NSPoint(x: -10_000, y: -10_000))
            window.orderFrontRegardless()
            let newest = try #require(thread.state.items.last?.id)
            try await wait("the newest") { scrollView()?.anchor?.top(of: newest) != nil }
            return try #require(scrollView())
        }

        private func scrollView() -> TranscriptScrollView? {
            func find(_ view: NSView?) -> TranscriptScrollView? {
                guard let view else { return nil }
                if let scroll = view as? TranscriptScrollView { return scroll }
                return view.subviews.lazy.compactMap { find($0) }.first
            }
            return find(window.contentView)
        }

        /// Until `done`, letting the main queue run between layouts. Only how long the Mac takes
        /// varies; what happens doesn't, as the spring's time moves only with `clock`. Bounded by
        /// the suite's time limit, as every `poll` is (`Poll.swift`).
        private func wait(_ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool)
            async throws
        {
            try await poll(
                what, every: .milliseconds(15), sourceLocation: sourceLocation,
                step: { window.contentView?.layoutSubtreeIfNeeded() }, seen: { seen }, until: done)
        }

        /// What the chat has built and where it's scrolled, for a wait that gives up.
        private var seen: String {
            guard let scroll = scrollView() else { return "no scroll view" }
            return "\(built(scroll)) rows built, at \(scroll.viewport.offset) of \(scroll.viewport.end), "
                + "\(clock.pending) wakes waiting"
        }

        /// A few turns of the main queue, each after a layout: whatever is queued runs. Its sleep
        /// throws: a cancelled sleep returns at once, and a stopped test would lay out back to back.
        private func turns(_ count: Int = 6, each: () -> Void = {}) async throws {
            for _ in 0..<count {
                window.contentView?.layoutSubtreeIfNeeded()
                each()
                // sleep-ok: lets queued main-queue work run; the clock, not this, times the drop.
                try await Task.sleep(for: .milliseconds(15))
            }
        }

        private func built(_ scroll: TranscriptScrollView) -> Int { scroll.anchor?.placedRows().count ?? 0 }

        /// Nothing built lies wholly above the kept screens.
        private func atBound(_ scroll: TranscriptScrollView) -> Bool {
            guard let rows = scroll.anchor?.placedRows(), !rows.isEmpty else { return false }
            return RowsBack.firstKept(
                rows: rows, fold: scroll.viewport.offset, screen: scroll.viewport.height,
                screens: RowsBack.kept(reach: 3)) == nil
        }

        /// Rows in sight, each with its top and bottom where the scroll view shows them.
        private func onScreen(_ scroll: TranscriptScrollView) -> [Int: (top: CGFloat, bottom: CGFloat)] {
            let shown = scroll.contentView.bounds
            var rows: [Int: (top: CGFloat, bottom: CGFloat)] = [:]
            guard let anchor = scroll.anchor else { return rows }
            for row in anchor.placedRows() {
                guard let top = anchor.top(of: row.id), let bottom = anchor.bottom(of: row.id) else { continue }
                if bottom > shown.minY, top < shown.maxY { rows[row.id] = (top - shown.minY, bottom - shown.minY) }
            }
            return rows
        }

        private func overlaps(_ rows: [Int: (top: CGFloat, bottom: CGFloat)]) -> [String] {
            let order = rows.sorted { $0.value.top < $1.value.top }
            return zip(order, order.dropFirst()).compactMap { upper, lower in
                upper.value.bottom > lower.value.top + 0.5 ? "row \(upper.key) over row \(lower.key)" : nil
            }
        }

        private func moves(
            _ before: [Int: (top: CGFloat, bottom: CGFloat)], _ after: [Int: (top: CGFloat, bottom: CGFloat)]
        ) -> [String] {
            before.compactMap { id, was in
                guard let now = after[id], abs(now.top - was.top) > 0.5 else { return nil }
                return "row \(id) \(Int(was.top)) → \(Int(now.top))"
            }
        }

        /// Up, then Load earlier messages until more than the drop screens are built (scrolling
        /// builds no rows above since #374), then back to the end. The clock stands still, so
        /// the drop waits.
        private func scrollUpAndBack(_ scroll: TranscriptScrollView) async throws {
            let first = thread.state.items.first?.id
            try await walk(
                "seven screens built, or the first message", seen: { seen },
                until: {
                    scroll.viewport.end >= scroll.viewport.height * 7
                        || first.map { scroll.anchor?.top(of: $0) != nil } ?? true
                }
            ) {
                if scroll.viewport.offset > 1 {
                    scroll.startLiveScroll()
                    scroll.scroll(toOffset: max(scroll.viewport.offset - 500, 0))
                    scroll.endLiveScroll()
                    try await turns(3)
                } else {
                    let button = try #require(labelled("Load earlier messages"), "no Load earlier messages button")
                    #expect(button.accessibilityPerformPress?() == true)
                    try await turns(3)
                }
            }
            try await walk("the end", seen: { seen }, until: { scroll.viewport.isNearEnd }) {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: min(scroll.viewport.offset + 600, scroll.viewport.end))
                scroll.endLiveScroll()
                try await turns(2)
            }
            scroll.startLiveScroll()
            scroll.scroll(toOffset: scroll.viewport.end)
            scroll.endLiveScroll()
            try await turns()
        }

        /// The spring ends: the drop runs, rows come down to the bound, and nothing is left
        /// scheduled.
        private func springEnds(_ scroll: TranscriptScrollView, _ what: String) async throws {
            try await springEnds(scroll, until: { atBound(scroll) }, what)
            #expect(atBound(scroll), "built rows over the bound \(what): \(built(scroll)) built, \(scroll.viewport)")
        }

        /// The spring ends: the drop runs until `done`, and nothing is left scheduled.
        private func springEnds(_ scroll: TranscriptScrollView, until done: () -> Bool, _ what: String) async throws {
            clock.advance(RowsBack.spring)
            try await wait("rows given back \(what)") { done() && clock.pending == 0 }
            try await turns()
            #expect(clock.pending == 0, "something still scheduled \(what)")
        }

        /// Opened, scrolled up and back, given back to the bound.
        private mutating func atRestAtTheEnd() async throws -> TranscriptScrollView {
            let scroll = try await open()
            try await scrollUpAndBack(scroll)
            try await springEnds(scroll, "at the end")
            return scroll
        }

        private func reply(_ text: String, lines: Int) {
            thread.state.sendLocally(text)
            thread.apply(GatewayEvent(type: "message.start", sessionID: "sample", seq: nil, payload: [:]))
            for line in 0..<lines {
                thread.apply(
                    GatewayEvent(
                        type: "message.delta", sessionID: "sample", seq: nil,
                        payload: ["text": .string("Line \(line) of the reply, long enough to wrap once or twice.\n\n")])
                )
            }
        }

        /// The Bot writes on its own: no message of yours, which would take the chat to its end.
        private func arrive(lines: Int) {
            thread.apply(GatewayEvent(type: "message.start", sessionID: "sample", seq: nil, payload: [:]))
            for line in 0..<lines {
                thread.apply(
                    GatewayEvent(
                        type: "message.delta", sessionID: "sample", seq: nil,
                        payload: ["text": .string("Line \(line) of the news, long enough to wrap once or twice.\n\n")]))
            }
            complete()
        }

        private func complete() {
            thread.apply(
                GatewayEvent(
                    type: "message.complete", sessionID: "sample", seq: nil, payload: ["status": "complete"]))
        }

        // MARK: - The tests

        @Test mutating func idleAtTheEndGivesRowsBack() async throws {
            let scroll = try await open()
            try await scrollUpAndBack(scroll)
            let up = built(scroll)
            // Held clock: the drop waits for the spring the opening started.
            try await turns()
            #expect(built(scroll) == up)
            try await springEnds(scroll, "idle at the end")
            #expect(built(scroll) < up)
        }

        /// The reply ends in one update, as with no drop at all: the rows above are where the
        /// completion puts them on every later turn until the spring ends, and none overlaps.
        /// Then the drop runs and nothing in sight moves.
        @Test mutating func aFinishingReplyLandsThenGivesRowsBackWithoutAMove() async throws {
            let scroll = try await atRestAtTheEnd()
            reply("Please check the logs again.", lines: 40)
            try await turns()
            clock.advance(RowsBack.spring)
            try await wait("the streamed reply laid out") { scroll.viewport.isNearEnd && clock.pending == 0 }

            let rows = built(scroll)
            complete()
            var passes: [[Int: (top: CGFloat, bottom: CGFloat)]] = []
            try await turns(10) { passes.append(onScreen(scroll)) }
            #expect(built(scroll) >= rows, "rows were given back in the completion's spring")
            #expect(clock.pending == 1, "the drop waits for one wake, at the spring's end")
            let landed = try #require(passes.last)
            for (index, pass) in passes.enumerated().dropFirst() {
                #expect(moves(pass, landed).isEmpty, "turn \(index) after the completion: \(moves(pass, landed))")
            }
            for (index, pass) in passes.enumerated() {
                #expect(overlaps(pass).isEmpty, "turn \(index): \(overlaps(pass))")
            }

            try await springEnds(scroll, "after the reply")
            #expect(built(scroll) < rows)
            #expect(moves(landed, onScreen(scroll)).isEmpty, "the drop moved rows in sight")
        }

        /// A chat at its end that grows is drawn from the top of its hosting view in every layout.
        /// The hosting view takes the new height a pass after the rows: in between, centred in it,
        /// the rows were put half the growth higher, and a pass the arrival spring drew moved
        /// them there and back, over the NEW line.
        @Test mutating func aGrowingChatIsAlwaysDrawnFromTheTop() async throws {
            let scroll = try await atRestAtTheEnd()
            let anchor = try #require(scroll.anchor)
            _ = anchor.takeHighestOrigin()
            reply("Please check the logs again.", lines: 6)
            try await turns()
            complete()
            try await turns(10)
            let highest = try #require(anchor.takeHighestOrigin())
            #expect(highest >= 0, "the rows were placed \(-highest) pt above the hosting view's top")
        }

        /// A long turn: each message it finishes is a row of its own, and rows above go after
        /// each one's spring, with the reply still running. The message still streaming isn't
        /// a row of the transcript's yet, so one long message keeps what's above until it ends.
        @Test mutating func aLongTurnGivesRowsBackWhileItRuns() async throws {
            let scroll = try await atRestAtTheEnd()
            reply("Work through all of it.", lines: 4)
            for round in 0..<8 {
                for line in 0..<12 {
                    thread.apply(
                        GatewayEvent(
                            type: "message.delta", sessionID: "sample", seq: nil,
                            payload: ["text": .string("Step \(round), line \(line), wrapping once or twice.\n\n")]))
                }
                thread.apply(
                    GatewayEvent(
                        type: "message.interim", sessionID: "sample", seq: nil,
                        payload: ["already_streamed": true]))
                try await turns(2)
            }
            try await turns()
            #expect(!atBound(scroll), "a drop is due")
            clock.advance(RowsBack.spring)
            try await wait("rows given back mid-turn") { atBound(scroll) && clock.pending == 0 }
            #expect(thread.state.isRunning)
            complete()
            try await turns()
            try await springEnds(scroll, "after the long turn")
        }

        /// After a step, rows more than `ZoomCatchUp.reach` screens from sight stay at the earlier
        /// zoom while the reader follows the end; the rows a drop gives back are among them.
        @Test mutating func aZoomLeftInPlaceStillGivesRowsBack() async throws {
            let scroll = try await atRestAtTheEnd()
            hosting?.rootView = Pane(thread: thread, clock: clock, sight: sight, catchUp: catchUp, zoom: .xLarge)
            try await turns()
            catchUp.catchUp()
            try await turns()
            #expect((scroll.zoomStage?.heldCount ?? 0) > 0, "rows far above stay at the earlier zoom")
            arrive(lines: 40)
            try await turns()
            #expect(!atBound(scroll), "a drop is due")
            try await springEnds(scroll, "after a zoom step")
        }

        @Test mutating func aResizeGivesRowsBack() async throws {
            let scroll = try await atRestAtTheEnd()
            let before = built(scroll)
            // The spring is over: the resize's own drop needn't wait.
            window.setContentSize(NSSize(width: 900, height: 380))
            try await springEnds(scroll, "after a resize")
            #expect(built(scroll) < before, "the resize gave nothing back")
        }

        @Test mutating func aSentMessageGivesRowsBackAfterItsSpring() async throws {
            let scroll = try await atRestAtTheEnd()
            reply("A long one, please.", lines: 30)
            complete()
            try await turns()
            #expect(!atBound(scroll), "rows were given back in the reply's spring")
            #expect(clock.pending == 1, "the drop waits for one wake, at the spring's end")
            try await springEnds(scroll, "after a send")
        }

        /// A card arrives while a drop waits: the card's own spring is waited out too.
        @Test mutating func aCardGivesRowsBackAfterItsSpring() async throws {
            let scroll = try await atRestAtTheEnd()
            reply("A long one, please.", lines: 30)
            complete()
            try await turns()
            clock.advance(RowsBack.spring / 2)
            thread.receive(
                ApprovalPrompt(
                    id: "card-1", sessionID: "sample", command: "ls", description: "", choices: [.once, .deny]))
            try await turns()
            clock.advance(RowsBack.spring / 2 + 0.01)
            try await turns()
            #expect(!atBound(scroll), "rows were given back while the card's spring drew")
            #expect(clock.pending == 1)
            try await springEnds(scroll, "after a card")
        }

        @Test mutating func aChatShownAgainGivesRowsBack() async throws {
            let scroll = try await atRestAtTheEnd()
            reply("A long one, please.", lines: 30)
            complete()
            try await turns()
            #expect(!atBound(scroll), "a drop is due")
            sight.show(false)
            thread.isVisible = false
            // Hidden at its end, it gives rows back as it hides, whatever the spring.
            try await wait("rows given back as it hid") { atBound(scroll) && clock.pending == 0 }
            sight.show(true)
            thread.isVisible = true
            try await turns()
            try await springEnds(scroll, "shown again")
        }

        /// Words selected in a row far above the end keep that row, and the rows below it, which
        /// the window can't leave out; the rows above it still go. Cleared, the rest go too.
        @Test mutating func aSelectionKeepsItsRowAndTheRowsAboveStillGo() async throws {
            let scroll = try await open()
            try await scrollUpAndBack(scroll)
            let rows = try #require(scroll.anchor?.placedRows())
            let kept = try #require(
                RowsBack.firstKept(
                    rows: rows, fold: scroll.viewport.offset, screen: scroll.viewport.height,
                    screens: RowsBack.kept(reach: 3)))
            let keptAt = try #require(rows.firstIndex { $0.id == kept })
            try #require(keptAt >= 4, "too few rows above the keep line: \(keptAt)")
            let held = rows[keptAt / 2].id
            let text = try #require(textView(in: held, scroll), "no text view in row \(held)")
            text.setSelectedRange(NSRange(location: 0, length: 7))

            try await springEnds(scroll, until: { built(scroll) == rows.count - keptAt / 2 }, "with words selected")
            #expect(scroll.anchor?.placedRows().first?.id == held, "the row with the selection was given back")
            #expect(text.window != nil && text.selectedRange().length == 7, "the selection went")

            text.setSelectedRange(NSRange(location: 0, length: 0))
            try await wait("rows given back once the selection is cleared") { atBound(scroll) && clock.pending == 0 }
            #expect(built(scroll) == rows.count - keptAt)
        }

        private func labelled(_ label: String) -> AnyObject? {
            func walk(_ element: Any) -> AnyObject? {
                let object = element as AnyObject
                let name = object.accessibilityLabel?() ?? ""
                if name == label { return object }
                for child in object.accessibilityChildren?() ?? [] {
                    if let found = walk(child) { return found }
                }
                return nil
            }
            guard let host = window.contentView else { return nil }
            return walk(host)
        }

        /// The message text view laid out within `row`.
        private func textView(in row: Int, _ scroll: TranscriptScrollView) -> NSTextView? {
            guard let document = scroll.documentView, let anchor = scroll.anchor, let top = anchor.top(of: row),
                let bottom = anchor.bottom(of: row)
            else { return nil }
            func find(_ view: NSView) -> [SelectableTextView] {
                ((view as? SelectableTextView).map { [$0] } ?? []) + view.subviews.flatMap(find)
            }
            return find(document).first { text in
                let middle = text.convert(text.bounds, to: document).midY - document.bounds.minY
                return top <= middle && middle < bottom
            }
        }

        @Test mutating func scrolledUpNothingIsScheduled() async throws {
            let scroll = try await atRestAtTheEnd()
            scroll.startLiveScroll()
            scroll.scroll(toOffset: max(scroll.viewport.offset - 900, 0))
            scroll.endLiveScroll()
            try await turns()
            let held = built(scroll)
            arrive(lines: 40)
            try await turns()
            #expect(clock.pending == 0, "a drop that isn't due scheduled a wake")
            clock.advance(RowsBack.spring)
            try await turns()
            #expect(built(scroll) >= held)
            #expect(clock.pending == 0)
        }
    }
#endif
