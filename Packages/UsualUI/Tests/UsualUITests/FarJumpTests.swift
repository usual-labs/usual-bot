#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// Going to a message far up a long chat (Find's Return, a search result, a quote, a pin)
    /// builds the rows around it, not every row between it and the newest: in the demo's Scribe
    /// chat, 800 rows up, that held the Mac for seconds (December 2026). Counted by the rows Find
    /// knows are built (`FindMark`), which are also the only ones typing in Find goes to.
    @MainActor struct FarJumpTests {
        private let model = AppModel.demo()
        private let finder = ChatFinder()
        private let window = FocusWindow.make(width: 900, height: 800)

        private var thread: ChatThread { model.threads["scribe"]! }
        private var items: [TranscriptItem] { thread.state.items }
        private var built: Set<Int> { finder.builtRows(in: "scribe") }

        private func show(jump: MessageJump? = nil) {
            let view = TranscriptView(thread: thread, agentName: "Scribe", jump: jump)
                .environment(\.chatFinder, finder)
            if let host = window.contentView as? NSHostingView<AnyView> {
                host.rootView = AnyView(view)
            } else {
                window.contentView = NSHostingView(rootView: AnyView(view))
            }
        }

        /// Lays out and lets the main queue run until `done`, for at most `seconds`: a busy runner
        /// takes its time.
        private func settle(for seconds: TimeInterval = 20, until done: () -> Bool) async {
            let end = Date().addingTimeInterval(seconds)
            repeat {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the transcript's own work waits for the main queue (`ScrollTracker.later`).
                try? await Task.sleep(for: .milliseconds(5))
            } while !done() && Date() < end
        }

        private func scrollView(in view: NSView? = nil) -> TranscriptScrollView? {
            guard let view = view ?? window.contentView else { return nil }
            if let scroll = view as? TranscriptScrollView { return scroll }
            return view.subviews.lazy.compactMap { scrollView(in: $0) }.first
        }

        /// A message of yours about 50 items in: about 830 up from the newest.
        private var farUp: Int {
            items[50...].first { if case .user = $0.content { true } else { false } }!.id
        }

        private func jumpFarUp() async throws {
            finder.show("scribe")
            show()
            let newest = try #require(items.last?.id)
            await settle { built.contains(newest) }
            try #require(built.contains(newest))
            show(jump: MessageJump(contactID: "scribe", itemID: farUp))
            await settle { built.contains(farUp) }
            try #require(built.contains(farUp))
        }

        @Test func aJumpFarUpBuildsTheRowsAroundTheMessageOnly() async throws {
            try #require(items.count > 800)
            try await jumpFarUp()
            // The message, a few rows either side of it, and nothing near the newest.
            #expect(built.count <= 2 * TranscriptWindow.around + 1 + TranscriptWindow.page)
            #expect(built.allSatisfy { $0 < farUp + 100 })
        }

        /// Scrolling down from there builds later messages a lot at a time until the newest.
        @Test func scrollingDownFromAJumpReachesTheNewest() async throws {
            try await jumpFarUp()
            let scroll = try #require(scrollView())
            let newest = try #require(items.last?.id)
            scroll.startLiveScroll()
            await settle(for: 120) {
                scroll.scroll(toOffset: scroll.viewport.end)
                return built.contains(newest)
            }
            scroll.endLiveScroll()
            #expect(built.contains(newest))
        }

        /// The way back to the newest (its button, or a message you send) builds their page in
        /// place of the window, not what's between. Sent here: the button isn't reachable from a
        /// test, and both go back the same way (`ConversationScroll.showLatest`).
        @Test func sendingFromAWindowShortOfTheNewestBuildsOnlyTheirPage() async throws {
            try await jumpFarUp()
            thread.state.sendLocally("Back to the newest")
            let newest = try #require(items.last?.id)
            await settle { built.contains(newest) && !built.contains(farUp) }
            #expect(built.contains(newest))
            #expect(!built.contains(farUp))
            #expect(built.count <= TranscriptWindow.first + 3 * TranscriptWindow.page)
        }

    }
#endif
