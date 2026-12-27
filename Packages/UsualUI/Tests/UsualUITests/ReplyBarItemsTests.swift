#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The hover bar under a reply on the Mac: React, Reply, Copy, Read Aloud, "…", then the time,
    /// in the room the reply keeps under it, and the "…" menu without Copy and Read Aloud.
    @MainActor struct ReplyBarItemsTests {
        // Item IDs no other test uses: `PerfCounts` keeps row counts by ID for the whole process.
        private static let first = 7_600_001
        private static let words = "A reply with words to read, its last line going down to gy."
        /// Nothing Read Aloud would say, as a reply that's only code or a file.
        private static let noWords = "🎉 👍 🙌"

        enum Case: CaseIterable { case ordinary, lastReply, noWords, inCall, room }

        private static func actions(_ kind: Case) -> MessageActions {
            switch kind {
            case .room:
                // As `RoomPane` gives them: no reactions, no Mark as Unread, no Try Again.
                MessageActions()
            default:
                MessageActions(
                    canReact: { _ in true }, canRetry: { _ in kind == .lastReply }, markUnread: { _ in },
                    pins: MessagePins(isPinned: { _ in false }, toggle: { _ in }), copyLink: { _ in })
            }
        }

        private static func reply(_ kind: Case) -> TranscriptItem {
            let text = kind == .noWords ? noWords : words
            return kind == .room
                ? TranscriptItem(id: first, content: .member(id: "forge", text: text), date: .now)
                : TranscriptItem(id: first, content: .assistant(text), date: .now)
        }

        // MARK: What it holds

        @Test(arguments: Case.allCases)
        func theRowAndItsMenu(_ kind: Case) {
            let canRead = kind != .noWords && kind != .inCall
            let item = Self.reply(kind)
            let actions = Self.actions(kind)
            let icons = MessageBarItems.icons(item, actions, isMine: false, canRead: canRead)
            let menu = MessageBarItems.menu(item, actions, isMine: false, canRead: canRead)
            switch kind {
            case .ordinary:
                #expect(icons == [.react, .reply, .copy, .readAloud, .more])
                #expect(menu == [.copyLink, .markUnread, .pin])
            case .lastReply:
                #expect(icons == [.react, .reply, .copy, .readAloud, .more])
                #expect(menu == [.copyLink, .markUnread, .pin, .tryAgain])
            case .noWords, .inCall:
                #expect(icons == [.react, .reply, .copy, .more])
                #expect(menu == [.copyLink, .markUnread, .pin])
            case .room:
                #expect(icons == [.reply, .copy, .readAloud, .more])
                #expect(menu.isEmpty)
            }
        }

        /// Beside your bubble the bar and its menu are as they were.
        @Test func yourMessageKeepsItsBar() {
            let mine = TranscriptItem(id: Self.first, content: .user("Hi"), date: .now)
            let actions = MessageActions(
                canReact: { _ in true }, canEdit: { _ in true }, canRewind: { _ in true }, markUnread: { _ in },
                pins: MessagePins(isPinned: { _ in true }, toggle: { _ in }), copyLink: { _ in })
            #expect(MessageBarItems.icons(mine, actions, isMine: true, canRead: false) == [.react, .reply, .more])
            #expect(
                MessageBarItems.menu(mine, actions, isMine: true, canRead: false)
                    == [.copy, .copyLink, .markUnread, .unpin, .edit, .undo])
        }

        // MARK: Where it's drawn

        final class Frames {
            var each: [String: CGRect] = [:]
        }

        private struct Rows: View {
            let kind: Case
            let frames: Frames
            let pointer: ConversationPointer

            var body: some View {
                VStack(alignment: .leading, spacing: Theme.rowSpacing) {
                    ItemView(
                        item: ReplyBarItemsTests.reply(kind), agentName: "Forge",
                        author: kind == .room ? ReplyBarItemsTests.forge : nil
                    )
                    .testFrame("reply")
                    ItemView(
                        item: TranscriptItem(id: first + 1, content: .assistant("Next."), date: .now),
                        agentName: "Forge"
                    )
                    .testFrame("next")
                }
                .inConversationColumn(margin: ThreadPane.contentMargin)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .coordinateSpace(.named(ConversationPointer.space))
                .environment(\.messageActions, ReplyBarItemsTests.actions(kind))
                .environment(\.conversationPointer, pointer)
                .environment(\.appearsActive, true)
                .environment(\.testFrames) { frames.each[$0] = $1 }
                .transaction { $0.disablesAnimations = true }
            }
        }

        private func settle(_ window: NSWindow) {
            for _ in 0..<8 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
        }

        private func texts(in view: NSView) -> [SelectableTextView] {
            view.subviews.flatMap { ($0 as? SelectableTextView).map { [$0] } ?? texts(in: $0) }
        }

        private static let forge = MemberAuthor(name: "Forge", contact: Contact(id: "forge", name: "Forge"))

        private static let symbols: [String: MessageBarItems.Icon] = [
            "face.smiling": .react, "face.smiling.inverse": .react, "arrowshape.turn.up.left": .reply,
            "doc.on.doc": .copy, "speaker.wave.2": .readAloud,
        ]

        @Test(arguments: Case.allCases, [DynamicTypeSize.large, .xLarge])
        func drawnInOrderInItsRoom(_ kind: Case, _ zoom: DynamicTypeSize) throws {
            if kind == .inCall { ReadAloud.shared.callStarted() }
            defer { if kind == .inCall { ReadAloud.shared.callEnded() } }
            let frames = Frames()
            let pointer = ConversationPointer()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 900, height: 600), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            defer { window.close() }
            let host = NSHostingView(
                rootView: Rows(kind: kind, frames: frames, pointer: pointer)
                    .environment(\.windowZoom, zoom).dynamicTypeSize(zoom))
            window.contentView = host
            settle(window)

            let reply = try #require(frames.each["reply"])
            let next = try #require(frames.each["next"])
            let words = try #require(
                texts(in: host).map { host.convert($0.bounds, from: $0) }.min { $0.minY < $1.minY })
            #expect(frames.each["messageBar"] == nil)
            // The room is kept at rest: the bar's gap, its height and what clears it of the next.
            let room = Theme.replyBarRoom(for: zoom) + Theme.rowSpacing
            #expect(abs(next.minY - words.maxY - room) < 0.5, "\(next.minY - words.maxY) under the words")

            pointer.location = CGPoint(x: words.midX, y: words.midY)
            settle(window)
            let bar = try #require(frames.each["messageBar"], "no bar with the pointer over the reply")
            // Nothing moves when it shows.
            #expect(frames.each["reply"] == reply)
            #expect(frames.each["next"] == next)
            #expect(abs(bar.minY - words.maxY - Theme.zoomed(Theme.replyBarGap, for: zoom)) < 0.5)
            // Clear of the next message by more than its gap to its own words.
            #expect(
                bar.maxY + Theme.zoomed(Theme.replyBarClearance, for: zoom) <= next.minY + 0.5, "\(bar) near \(next)")

            var placed: [(MessageBarItems.Icon, CGRect)] = frames.each.compactMap { name, frame in
                guard name.hasPrefix("messageBar.") else { return nil }
                let symbol = String(name.dropFirst("messageBar.".count))
                if symbol == "more" { return (.more, frame) }
                return Self.symbols[symbol].map { ($0, frame) }
            }
            placed.sort { $0.1.minX < $1.1.minX }
            let canRead = kind != .noWords && kind != .inCall
            #expect(
                placed.map(\.0)
                    == MessageBarItems.icons(
                        Self.reply(kind), Self.actions(kind), isMine: false, canRead: canRead))
            for (a, b) in zip(placed, placed.dropFirst()) {
                #expect(abs(b.1.minX - a.1.maxX - 2) < 0.5, "\(a.0) to \(b.0)")
            }
            // The first icon's glyph on the words' edge. Zoomed in, the inset is rounded and a
            // room's avatar room isn't zoomed, as before this bar changed: up to 3.5 pt off.
            let first = try #require(placed.first?.1)
            if zoom == .large { #expect(abs(first.minX + 7 - words.minX) < 0.5) }
        }
    }
#endif
