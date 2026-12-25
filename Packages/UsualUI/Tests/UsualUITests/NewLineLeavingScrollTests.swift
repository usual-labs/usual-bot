#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A kept Mac chat shown again after another chat took its place: the NEW line went while it
    /// was hidden, and the chat is where it was left.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct NewLineLeavingScrollTests {
        private let window = FocusWindow.make(width: 900, height: 700)
        private let sight = ConversationSight(shown: true)

        private struct ChatPane: View {
            let thread: ChatThread
            let finder: ChatFinder
            let sight: ConversationSight

            var body: some View {
                TranscriptView(thread: thread, agentName: "Scribe")
                    .chatFinding(
                        finder, chat: thread.contactID, isRoom: false, items: { [thread] in thread.state.items },
                        hasAll: { true }
                    )
                    .environment(\.conversationSight, sight)
            }
        }

        private func scrollView() -> TranscriptScrollView? {
            func find(_ view: NSView?) -> TranscriptScrollView? {
                guard let view else { return nil }
                if let scroll = view as? TranscriptScrollView { return scroll }
                return view.subviews.lazy.compactMap { find($0) }.first
            }
            return find(window.contentView)
        }

        private func history(_ count: Int) -> [HistoryMessage] {
            (0..<count).map { index in
                HistoryMessage(
                    role: "assistant",
                    text: "Reply \(index). The launch note stays short so the unread lines fill the window.",
                    timestamp: 1_000 + Double(index))
            }
        }

        private func host(_ thread: ChatThread) {
            let finder = ChatFinder()
            window.contentView = NSHostingView(
                rootView: ChatPane(thread: thread, finder: finder, sight: sight))
            window.makeKeyAndOrderFront(nil)
        }

        /// The first message that meets what's in sight, and how far its top sits from the fold.
        private func topVisible(_ scroll: TranscriptScrollView, items: [TranscriptItem]) -> (Int, CGFloat)? {
            let fold = scroll.viewport.offset
            let foot = fold + scroll.viewport.height
            for item in items {
                guard let top = scroll.anchor?.top(of: item.id), let bottom = scroll.anchor?.bottom(of: item.id)
                else { continue }
                if bottom > fold, top < foot { return (item.id, top - fold) }
            }
            return nil
        }

        @Test func aKeptChatScrolledUpKeepsTheTopRowWhenTheLineGoes() async throws {
            sight.show(true)
            let thread = ChatThread.sample(
                "scribe", state: ThreadState(history: history(80), running: false))
            thread.lastViewed = Date(timeIntervalSince1970: 1_010)
            thread.unreadCount = 70
            thread.isVisible = true
            host(thread)
            try await poll("the chat laid out") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                return self.scrollView()?.anchor?.top(of: thread.state.items.last?.id ?? -1) != nil
            }
            guard let line = thread.newLine?.itemID(in: thread.state.items), let scroll = scrollView() else {
                Issue.record("the chat had no NEW line or scroll view")
                return
            }
            try await poll("the NEW line's row") { scroll.anchor?.top(of: line) != nil }

            try await poll("the NEW line above the fold") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                let lineTop = scroll.anchor?.top(of: line) ?? .infinity
                if lineTop < scroll.viewport.offset - 8 { return true }
                scroll.startLiveScroll()
                scroll.scroll(toOffset: min(scroll.viewport.offset + 200, scroll.viewport.end))
                scroll.endLiveScroll()
                return false
            }
            #expect(!scroll.viewport.isNearEnd)
            guard let before = topVisible(scroll, items: thread.state.items) else {
                Issue.record("no row met the fold after scrolling up")
                return
            }
            #expect((scroll.anchor?.top(of: line) ?? .infinity) < scroll.viewport.offset)

            sight.show(false)
            thread.isVisible = false
            try await poll("the line gone while hidden") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                return thread.newLine == nil
            }

            sight.show(true)
            thread.isVisible = true
            _ = thread.opened(again: true)
            try await poll("shown again with a row at the fold") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                return self.sight.shown && thread.newLine == nil
                    && self.scrollView().flatMap { self.topVisible($0, items: thread.state.items) } != nil
            }
            guard let afterScroll = scrollView(), let after = topVisible(afterScroll, items: thread.state.items)
            else {
                Issue.record("no row met the fold after the chat was shown again")
                return
            }
            #expect(thread.newLine == nil)
            #expect(after.0 == before.0)
            #expect(abs(after.1 - before.1) <= 1)
        }

        @Test func aKeptChatAtItsEndStaysAtItsEndWhenTheLineGoes() async throws {
            sight.show(true)
            let thread = ChatThread.sample(
                "scribe", state: ThreadState(history: history(40), running: false))
            thread.lastViewed = Date(timeIntervalSince1970: 1_030)
            thread.unreadCount = 8
            thread.isVisible = true
            host(thread)
            try await poll("the chat laid out") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                return self.scrollView()?.viewport.isNearEnd == true
                    || self.scrollView()?.anchor?.top(of: thread.state.items.last?.id ?? -1) != nil
            }
            guard let scroll = scrollView() else {
                Issue.record("the chat had no scroll view")
                return
            }
            try await poll("at the end") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                if scroll.viewport.isNearEnd { return true }
                scroll.startLiveScroll()
                scroll.scroll(toOffset: scroll.viewport.end)
                scroll.endLiveScroll()
                return false
            }

            sight.show(false)
            thread.isVisible = false
            try await poll("the line gone while hidden") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                return thread.newLine == nil
            }

            sight.show(true)
            thread.isVisible = true
            _ = thread.opened(again: true)
            try await poll("shown again at the end") {
                self.window.contentView?.layoutSubtreeIfNeeded()
                return self.sight.shown && (self.scrollView()?.viewport.isNearEnd ?? false)
            }
            #expect(thread.newLine == nil)
            #expect(scrollView()?.viewport.isNearEnd == true)
        }
    }
#endif
