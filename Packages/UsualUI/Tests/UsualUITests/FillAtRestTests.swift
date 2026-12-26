#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// At rest at the bottom a long chat keeps its opening page. The bound is what v0.13.4 kept
    /// (Find's built rows, demo Scribe), plus a few. Nothing fills in past the opening page, and
    /// after a press of Load earlier messages and a return to the bottom the count falls back.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct FillAtRestTests {
        /// v0.13.4, demo Scribe after scrolling up and back to the newest: 24 rows Find had built.
        /// At rest the same chat kept 16. The bound is the larger of those.
        static let bound = 24

        private let model = AppModel.demo(longConversations: true)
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
                        hasAll: { true }
                    )
                    .environment(\.accessibilityEnabled, true)
            }
        }

        private func show() {
            window.contentView = NSHostingView(rootView: Pane(thread: thread, finder: finder))
            window.makeKeyAndOrderFront(nil)
        }

        private func scrollView() -> TranscriptScrollView? {
            func find(_ view: NSView?) -> TranscriptScrollView? {
                guard let view else { return nil }
                if let scroll = view as? TranscriptScrollView { return scroll }
                return view.subviews.lazy.compactMap { find($0) }.first
            }
            return find(window.contentView)
        }

        private var seen: String {
            guard let viewport = scrollView()?.viewport else { return "no scroll view" }
            return "\(built.count) of \(items.count) built; at \(viewport.offset) of \(viewport.end)"
        }

        private func wait(_ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool)
            async throws
        {
            try await poll(
                what, every: .milliseconds(20), sourceLocation: sourceLocation,
                step: { window.contentView?.layoutSubtreeIfNeeded() }, seen: { seen }, until: done)
        }

        private func pass(_ seconds: Double) async throws {
            let end = Date().addingTimeInterval(seconds)
            repeat {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the pass is a stretch of frames, so a fill lot could land if it ran.
                try await Task.sleep(for: .milliseconds(16))
            } while Date() < end
        }

        /// A long demo chat can open at its NEW line. Scroll to the newest, then wait long enough
        /// that a fill toward 150, in lots of 4 after 300 ms still, would have moved.
        private func settledAtTheBottom() async throws {
            let scroll = try #require(scrollView())
            if !scroll.viewport.isNearEnd {
                try await walk("the end", seen: { seen }, until: { scroll.viewport.isNearEnd }) {
                    scroll.startLiveScroll()
                    scroll.scroll(toOffset: min(scroll.viewport.offset + 900, scroll.viewport.end))
                    scroll.endLiveScroll()
                    try await pass(0.05)
                }
            }
            try await pass(2.5)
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

        @Test func aChatAtRestAtTheBottomStaysUnderTheBound() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            try await settledAtTheBottom()
            #expect(
                built.count <= Self.bound,
                "a chat at rest built \(built.count) rows, over \(Self.bound)")
        }

        @Test func afterEarlierRowsTheChatGivesThemBackAtTheBottom() async throws {
            show()
            let newest = try #require(items.last?.id)
            try await wait("the newest") { built.contains(newest) }
            try await settledAtTheBottom()
            let scroll = try #require(scrollView())
            try await walk(
                "the top of the window", seen: { seen },
                until: {
                    scroll.viewport.offset <= 1 || scroll.viewport.end <= 40
                }
            ) {
                scroll.startLiveScroll()
                scroll.scroll(toOffset: max(scroll.viewport.offset - 900, 0))
                scroll.endLiveScroll()
                try await pass(0.08)
            }
            let button = try #require(labelled("Load earlier messages"), "no Load earlier messages button")
            let before = built.count
            #expect(button.accessibilityPerformPress?() == true)
            try await wait("rows from the press") { built.count > before }
            #expect(
                built.count >= before + TranscriptWindow.press / 2,
                "a press built \(built.count) rows from \(before)")
            scroll.startLiveScroll()
            scroll.scroll(toOffset: scroll.viewport.end)
            scroll.endLiveScroll()
            // The drop waits for the arrival spring.
            try await pass(1)
            try await settledAtTheBottom()
            #expect(
                built.count <= Self.bound,
                "back at the bottom the chat kept \(built.count) rows, over \(Self.bound)")
        }

        /// A room settles the same way: the opening page, not a fill toward every kept item.
        @Test func aRoomAtRestAtTheBottomStaysUnderTheBound() async throws {
            let contact = try #require(model.sidebarContacts.first { $0.name == "Launch crew" })
            let room = try #require(model.room(for: contact))
            let items = room.state.items
            try #require(items.count > 100)
            let counts = RowCounts()
            counts.watch(contact.id)
            let earlier = ChatFinder.heard
            ChatFinder.heard = { finder, chat, item, shown in
                earlier?(finder, chat, item, shown)
                counts.heard(finder, chat, item, shown)
            }
            window.contentView = NSHostingView(
                rootView: RoomPane(contact: contact, members: [], room: room, agents: [:]))
            window.makeKeyAndOrderFront(nil)
            let newest = try #require(items.last?.id)
            let built = { counts.rows(of: contact.id) }
            try await wait("the newest") { built().contains(newest) }
            let scroll = try #require(scrollView())
            if !scroll.viewport.isNearEnd {
                try await walk(
                    "the room's end", seen: { "\(built().count) built" }, until: { scroll.viewport.isNearEnd }
                ) {
                    scroll.startLiveScroll()
                    scroll.scroll(toOffset: min(scroll.viewport.offset + 900, scroll.viewport.end))
                    scroll.endLiveScroll()
                    try await pass(0.05)
                }
            }
            try await pass(2.5)
            #expect(
                built().count <= Self.bound,
                "a room at rest built \(built().count) rows, over \(Self.bound)")
        }

        @MainActor final class RowCounts {
            private var built: [ObjectIdentifier: [Int: Int]] = [:]
            private var finders: [Contact.ID: ObjectIdentifier] = [:]
            private var watched: Set<Contact.ID> = []

            func watch(_ chat: Contact.ID) { watched.insert(chat) }

            func heard(_ finder: ChatFinder, _ chat: Contact.ID, _ item: Int, _ shown: Bool) {
                let pane = ObjectIdentifier(finder)
                if finders[chat] == nil, watched.contains(chat) { finders[chat] = pane }
                guard finders[chat] == pane else { return }
                built[pane, default: [:]][item, default: 0] += shown ? 1 : -1
            }

            func rows(of chat: Contact.ID) -> Set<Int> {
                guard let pane = finders[chat] else { return [] }
                return Set((built[pane] ?? [:]).filter { $0.value > 0 }.keys)
            }
        }
    }
#endif
