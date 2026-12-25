#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// `ConversationScroll.apply` on a real Mac scroll view: coming back to the end, a short
    /// scroll away and back, a drop then a hard scroll up, and a hand on the scroll during a drop.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(4))) struct RowsBackWiringTests {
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
            ChatFinder.heard = { _, _, _, _ in }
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

        private func wait(_ what: String, until done: () -> Bool) async throws {
            let end = Date().addingTimeInterval(8)
            while Date() < end {
                window.contentView?.layoutSubtreeIfNeeded()
                if done() { return }
                // sleep-ok: the poll; the hosted chat lays out on the main queue between checks.
                try await Task.sleep(for: .milliseconds(20))
            }
            Issue.record("timed out waiting for \(what)")
        }

        private func pass(_ seconds: Double) async {
            let end = Date().addingTimeInterval(seconds)
            while Date() < end {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the pass is a stretch of frames, so the drop and the refill can run.
                try? await Task.sleep(for: .milliseconds(16))
            }
        }

        private func opened() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            // Spare rows come after the chat is drawn.
            await pass(0.8)
        }

        /// Scrolls up until more than the drop line is built, or the top is reached.
        private func scrollUp(_ scroll: TranscriptScrollView) async throws {
            for _ in 0..<80 where built.count < items.count {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: max(scroll.viewport.offset - 400, 0))
                scroll.endLiveScroll()
                await pass(0.2)
                if scroll.viewport.end > scroll.viewport.height * 6 { break }
            }
            #expect(built.count > TranscriptWindow.first)
        }

        private func scrollToEnd(_ scroll: TranscriptScrollView) async {
            for _ in 0..<80 where !scroll.viewport.isNearEnd {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: min(scroll.viewport.offset + 400, scroll.viewport.end))
                scroll.endLiveScroll()
                await pass(0.15)
            }
            scroll.startLiveScroll()
            scroll.scroll(toOffset: scroll.viewport.end)
            scroll.endLiveScroll()
            await pass(0.6)
        }

        @Test func arrivingAtTheEndByScrollingKeepsTheRowsOnScreen() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            try await scrollUp(scroll)
            let newest = try #require(items.last?.id)
            let up = built.count
            await scrollToEnd(scroll)
            try await wait("the drop") { built.count < up || built.count <= TranscriptWindow.first + 40 }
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
            await scrollToEnd(scroll)
            await pass(0.5)
            let newest = try #require(items.last?.id)
            let before = built
            scroll.startLiveScroll()
            scroll.scroll(toOffset: max(scroll.viewport.end - 60, 0))
            scroll.endLiveScroll()
            await pass(0.3)
            await scrollToEnd(scroll)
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
            await scrollToEnd(scroll)
            await pass(0.5)
            // Find marks only the rows Simple view shows. The first of those is the first message.
            let showsTools = UserDefaults.standard.bool(forKey: AppPreferences.advancedViewKey)
            let first = try #require(items.first { !$0.isHidden(showingTools: showsTools, keeping: []) }?.id)
            for _ in 0..<400 where !built.contains(first) {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: max(scroll.viewport.offset - 900, 0))
                scroll.endLiveScroll()
                await pass(0.08)
            }
            #expect(built.contains(first))
        }

        @Test func aHandOnTheScrollDuringADropDropsNothing() async throws {
            try await opened()
            let scroll = try #require(scrollView())
            try await scrollUp(scroll)
            await scrollToEnd(scroll)
            // Hold the scroll as a drop would be asked for.
            scroll.startLiveScroll()
            let held = built
            await pass(0.8)
            #expect(built == held)
            scroll.endLiveScroll()
            await pass(0.4)
        }
    }
#endif
