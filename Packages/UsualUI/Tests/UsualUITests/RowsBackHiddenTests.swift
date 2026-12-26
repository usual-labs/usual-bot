#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A kept chat or room hidden at its end, then shown again after unread replies arrived.
    /// On `main` it opens at the NEW line, with that line's row built and the divider above it.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct RowsBackHiddenTests {
        private let window = FocusWindow.make(width: 900, height: 700)
        private let sight = ConversationSight(shown: true)
        private let built = Built()

        /// Other suites host chats at the same time, and `ChatFinder.heard` is one callback.
        /// Only this pane's finder counts.
        private final class Built: @unchecked Sendable {
            var rows: [Contact.ID: Set<Int>] = [:]
            var finders: [Contact.ID: ObjectIdentifier] = [:]

            func watch(_ finder: ChatFinder, chat: Contact.ID) {
                finders[chat] = ObjectIdentifier(finder)
            }

            /// Added to what other suites hear, never in place of it: they run alongside.
            @MainActor func listen() {
                let earlier = ChatFinder.heard
                ChatFinder.heard = { [self] in
                    earlier?($0, $1, $2, $3)
                    heard($0, $1, $2, $3)
                }
            }

            func heard(_ finder: ChatFinder, _ chat: Contact.ID, _ item: Int, _ shown: Bool) {
                if finders[chat] == nil { finders[chat] = ObjectIdentifier(finder) }
                guard finders[chat] == ObjectIdentifier(finder) else { return }
                if shown { rows[chat, default: []].insert(item) } else { rows[chat]?.remove(item) }
            }
        }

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

        private struct RoomShow: View {
            let contact: Contact
            let room: RoomThread
            let sight: ConversationSight

            var body: some View {
                RoomPane(contact: contact, members: [], room: room, agents: [:])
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

        /// Bounded by the suite's time limit, as every `poll` is (`Poll.swift`).
        private func wait(_ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool)
            async throws
        {
            try await poll(
                what, every: .milliseconds(20), sourceLocation: sourceLocation,
                step: { window.contentView?.layoutSubtreeIfNeeded() }, seen: { seen }, until: done)
        }

        /// The rows each chat has built and where its scroll view is, for a wait that gives up.
        private var seen: String {
            let rows = built.rows.map { "\($0.key): \($0.value.count) built" }.sorted().joined(separator: ", ")
            guard let viewport = scrollView()?.viewport else { return rows + "; no scroll view" }
            return rows + "; at \(viewport.offset) of \(viewport.end)"
        }

        /// A stretch of frames, so a drop can run. Its sleep throws: a cancelled sleep returns at
        /// once, and a stopped test laid out back to back until the pass's end.
        private func pass(_ seconds: Double) async throws {
            let end = Date().addingTimeInterval(seconds)
            repeat {
                window.contentView?.layoutSubtreeIfNeeded()
                // sleep-ok: the pass is a stretch of frames, so a drop can run.
                try await Task.sleep(for: .milliseconds(16))
            } while Date() < end
        }

        private func history(_ count: Int, from start: Int, at base: TimeInterval) -> [HistoryMessage] {
            (0..<count).map { index in
                HistoryMessage(
                    role: "assistant",
                    text: "Reply \(start + index). The launch note stays short so the unread lines fill the window.",
                    timestamp: base + Double(index))
            }
        }

        private func arrive(_ thread: ChatThread, count: Int, from start: Int) {
            for index in 0..<count {
                let text =
                    "Reply \(start + index). The launch note stays short so the unread lines fill the window."
                thread.apply(GatewayEvent(type: "message.start", sessionID: "sample", seq: nil, payload: [:]))
                thread.apply(
                    GatewayEvent(
                        type: "message.complete", sessionID: "sample", seq: nil,
                        payload: ["status": "complete", "text": .string(text)]))
            }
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

        @Test func aHiddenChatShownAgainOpensAtItsNewLine() async throws {
            let finder = ChatFinder()
            built.rows = [:]
            built.finders = [:]
            built.watch(finder, chat: "scribe")
            built.listen()
            let thread = ChatThread.sample(
                "scribe", state: ThreadState(history: history(80, from: 0, at: 1_000), running: false))
            thread.isVisible = true
            window.contentView = NSHostingView(
                rootView: ChatPane(thread: thread, finder: finder, sight: sight))
            window.makeKeyAndOrderFront(nil)
            let newest = try #require(thread.state.items.last?.id)
            try await wait("the newest") { (built.rows["scribe"] ?? []).contains(newest) }
            try await pass(0.8)

            sight.show(false)
            thread.isVisible = false
            try await pass(0.4)

            let before = thread.state.items.count
            arrive(thread, count: 160, from: 80)
            try await pass(1.5)
            #expect(thread.state.items.count >= before + 160)
            #expect(thread.unreadCount >= 160)
            let line = try #require(thread.openingLine?.itemID(in: thread.state.items))

            sight.show(true)
            thread.isVisible = true
            try await wait("the new line") {
                thread.newLine?.itemID(in: thread.state.items) == line && (built.rows["scribe"] ?? []).contains(line)
            }
            try await pass(0.6)

            let rowsBuilt = built.rows["scribe"] ?? []
            let items = thread.state.items
            let start = items.firstIndex { rowsBuilt.contains($0.id) } ?? items.count
            let rows = TranscriptView.rows(of: items, cardsAt: items.count, from: start, showingTools: false)
            let lineRow = TranscriptView.newLineRow(in: rows, items: items, line: line, from: start)
            #expect(rowsBuilt.contains(line), "the NEW line's row is built")
            #expect(lineRow == line, "the opening's spot is the row under the NEW line")
            // The Mac draws the divider above the line's item when that item is built.
            #expect(
                start <= (items.firstIndex { $0.id == line } ?? -1),
                "the divider is drawn above the first unseen message")
            let scroll = try #require(scrollView())
            let top = try #require(scroll.anchor?.top(of: lineRow ?? line))
            #expect(top >= scroll.viewport.offset - 1)
            #expect(top < scroll.viewport.offset + scroll.viewport.height)
        }

        @Test func aHiddenRoomShownAgainOpensAtItsNewLine() async throws {
            built.rows = [:]
            built.finders = [:]
            built.listen()
            let summary = try #require(
                RoomSummary([
                    "room_id": "r1", "name": "Launch room",
                    "members": [
                        ["member_id": "m-scout", "profile": "scout", "handle": "scout", "display_name": "Scout"]
                    ],
                    "authority_gateway_id": "g1", "authority_epoch": 1, "revision": 1, "created_at": 1.0,
                    "updated_at": 2.0, "idempotent": false, "latest_seq": 80,
                ]))
            func event(_ seq: Int, at: Double) -> JSONValue {
                [
                    "room_id": "r1", "seq": .number(Double(seq)), "event_id": .string("e\(seq)"),
                    "kind": "message.member",
                    "actor": ["kind": "member", "id": "m-scout"], "authority_epoch": 1,
                    "payload": [
                        "text": .string(
                            "Room reply \(seq). The launch note stays short so the unread lines fill the window.")
                    ],
                    "created_at": .number(at), "idempotent": false,
                ]
            }
            let base = Date().timeIntervalSince1970 - 10_000
            let room = RoomThread.sample(summary, events: (1...80).map { event($0, at: base + Double($0)) })
            let contact = Contact(
                id: RoomSummary.contactID("r1"), name: "Launch room", kind: .room(memberIDs: ["scout"]))
            room.isVisible = true
            room.opened()
            window.contentView = NSHostingView(
                rootView: RoomShow(contact: contact, room: room, sight: sight))
            window.makeKeyAndOrderFront(nil)
            let newest = try #require(room.state.items.last?.id)
            try await wait("the newest") { (built.rows[contact.id] ?? []).contains(newest) }
            try await pass(0.8)

            sight.show(false)
            room.isVisible = false
            try await pass(0.4)

            let arrived = Date().timeIntervalSince1970 + 1
            room.state.apply((81...240).compactMap { RoomEvent(event($0, at: arrived + Double($0))) })
            room.noteUnread(160)
            try await pass(1.5)
            let line = try #require(room.openingLine?.itemID(in: room.state.items))

            sight.show(true)
            room.isVisible = true
            try await wait("the new line") {
                room.newLine?.itemID(in: room.state.items) == line && (built.rows[contact.id] ?? []).contains(line)
            }
            try await pass(0.6)

            let rowsBuilt = built.rows[contact.id] ?? []
            let items = room.state.items
            let start = items.firstIndex { rowsBuilt.contains($0.id) } ?? items.count
            let lineRow = RoomPane.newLineRow(
                in: items, from: start, showingTools: false, line: line, dropped: true)
            #expect(rowsBuilt.contains(line), "the NEW line's row is built")
            #expect(lineRow == line, "the opening's spot is the row under the NEW line")
            #expect(
                start <= (items.firstIndex { $0.id == line } ?? -1),
                "the divider is drawn above the first unseen message")
        }

        /// A reload with the NEW line far above, the reader at the end: the shown chat keeps its
        /// 150-row window. The NEW line stays above it, and the divider is not drawn over a later
        /// message.
        @Test func aCatchUpAtTheEndGivesBackRowsBelowTheNewLine() async throws {
            let finder = ChatFinder()
            built.rows = [:]
            built.finders = [:]
            built.watch(finder, chat: "scribe")
            built.listen()
            let messages = history(500, from: 0, at: 1_000)
            let thread = ChatThread.sample("scribe", state: ThreadState(history: messages, running: false))
            thread.lastViewed = Date(timeIntervalSince1970: 1_020)
            thread.unreadCount = 480
            thread.isVisible = true
            window.contentView = NSHostingView(
                rootView: ChatPane(thread: thread, finder: finder, sight: sight))
            window.makeKeyAndOrderFront(nil)
            let newest = try #require(thread.state.items.last?.id)
            try await wait("the newest") { (built.rows["scribe"] ?? []).contains(newest) }
            let scroll = try #require(scrollView())
            try await scrollToEnd(scroll)
            thread.replaceTranscript(with: messages)
            try await wait("the reload") { thread.transcriptLoad > 0 && (built.rows["scribe"] ?? []).contains(newest) }
            try await scrollToEnd(scroll)
            try await pass(1.2)

            let rowsBuilt = built.rows["scribe"] ?? []
            let line = thread.newLine?.itemID(in: thread.state.items)
            if let line, !rowsBuilt.contains(line) {
                #expect(
                    rowsBuilt.count <= TranscriptWindow.held + TranscriptWindow.fillLot,
                    "\(rowsBuilt.count) built, line \(String(describing: line)), min \(rowsBuilt.min() ?? -1)")
                let start = thread.state.items.firstIndex { rowsBuilt.contains($0.id) } ?? thread.state.items.count
                let lineAt = thread.state.items.firstIndex { $0.id == line } ?? -1
                #expect(lineAt < start, "the divider is not drawn above another message")
            } else if let line {
                let items = thread.state.items
                let start = items.firstIndex { rowsBuilt.contains($0.id) } ?? items.count
                let rows = TranscriptView.rows(of: items, cardsAt: items.count, from: start, showingTools: false)
                #expect(TranscriptView.newLineRow(in: rows, items: items, line: line, from: start) == line)
            }
        }
    }
#endif
