#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// `ConversationScroll.apply` on a real Mac scroll view: coming back to the end, a short
    /// scroll away and back, a drop then a hard scroll up, and a hand on the scroll during a drop.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct RowsBackWiringTests {
        private let model = AppModel.demo()
        private let finder = ChatFinder()
        private let window = FocusWindow.make(width: 900, height: 700)

        private var thread: ChatThread { model.threads["scribe"]! }
        private var items: [TranscriptItem] { thread.state.items }
        private var built: Set<Int> { finder.builtRows(in: "scribe") }

        private struct Pane: View {
            let thread: ChatThread
            let finder: ChatFinder

            var body: some View {
                TranscriptView(thread: thread, agentName: "Scribe")
                    .chatFinding(
                        finder, chat: "scribe", isRoom: false, items: { [thread] in thread.state.items },
                        hasAll: { true })
            }
        }

        private func show() {
            window.contentView = NSHostingView(rootView: Pane(thread: thread, finder: finder))
        }

        private func scrollView() -> TranscriptScrollView? {
            func find(_ view: NSView?) -> TranscriptScrollView? {
                guard let view else { return nil }
                if let scroll = view as? TranscriptScrollView { return scroll }
                return view.subviews.lazy.compactMap { find($0) }.first
            }
            return find(window.contentView)
        }

        /// What the chat has built and where it's scrolled, for a wait that gives up.
        private var seen: String {
            guard let viewport = scrollView()?.viewport else { return "no scroll view" }
            return "\(built.count) of \(items.count) rows built, from row \(built.min() ?? -1); "
                + "at \(viewport.offset) of \(viewport.end)"
        }

        /// Bounded by the suite's time limit, as every `poll` is (`Poll.swift`).
        private func wait(_ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool)
            async throws
        {
            try await poll(
                what, every: .milliseconds(20), sourceLocation: sourceLocation,
                step: { window.contentView?.layoutSubtreeIfNeeded() }, seen: { seen }, until: done)
        }

        /// A stretch of frames, so the drop and the refill can run. Its sleep throws: a cancelled
        /// sleep returns at once, and a stopped test laid out back to back until the pass's end,
        /// taking the main actor from every other test in the run.
        private func pass(_ seconds: Double) async throws {
            let end = Date().addingTimeInterval(seconds)
            repeat {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the pass is a stretch of frames, so the drop and the refill can run.
                try await Task.sleep(for: .milliseconds(16))
            } while Date() < end
        }

        private func opened() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            // Spare rows come after the chat is drawn.
            try await pass(0.8)
        }

        /// Scrolls up until more than the drop line is built, or the top of what's built is
        /// reached: scrolling builds no rows above since #374.
        private func scrollUp(_ scroll: TranscriptScrollView) async throws {
            try await walk(
                "more than the drop line built, or the top", seen: { seen },
                until: {
                    built.count >= items.count || scroll.viewport.end > scroll.viewport.height * 6
                        || scroll.viewport.offset <= 1
                }
            ) {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: max(scroll.viewport.offset - 400, 0))
                scroll.endLiveScroll()
                try await pass(0.2)
            }
            #expect(built.count > TranscriptWindow.first || scroll.viewport.offset <= 1)
        }

        private func scrollToEnd(_ scroll: TranscriptScrollView) async throws {
            try await walk("the end", seen: { seen }, until: { scroll.viewport.isNearEnd }) {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: min(scroll.viewport.offset + 400, scroll.viewport.end))
                scroll.endLiveScroll()
                try await pass(0.15)
            }
            scroll.startLiveScroll()
            scroll.scroll(toOffset: scroll.viewport.end)
            scroll.endLiveScroll()
            try await pass(0.6)
        }

        @Test func arrivingAtTheEndByScrollingKeepsTheRowsOnScreen() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            try await scrollUp(scroll)
            let newest = try #require(items.last?.id)
            let up = built.count
            try await scrollToEnd(scroll)
            try await wait("the fill") {
                built.count >= min(TranscriptWindow.held, items.count) || built.contains(newest)
            }
            _ = up
            #expect(built.contains(newest))
            #expect(scroll.viewport.isNearEnd)
            // Every row whose frame meets the fold is still built.
            let fold = scroll.viewport.offset
            let anchor = scroll.anchor
            let onScreen = items.map(\.id).filter { id in
                guard let top = anchor?.top(of: id), let bottom = anchor?.bottom(of: id) else { return false }
                return bottom > fold && top < fold + scroll.viewport.height
            }
            #expect(!onScreen.isEmpty)
            #expect(onScreen.allSatisfy { built.contains($0) })
        }

        @Test func scrollingUpSixtyPointsAndBackKeepsTheRowsOnScreen() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            try await scrollUp(scroll)
            try await scrollToEnd(scroll)
            try await pass(0.5)
            let newest = try #require(items.last?.id)
            let before = built
            scroll.startLiveScroll()
            scroll.scroll(toOffset: max(scroll.viewport.end - 60, 0))
            scroll.endLiveScroll()
            try await pass(0.3)
            try await scrollToEnd(scroll)
            #expect(built.contains(newest))
            let fold = scroll.viewport.offset
            let anchor = scroll.anchor
            let still = before.filter { id in
                guard let top = anchor?.top(of: id), let bottom = anchor?.bottom(of: id) else { return false }
                return bottom > fold && top < fold + scroll.viewport.height
            }
            #expect(still.allSatisfy { built.contains($0) })
        }

        @Test func afterADropAHardScrollUpStillReachesTheFirstMessage() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            try await scrollUp(scroll)
            try await scrollToEnd(scroll)
            try await pass(0.5)
            // Find marks only the rows Simple view shows. The first of those is the first message.
            let showsTools = UserDefaults.standard.bool(forKey: AppPreferences.advancedViewKey)
            let first = try #require(items.first { !$0.isHidden(showingTools: showsTools, keeping: []) }?.id)
            try await walk("the top of the window", seen: { seen }, until: { scroll.viewport.offset <= 1 }) {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: max(scroll.viewport.offset - 900, 0))
                scroll.endLiveScroll()
                try await pass(0.08)
            }
            // Scrolling no longer builds older rows: the chat's first message stays above the window.
            #expect(!built.contains(first) || items.count <= TranscriptWindow.held)
            #expect(scroll.viewport.offset <= 1)
        }

        @Test func aHandOnTheScrollDuringADropDropsNothing() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            try await scrollUp(scroll)
            try await scrollToEnd(scroll)
            // Hold the scroll as a drop would be asked for.
            scroll.startLiveScroll()
            let held = built
            try await pass(0.8)
            #expect(built == held)
            scroll.endLiveScroll()
            try await pass(0.4)
        }
    }
#endif
