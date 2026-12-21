#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Mac conversation's column, measured where a chat lays it out: centred, 768 pt at actual
    /// size, the message box on its edges, the Bot's bubbles from its left edge and yours to its
    /// right one; a table's card no wider than a reply. The window widths are a chat's beside the
    /// sidebar, open (280 pt) or the rail (88).
    @MainActor struct ConversationColumnTests {
        final class Frames {
            var column = CGRect.zero
            var box = CGRect.zero
            var mine = CGRect.zero
            var agent = CGRect.zero
            var card = CGRect.zero
            var narrowCard = CGRect.zero
            var roomAgent = CGRect.zero
            var roomCard = CGRect.zero
        }

        // Item IDs no other test uses: `PerfCounts` keeps row counts by ID for the whole process.
        private static let words = String(repeating: "A message long enough to wrap over several lines. ", count: 30)
        private static let sidebar: CGFloat = 280
        private static let rail: CGFloat = 88

        private struct Probe: ViewModifier {
            let frames: Frames
            let into: ReferenceWritableKeyPath<Frames, CGRect>

            func body(content: Content) -> some View {
                content.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named("chat"))
                } action: {
                    frames[keyPath: into] = $0
                }
            }
        }

        private static func table(_ markdown: String) -> MarkdownTable {
            MarkdownBlock.parse(markdown).compactMap { if case .table(let t) = $0 { t } else { nil } }[0]
        }

        /// Seven columns with long cells: far wider than a bubble at its natural widths.
        private static let wide = table(
            "| Name | Region | Owner | State | Since | Cost | Notes |\n| --- | --- | --- | --- | --- | --- | --- |\n"
                + "| The first service | Europe west | Platform team | Running fine | Last spring | $1,200 a month |"
                + " A long note about what it does and why it's there |")
        private static let narrow = table("| A | B |\n| --- | --- |\n| 1 | 2 |")

        /// A chat's messages over its message box, in the column as `ConversationScroll` and
        /// `ThreadPane` put them.
        private struct Chat: View {
            let frames: Frames

            var body: some View {
                VStack(spacing: 0) {
                    VStack(spacing: 8) {
                        MessageRow(
                            item: TranscriptItem(id: 7_400_001, content: .user(words)), text: words, author: "You",
                            agentName: "Forge", isMine: true
                        ) {
                            UserBubbleContent(text: words).modifier(Probe(frames: frames, into: \.mine))
                        }
                        MessageRow(
                            item: TranscriptItem(id: 7_400_002, content: .assistant(words)), text: words,
                            author: "Forge", agentName: "Forge", isMine: false
                        ) {
                            AgentBubble { Text(verbatim: words) }.modifier(Probe(frames: frames, into: \.agent))
                        }
                        MessageRow(
                            item: TranscriptItem(id: 7_400_003, content: .assistant("Tables")), text: "Tables",
                            author: "Forge", agentName: "Forge", isMine: false
                        ) {
                            VStack(alignment: .leading, spacing: 16) {
                                TableCard(table: wide).modifier(Probe(frames: frames, into: \.card))
                                TableCard(table: narrow).modifier(Probe(frames: frames, into: \.narrowCard))
                            }
                        }
                        // A room member's, beside its avatar, as `ItemView` lays it out.
                        MessageRow(
                            item: TranscriptItem(id: 7_400_004, content: .member(id: "forge", text: words)),
                            text: words,
                            author: "Forge", agentName: "Forge", isMine: false, bubbleInset: 38
                        ) {
                            HStack(alignment: .top, spacing: 10) {
                                Color.clear.frame(width: 28, height: 28)
                                VStack(alignment: .leading, spacing: 4) {
                                    AgentBubble { Text(verbatim: words) }
                                        .modifier(Probe(frames: frames, into: \.roomAgent))
                                    TableCard(table: wide).modifier(Probe(frames: frames, into: \.roomCard))
                                }
                            }
                        }
                    }
                    .modifier(Probe(frames: frames, into: \.column))
                    .inConversationColumn(margin: ThreadPane.contentMargin)
                    .frame(maxWidth: .infinity)
                    Color.clear.frame(height: 44)
                        .modifier(Probe(frames: frames, into: \.box))
                        .inConversationColumn(margin: ThreadPane.composerMargin)
                }
                .environment(\.messageActions, MessageActions())
            }
        }

        private func layOut(chat width: CGFloat, zoom: DynamicTypeSize = .large) -> Frames {
            let frames = Frames()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 1600), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView: Chat(frames: frames)
                    .frame(width: width)
                    .coordinateSpace(.named("chat"))
                    .environment(\.windowZoom, zoom)
                    .dynamicTypeSize(zoom))
            for _ in 0..<6 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            return frames
        }

        /// The hover bar's slot beside a message (`MessageRow`): the bar and its 6 pt gap.
        private func barSlot(_ zoom: DynamicTypeSize) -> CGFloat { Theme.zoomed(164, for: zoom) + 6 }

        private func expectRules(_ frames: Frames, column: CGFloat, chat: CGFloat, zoom: DynamicTypeSize = .large) {
            #expect(frames.column.width == column)
            #expect(frames.column.midX == chat / 2)
            // The message box on the column's edges.
            #expect(frames.box.minX == frames.column.minX)
            #expect(frames.box.maxX == frames.column.maxX)
            // Yours: on the right edge, leaving 70 pt and the bar's slot on the left.
            #expect(frames.mine.maxX == frames.column.maxX)
            #expect(frames.mine.width <= column - 70 - barSlot(zoom))
            // Wrapped, it falls short by at most about a word.
            #expect(frames.mine.width > column - 70 - barSlot(zoom) - 80)
            // The Bot's: on the left edge, a bubble wide at most.
            #expect(frames.agent.minX == frames.column.minX)
            #expect(frames.agent.width <= Theme.zoomed(Theme.bubbleWidth, for: zoom))
            // A table card is a reply's width at most, on the bubble's left edge.
            #expect(frames.card.minX == frames.agent.minX)
            #expect(frames.card.width <= Theme.zoomed(Theme.bubbleWidth, for: zoom))
            #expect(frames.narrowCard.minX == frames.agent.minX)
            #expect(frames.narrowCard.width < frames.agent.width)
            // In a room, against the member's bubble.
            #expect(frames.roomCard.minX == frames.roomAgent.minX)
            #expect(frames.roomCard.width <= Theme.zoomed(Theme.bubbleWidth, for: zoom))
        }

        @Test func aWideWindowsColumnIs768AndCentred() {
            #expect(Theme.columnWidth == 768)
            for chat in [1456 - Self.sidebar, 1456 - Self.rail] {
                let frames = layOut(chat: chat)
                expectRules(frames, column: 768, chat: chat)
                #expect(frames.mine.width <= 528)
                // A long reply fills a whole bubble: 560 + the bar's 170 + 6 still fit beside it.
                #expect(frames.agent.width == Theme.bubbleWidth)
                // A wide table's card is a full bubble: its edges are the reply's.
                #expect(frames.card.minX == frames.agent.minX)
                #expect(frames.card.maxX == frames.agent.maxX)
                // Beside the avatar a member's bubble has 768 - 176 - 38 = 554 pt; the card too.
                #expect(frames.roomAgent.width == 554)
                #expect(frames.roomCard.maxX == frames.roomAgent.maxX)
            }
        }

        /// A window too narrow for even the new column lays out as it did at 960.
        @Test func aNarrowerChatIsAsBefore() {
            for chat in [1000 - Self.sidebar, 880 - Self.rail] {
                let column = chat - 2 * ThreadPane.contentMargin
                let frames = layOut(chat: chat)
                #expect(frames.column.minX == ThreadPane.contentMargin)
                expectRules(frames, column: column, chat: chat)
            }
        }

        @Test func at125PercentTheColumnIs960() {
            let zoom = DynamicTypeSize.xxLarge
            let chat = 1456 - Theme.zoomed(Self.sidebar, for: zoom)
            let frames = layOut(chat: chat, zoom: zoom)
            expectRules(frames, column: 960, chat: chat, zoom: zoom)
            #expect(frames.agent.width == 700)
            #expect(frames.card.width == 700)
        }

        /// The chat rail's marks, wherever it shows, keep off the column, and so off your bubbles'
        /// right ends, at every zoom. Checked at the narrowest chat it shows in, where the room
        /// beside the column is least, and wider.
        @Test func theRailShowsOnlyBesideTheColumn() {
            #expect(ChatRail.fits(chat: 908, zoom: .large))
            #expect(!ChatRail.fits(chat: 907, zoom: .large))
            for zoom in Zoom.levels {
                let narrowest = Theme.zoomed(Theme.columnWidth, for: zoom) + 140
                #expect(ChatRail.fits(chat: narrowest, zoom: zoom))
                #expect(!ChatRail.fits(chat: narrowest - 1, zoom: zoom))
                for chat in [narrowest, narrowest + 120, 1800] {
                    let column = layOut(chat: chat, zoom: zoom).column
                    let marksLeft = chat - ChatRail.edgeRoom - ChatRail.marksWidth(zoom)
                    #expect(marksLeft >= column.maxX, "\(zoom) at \(chat) pt")
                }
            }
        }
    }
#endif
