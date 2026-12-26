#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A reply's hover bar on the Mac chat: right of the words, level with their last line, in room
    /// every reply leaves. In a chat too narrow for that, under them, in the gap. Never over the
    /// words or over whatever comes next.
    @MainActor struct ReplyBarTests {
        // Item IDs no other test uses: `PerfCounts` keeps row counts by ID for the whole process.
        private static let first = 7_500_001
        private static let long = String(repeating: "A reply long enough to run the column's width. ", count: 6)
        private static let short = "Done."
        /// Chats either side of `ReplyBesideBar.narrowest` at actual size.
        nonisolated private static let wide: CGFloat = 900
        nonisolated private static let narrow: CGFloat = 390

        /// What a chat puts straight after a reply.
        enum Follower: CaseIterable { case reply, mine, newLine, date, replyTime, card, roomMember }

        final class Frames {
            var each: [String: CGRect] = [:]
            var replied: [Int] = []
        }

        private struct Rows: View {
            let follower: Follower
            let frames: Frames
            let pointer: ConversationPointer
            var canReact = true
            var text = long

            private var reply: TranscriptItem {
                follower == .roomMember
                    ? TranscriptItem(id: first, content: .member(id: "forge", text: text), date: .now)
                    : TranscriptItem(id: first, content: .assistant(text), date: .now)
            }

            var body: some View {
                // Spaced as `ConversationScroll` spaces a chat's rows.
                VStack(alignment: .leading, spacing: Theme.rowSpacing) {
                    ItemView(item: reply, agentName: "Forge", joinsBelow: follower == .reply)
                    next.testFrame("next")
                }
                .inConversationColumn(margin: ThreadPane.contentMargin)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .coordinateSpace(.named(ConversationPointer.space))
                .environment(
                    \.messageActions,
                    MessageActions(canReact: { _ in canReact }, reply: { frames.replied.append($0.id) })
                )
                .environment(\.conversationPointer, pointer)
                .environment(\.appearsActive, true)
                .environment(\.testFrames) { frames.each[$0] = $1 }
                .transaction { $0.disablesAnimations = true }
            }

            @ViewBuilder private var next: some View {
                let after = first + 1
                switch follower {
                case .reply:
                    ItemView(
                        item: TranscriptItem(id: after, content: .assistant(long)), agentName: "Forge",
                        joinsAbove: true)
                case .mine:
                    ItemView(
                        item: TranscriptItem(id: after, content: .user(long)), agentName: "Forge")
                case .roomMember:
                    ItemView(
                        item: TranscriptItem(id: after, content: .member(id: "ada", text: long)), agentName: "Room")
                case .newLine: NewMessagesLine()
                case .date: DateLabel(text: "Today")
                case .replyTime: Text(verbatim: "Took 12 s")
                case .card: Text(verbatim: "Allow this?").cardSurface()
                }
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

        @Test(arguments: Follower.allCases, [wide, narrow])
        func theBarIsClearOfTheWordsAndOfWhatFollows(_ follower: Follower, width: CGFloat) throws {
            try check(follower, width: width)
        }

        /// The rows' own spacing doesn't zoom and the bar does.
        @Test(arguments: Zoom.levels)
        func atEveryZoomToo(_ zoom: DynamicTypeSize) throws {
            try check(.reply, width: Self.wide, zoom: zoom)
            try check(.reply, width: Self.narrow, zoom: zoom)
        }

        /// Not at the column's far edge: a short reply's bar is next to it.
        @Test func aShortRepliesBarComesStraightAfterItsWords() throws {
            let (reply, bar) = try check(.reply, width: Self.wide, text: Self.short)
            #expect(bar.minX - reply.maxX < 12, "\(bar) after \(reply)")
            #expect(abs(bar.midY - reply.midY) <= 1, "\(bar) isn't level with \(reply)")
        }

        /// A table's card reaches past the words over it: the bar is right of the card.
        @Test func aTablesBarIsBesideTheWholeReply() throws {
            let table = "Here it is.\n\n| Name | Time |\n| --- | ---: |\n| One | 12 ms |"
            let (reply, bar) = try check(.reply, width: Self.wide, text: table)
            #expect(bar.minX > reply.maxX + 300, "\(bar) over the card under \(reply)")
        }

        /// Beside the words, and under them, where it hangs below its row, into the gap: a click
        /// there still reaches it, down to its foot.
        @Test(arguments: [Follower.reply, .mine], [wide, narrow])
        func aClickOnReplyInTheBarReplies(_ follower: Follower, width: CGFloat) throws {
            let frames = Frames()
            let pointer = ConversationPointer()
            // No React, so Reply is the bar's first button.
            let (window, host) = window(
                Rows(follower: follower, frames: frames, pointer: pointer, canReact: false), width: width)
            defer { window.close() }
            window.orderFrontRegardless()
            let reply = try #require(
                texts(in: host).map { host.convert($0.bounds, from: $0) }.min { $0.minY < $1.minY })
            pointer.location = CGPoint(x: reply.midX, y: reply.midY)
            settle(window)
            let bar = try #require(frames.each["messageBar"])
            for y in [bar.midY, bar.maxY - 4] {
                let point = host.convert(CGPoint(x: bar.minX + 14, y: y), to: nil)
                for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                    window.sendEvent(
                        try #require(
                            NSEvent.mouseEvent(
                                with: type, location: point, modifierFlags: [],
                                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                                context: nil, eventNumber: 0, clickCount: 1, pressure: 1)))
                }
                settle(window)
            }
            #expect(frames.replied == [Self.first, Self.first])
        }

        private func window(
            _ rows: Rows, width: CGFloat, zoom: DynamicTypeSize = .large
        ) -> (NSWindow, NSView) {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 900), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(rootView: rows.environment(\.windowZoom, zoom).dynamicTypeSize(zoom))
            window.contentView = host
            settle(window)
            return (window, host)
        }

        @discardableResult private func check(
            _ follower: Follower, width: CGFloat, text: String = long, zoom: DynamicTypeSize = .large
        ) throws -> (reply: CGRect, bar: CGRect) {
            let frames = Frames()
            let pointer = ConversationPointer()
            let (window, host) = window(
                Rows(follower: follower, frames: frames, pointer: pointer, text: text), width: width, zoom: zoom)
            defer { window.close() }

            let words = texts(in: host).map { host.convert($0.bounds, from: $0) }.sorted { $0.minY < $1.minY }
            let reply = try #require(words.first)
            #expect(frames.each["messageBar"] == nil)

            pointer.location = CGPoint(x: reply.midX, y: reply.midY)
            settle(window)
            let bar = try #require(frames.each["messageBar"], "no bar with the pointer over the reply")
            let next = try #require(frames.each["next"])
            #expect(bar.height > 0)
            for text in words { #expect(!bar.insetBy(dx: 0.5, dy: 0.5).intersects(text), "\(bar) over \(text)") }
            #expect(bar.maxX <= width - ThreadPane.contentMargin + 0.5, "\(bar) past the column")
            #expect(bar.maxY <= next.minY + 0.5, "\(bar) reaches \(next)")
            let column = width - 2 * ThreadPane.contentMargin
            let beside =
                ReplyBesideBar.room(in: min(column, Theme.zoomed(Theme.columnWidth, for: zoom)), zoom: zoom) != nil
            if beside {
                #expect(bar.minX >= reply.maxX, "\(bar) isn't right of \(reply)")
            } else {
                #expect(bar.minY >= reply.maxY - 0.5, "\(bar) isn't under \(reply)")
            }

            // On the way across to it, it stays: past the moment a message left keeps its bar
            // (`MessageRow.hoverMessage`).
            pointer.location = CGPoint(x: beside ? bar.minX + 1 : reply.midX, y: beside ? reply.minY + 1 : bar.midY)
            RunLoop.main.run(until: Date().addingTimeInterval(0.35))
            #expect(frames.each["messageBar"] != nil)
            return (reply, bar)
        }
    }
#endif
