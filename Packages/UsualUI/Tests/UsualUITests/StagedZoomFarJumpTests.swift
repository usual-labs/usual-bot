#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A zoom's held rows (`StagedZoom`) and a far jump's window of its own (`TranscriptWindow.go`)
    /// meet in the same rows: in the demo's Scribe chat, on real views, each row in sight is at the
    /// window's zoom and nothing is drawn over anything else, whichever came first.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct StagedZoomFarJumpTests {
        /// This suite's own catch-up: others running alongside zoom too.
        static let catchUp = ZoomCatchUp()

        /// When this test's demos are made: each window has a demo of its own, and one made later
        /// would date every message later, so a message near midnight then would fall on the next
        /// day and its date line on another row.
        let now = Date.now

        @MainActor @Observable final class State {
            var zoom: DynamicTypeSize = .large
            var jump: MessageJump?
        }

        /// The chat as the thread pane shows it, with Find over it, at the window's zoom.
        private struct Pane: View {
            let thread: ChatThread
            let finder: ChatFinder
            let state: State

            var body: some View {
                TranscriptView(
                    thread: thread, agentName: "Scribe", jump: state.jump ?? finder.jump,
                    jumped: { [finder, state] in
                        state.jump = nil
                        finder.jumpTaken()
                    }
                )
                .chatFinding(
                    finder, chat: "scribe", isRoom: false, items: { [thread] in thread.state.items },
                    hasAll: { true }
                )
                .environment(\.messageTextSize, Theme.scaled(Theme.messageSize, for: state.zoom))
                .dynamicTypeSize(state.zoom)
                .font(Zoom.defaultFont(state.zoom))
                .environment(\.windowZoom, state.zoom)
                .environment(\.zoomCatchUp, StagedZoomFarJumpTests.catchUp)
            }
        }

        /// One window of the chat.
        @MainActor final class Chat {
            let model: AppModel
            let finder = ChatFinder()
            let state = State()
            let window = FocusWindow.make(width: 900, height: 800)

            init(zoom: DynamicTypeSize = .large, now: Date) {
                model = AppModel.demo(now: now)
                state.zoom = zoom
                window.contentView = NSHostingView(
                    rootView: Pane(thread: model.threads["scribe"]!, finder: finder, state: state))
            }

            var items: [TranscriptItem] { model.threads["scribe"]!.state.items }
            var built: Set<Int> { finder.builtRows(in: "scribe") }

            var scroll: TranscriptScrollView? {
                func find(_ view: NSView) -> TranscriptScrollView? {
                    (view as? TranscriptScrollView) ?? view.subviews.lazy.compactMap(find).first
                }
                return window.contentView.flatMap(find)
            }

            var stage: ZoomStage? { scroll?.zoomStage }
            var anchor: RowAnchor? { scroll?.anchor }

            /// A message of yours about 50 items in: about 830 up from the newest.
            var farUp: Int { items[50...].first { if case .user = $0.content { true } else { false } }!.id }

            /// Lays out and lets the main queue run until `done`, however long a busy runner takes
            /// (the suite's time limit ends a hang).
            func wait(
                _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
            ) async throws {
                try await poll(
                    what, sourceLocation: sourceLocation, step: { window.contentView?.layoutSubtreeIfNeeded() },
                    until: done)
            }

            /// Time passing at a hand's pace: the main queue runs, then the window is laid out, as
            /// the app's run loop has them. In the full run each turn of the main queue waits
            /// behind every other suite's, half a second or more, so a step is one turn.
            func pass(_ seconds: Double) async {
                let end = Date().addingTimeInterval(seconds)
                repeat {
                    // sleep-ok: the time between a hand's wheel steps is what's being modelled.
                    try? await Task.sleep(for: .milliseconds(5))
                    window.contentView?.layoutSubtreeIfNeeded()
                } while Date() < end
            }

            /// Lays out and lets the main queue run until a check finds no row's height changed and
            /// nothing let go since the one before: what comparing heights needs, however many
            /// layouts that takes. Between two checks there's always a layout pass (`wait`), so a
            /// release that nothing lays out again (a held row whose body never ran has no signal)
            /// can't keep it waiting.
            func settled(sourceLocation: SourceLocation = #_sourceLocation) async throws {
                var last: (heights: [Int: CGFloat], events: Int)?
                try await wait("the rows to settle", sourceLocation: sourceLocation) {
                    let now = heights
                    let events = anchor?.events ?? []
                    defer { last = (now, events.count) }
                    guard let last else { return false }
                    // The log drops its oldest half as it grows: then count it all as new.
                    let new = events.count >= last.events ? events[last.events...] : events[...]
                    guard !new.contains(where: { if case .released = $0 { true } else { false } }) else { return false }
                    // Rows a spare lot adds meanwhile change nothing already placed.
                    return now.allSatisfy { row, height in last.heights[row].map { abs($0 - height) < 0.5 } ?? true }
                }
            }

            func opened() async throws {
                let newest = try #require(items.last?.id)
                try await wait("the newest") { built.contains(newest) && scroll?.anchor?.frames.isEmpty == false }
            }

            func jump(to item: Int) async throws {
                state.jump = MessageJump(contactID: "scribe", itemID: item)
                try await wait("the jump") { built.contains(item) && state.jump == nil }
                try await settled()
            }

            /// ⌘+ as `Zoom.set` makes it.
            func zoom(to zoom: DynamicTypeSize) {
                state.zoom = zoom
                StagedZoomFarJumpTests.catchUp.zoomed()
                window.contentView?.layoutSubtreeIfNeeded()
            }

            /// The rows placed last, with their heights.
            var heights: [Int: CGFloat] {
                var heights: [Int: CGFloat] = [:]
                for (row, frame) in anchor?.frames ?? [] {
                    if let row { heights[row, default: 0] += frame.height }
                }
                return heights
            }

            /// The rows in sight now.
            var inSight: [Int] {
                guard let anchor else { return [] }
                return anchor.distances(of: heights.keys, sight: nil).filter { $0.screens == 0 }.map(\.row)
            }

            /// The rows held at another zoom than the window's among those placed.
            var heldPlaced: Set<Int> {
                Set(stage?.heldRows.keys.map { $0 } ?? []).intersection(heights.keys)
            }

            /// Nothing placed or drawn over anything else.
            func expectApart(sourceLocation: SourceLocation = #_sourceLocation) {
                let frames = anchor?.frames ?? []
                StagedZoomLayoutTests.expectApart(
                    Dictionary(
                        uniqueKeysWithValues: frames.enumerated().map {
                            ("\($0.element.row ?? -1) #\($0.offset)", $0.element.frame)
                        }), sourceLocation: sourceLocation)
                func texts(_ view: NSView) -> [NSView] {
                    (view is SelectableTextView ? [view] : []) + view.subviews.flatMap(texts)
                }
                let drawn = (window.contentView.map(texts) ?? []).filter { !$0.isHiddenOrHasHiddenAncestor }
                    .map { $0.convert($0.bounds, to: nil) }.filter { $0.width > 0 && $0.height > 0 }
                StagedZoomLayoutTests.expectApart(
                    Dictionary(uniqueKeysWithValues: drawn.enumerated().map { ("text \($0.offset)", $0.element) }),
                    sourceLocation: sourceLocation)
            }

            /// Every row here not held, and also laid out in `fresh`, is as tall as it is there.
            func expectHeights(as fresh: Chat, sourceLocation: SourceLocation = #_sourceLocation) {
                let mine = heights
                let theirs = fresh.heights
                let common = Set(mine.keys).intersection(theirs.keys).subtracting(heldPlaced)
                #expect(common.count >= 5, "\(common.count) rows in common", sourceLocation: sourceLocation)
                for row in common {
                    #expect(
                        abs(mine[row]! - theirs[row]!) < 0.5, "row \(row): \(mine[row]!) here, \(theirs[row]!) fresh",
                        sourceLocation: sourceLocation)
                }
            }

            /// Wheel turns down (or `up`), a few steps and a pause, as a hand does, `check`ing after
            /// each.
            func scrollDown(turns: Int, up: Bool = false, by step: CGFloat = 120, check: () -> Void) async throws {
                let scroll = try #require(scroll)
                for _ in 0..<turns {
                    scroll.startLiveScroll()
                    for _ in 0..<8 {
                        let offset = scroll.viewport.offset + (up ? -step : step)
                        scroll.scroll(toOffset: min(max(offset, 0), scroll.viewport.end))
                        await pass(0.016)
                        check()
                    }
                    scroll.endLiveScroll()
                    await pass(0.25)
                    check()
                }
            }

            func close() { window.contentView = nil }
        }

        /// ⌘+ with a far jump's window up: the rows in sight take the zoom in the frame the press
        /// asked for, nothing overlaps, and the lots scrolling down adds are at the zoom and width
        /// a fresh layout gives them.
        @Test func aZoomInAFarJumpsWindowReachesItsRowsAndTheLotsBelow() async throws {
            let chat = Chat(now: now)
            try await chat.opened()
            let target = chat.farUp
            try await chat.jump(to: target)
            let jumped = chat.built
            chat.zoom(to: .xLarge)
            #expect(!chat.inSight.isEmpty)
            #expect(chat.heldPlaced.isDisjoint(with: chat.inSight), "a row in sight held at the old zoom")
            chat.expectApart()
            let heldBefore = Set(chat.stage?.heldRows.keys.map { $0 } ?? [])
            chat.stage?.builtHeld = []
            try await chat.scrollDown(turns: 6) {
                #expect(chat.heldPlaced.isDisjoint(with: chat.inSight), "a row in sight held at the old zoom")
            }
            let builtHeld = Set(chat.stage?.builtHeld ?? [])
            #expect(builtHeld.isSubset(of: heldBefore), "a row added below built at the old zoom")
            chat.expectApart()
            let added = chat.built.subtracting(jumped)
            #expect(added.count >= 10, "only \(added.count) rows added below")
            // The rows scrolled through, against windows laid out at that zoom from the start
            // around the first and the last of them.
            let last = try #require(chat.items.last { added.contains($0.id) }?.id)
            for item in [target, last] {
                let fresh = Chat(zoom: .xLarge, now: now)
                try await fresh.opened()
                try await fresh.jump(to: item)
                try await chat.settled()
                chat.expectHeights(as: fresh)
                fresh.close()
            }
            chat.close()
        }

        /// A far jump made while rows are held from a zoom: the new window's rows are all at the
        /// window's zoom, and so is the newest page the way back builds afterwards, though both
        /// were held when they were last shown.
        @Test func aFarJumpAndTheWayBackWhileRowsAreHeldAreAtTheZoom() async throws {
            let chat = Chat(now: now)
            try await chat.opened()
            let newest = try #require(chat.items.last?.id)
            // Spare earlier rows built above, further from sight than the zoom lets go at once.
            try await chat.wait("rows a zoom holds") {
                let placed = chat.heights.keys
                return chat.anchor?.distances(of: placed, sight: nil).contains {
                    ($0.screens ?? 0) > ZoomStage.nearSight
                } == true
            }
            chat.zoom(to: .xLarge)
            #expect(chat.stage?.heldCount ?? 0 > 0, "no row held to begin with")
            let wereHeld = Set(chat.stage?.heldRows.keys.map { $0 } ?? [])
            chat.stage?.builtHeld = []
            try await chat.jump(to: chat.farUp)
            #expect(chat.heldPlaced.isEmpty, "rows of the far jump's window held")
            #expect(chat.stage?.builtHeld == [], "rows of the far jump's window built at the old zoom")
            chat.expectApart()
            let fresh = Chat(zoom: .xLarge, now: now)
            try await fresh.opened()
            try await fresh.jump(to: chat.farUp)
            try await chat.settled()
            chat.expectHeights(as: fresh)
            fresh.close()

            // End: back to the newest page.
            chat.stage?.builtHeld = []
            try #require(chat.scroll).scrollToEndOfDocument(nil)
            try await chat.wait("the newest page") { chat.built.contains(newest) && !chat.built.contains(chat.farUp) }
            try await chat.settled()
            #expect(chat.heldPlaced.isEmpty, "rows of the newest page held")
            #expect(chat.stage?.builtHeld == [], "rows of the newest page built at the old zoom")
            chat.expectApart()
            let atEnd = Chat(zoom: .xLarge, now: now)
            try await atEnd.opened()
            try await atEnd.settled()
            try await chat.settled()
            chat.expectHeights(as: atEnd)
            atEnd.close()

            // Up again, through the rows held when the jump was made.
            try await chat.scrollDown(turns: 4, up: true) {
                #expect(chat.heldPlaced.isDisjoint(with: chat.inSight), "a row in sight held at the old zoom")
            }
            // Scrolling up builds no earlier rows (#374), so rows the drop gave back stay gone.
            // Any of them that are built again are at the window's zoom.
            #expect(chat.stage?.builtHeld == [], "rows built again at the old zoom")
            chat.close()
        }

        /// Find's Return to a far match right after ⌘+ lands the match where it lands at that zoom
        /// from the start, and it stays there as the held rows catch up.
        @Test(.focusTurn) func findsReturnRightAfterAZoomLandsOnTheMatch() async throws {
            func found(_ chat: Chat) async throws -> (row: Int, top: CGFloat) {
                chat.finder.open()
                chat.finder.query = "noted for tomorrow"
                chat.finder.queryChanged()
                await chat.finder.searched()
                try #require(!chat.finder.matches.isEmpty)
                chat.finder.step(by: 1)
                let match = chat.finder.matches[chat.finder.current]
                try await chat.wait("the match") { chat.built.contains(match) }
                await chat.pass(0.6)
                let scroll = try #require(chat.scroll)
                let top = try #require(chat.anchor?.top(of: match))
                return (match, top - scroll.viewport.offset)
            }
            let chat = Chat(now: now)
            try await chat.opened()
            chat.zoom(to: .xLarge)
            let zoomed = try await found(chat)
            #expect(chat.inSight.contains(zoomed.row))
            chat.expectApart()
            StagedZoomFarJumpTests.catchUp.catchUp()
            await chat.pass(0.1)
            let after = try #require(chat.anchor?.top(of: zoomed.row)).rounded() - (chat.scroll?.viewport.offset ?? 0)
            #expect(abs(after - zoomed.top) < 1, "the match moved from \(zoomed.top) to \(after)")

            let fresh = Chat(zoom: .xLarge, now: now)
            try await fresh.opened()
            let landed = try await found(fresh)
            #expect(landed.row == zoomed.row)
            #expect(abs(landed.top - zoomed.top) < 1, "landed at \(zoomed.top), \(landed.top) fresh")
            fresh.close()
            chat.close()
        }

        /// Scrolling down a far jump's window with rows held: a let-go (the rows about to come
        /// into sight) and a lot below (rows wanted ready further down) both lay the conversation
        /// out, so the lot waits for the next step rather than share a layout with the let-go.
        @Test func aScrollStepLetsGoOrBuildsALotNotBoth() async throws {
            let chat = Chat(now: now)
            try await chat.opened()
            try await chat.jump(to: chat.farUp)
            let before = chat.built.count
            // The rows below sight, the last built, are held.
            chat.zoom(to: .xLarge)
            #expect(chat.stage?.heldCount ?? 0 > 0, "no row held to begin with")
            let from = chat.anchor?.events.count ?? 0
            // The step that lets rows go asks any lot to wait a moment. Steps of 300 pt until one
            // does: how far the held rows are depends on the rows' heights (#360 changed them).
            let scroll = try #require(chat.scroll)
            scroll.startLiveScroll()
            var letGo = false
            while !letGo, scroll.viewport.offset < scroll.viewport.end {
                let seen = chat.anchor?.events.count ?? 0
                scroll.scroll(toOffset: min(scroll.viewport.offset + 300, scroll.viewport.end))
                letGo = (chat.anchor?.events ?? []).dropFirst(seen).contains {
                    if case .released = $0 { true } else { false }
                }
            }
            #expect(letGo, "no step let a row go")
            #expect(chat.anchor?.events.last.map { if case .released = $0 { true } else { false } } == true)
            #expect(chat.stage?.lotWait() != nil)
            scroll.endLiveScroll()
            await chat.pass(0.1)
            #expect(chat.stage?.lotWait() == nil)
            // Steps long enough that the one coming to the held rows also nears the bottom.
            try await chat.scrollDown(turns: 3, by: 300) {}
            let events = Array((chat.anchor?.events ?? [])[from...])
            #expect(events.contains { if case .released = $0 { true } else { false } }, "nothing let go")
            #expect(chat.built.count > before, "no lot built")
            var rows: Int?
            var released = false
            for event in events {
                switch event {
                case .released: released = true
                case .placed(let count):
                    if released, let rows {
                        #expect(count == rows, "a let-go and a lot in one layout: \(rows) rows to \(count)")
                    }
                    rows = count
                    released = false
                }
            }
            chat.close()
        }
    }
#endif
