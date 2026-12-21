#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// One reply, one right edge: a reply split around a table gives its bubbles and cards the
    /// widest of their widths, up to a bubble's (`ReplyParts`). Its parts are the real bubble and
    /// card, split as `SplitReply` splits them, and measured where they're placed.
    @MainActor struct ReplyWidthTests {
        final class Frames {
            var parts: [Int: CGRect] = [:]
            var whole = CGRect.zero
            var sorted: [CGRect] { parts.keys.sorted().compactMap { parts[$0] } }
        }

        private static let wide = """
            Here's where the services stand this week, with what changed since Monday.

            | Service | Region | Owner | Notes |
            | --- | --- | --- | --- |
            | Search | Europe west | Platform | Reindexed on Tuesday; costs went up by about a fifth since |
            | Billing | US east | Payments | Quiet all week, nothing to report on it at all this time |

            Search is the one to watch.
            """

        private static let narrowUnderText = """
            The crew for the launch, and who takes which part of the evening, as we agreed on the call this morning.

            | Who | Part |
            | --- | --- |
            | Ada | Slides |
            | Lin | Demo |
            """

        private static let onlyNarrow = "| Who | Part |\n| --- | --- |\n| Ada | Slides |"

        private static let plain =
            "A reply with no table, a few words long, that wraps over a couple of lines at a bubble's width."

        private struct Probe: ViewModifier {
            let frames: Frames
            let index: Int?

            func body(content: Content) -> some View {
                content.onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .named("reply"))
                } action: {
                    if let index { frames.parts[index] = $0 } else { frames.whole = $0 }
                }
            }
        }

        /// `SplitReply`'s parts, each measured.
        private struct Parts: View {
            let text: String
            let frames: Frames
            var matchesBubbles = true

            var body: some View {
                let segments = ReplySegment.split(MarkdownBlock.blocks(of: text))
                let layout = SplitReply.parts(matchesBubbles)
                layout {
                    ForEach(segments.indices, id: \.self) { index in
                        Group {
                            switch segments[index] {
                            case .text(let run): AgentBubble { MarkdownView(blocks: run) }
                            case .table(let table): TableCard(table: table)
                            }
                        }
                        .modifier(Probe(frames: frames, index: index))
                        .padding(.top, index == 0 ? 0 : SplitReply.cardGap)
                    }
                    .environment(\.stretchesToReplyWidth, matchesBubbles)
                }
                .environment(\.tablesMatchBubbles, matchesBubbles)
                .modifier(Probe(frames: frames, index: nil))
            }
        }

        private func layOut(
            _ view: some View, width: CGFloat = 592, zoom: DynamicTypeSize = .large
        ) -> NSView {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 1200), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(
                rootView: view.frame(width: width, alignment: .topLeading)
                    .coordinateSpace(.named("reply"))
                    .environment(\.windowZoom, zoom)
                    .dynamicTypeSize(zoom))
            window.contentView = host
            for _ in 0..<6 {
                host.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            return host
        }

        private func parts(
            _ text: String, width: CGFloat = 592, zoom: DynamicTypeSize = .large, matchesBubbles: Bool = true
        ) -> [CGRect] {
            let frames = Frames()
            _ = layOut(Parts(text: text, frames: frames, matchesBubbles: matchesBubbles), width: width, zoom: zoom)
            return frames.sorted
        }

        private func expectOneEdge(_ parts: [CGRect], width: CGFloat) {
            for part in parts {
                #expect(part.minX == 0)
                #expect(part.width == width, "\(part)")
            }
        }

        @Test func aWideTablesReplyIsABubbleWideThroughout() {
            let shown = parts(Self.wide)
            #expect(shown.count == 3)
            expectOneEdge(shown, width: Theme.bubbleWidth)
        }

        @Test func aNarrowTableTakesItsTextsWidth() {
            let shown = parts(Self.narrowUnderText)
            #expect(shown.count == 2)
            // The text's own width: it wraps short of a bubble's widest, and the card follows it.
            let text = layOutAlone(Self.narrowUnderText.components(separatedBy: "\n\n")[0])
            #expect(text < Theme.bubbleWidth)
            expectOneEdge(shown, width: text)
        }

        @Test func aReplyThatsOnlyATableKeepsItsWidth() {
            let shown = parts(Self.onlyNarrow)
            #expect(shown.count == 1)
            let alone = Frames()
            let table = ReplySegment.split(MarkdownBlock.blocks(of: Self.onlyNarrow)).compactMap {
                if case .table(let t) = $0 { t } else { nil }
            }[0]
            _ = layOut(TableCard(table: table).modifier(Probe(frames: alone, index: 0)))
            #expect(shown[0].width == alone.parts[0]?.width)
            #expect(shown[0].width < Theme.bubbleWidth / 2)
        }

        @Test func aReplyWithoutATableIsAsBefore() {
            let split = Frames()
            _ = layOut(SplitReply(text: Self.plain).modifier(Probe(frames: split, index: nil)))
            let bubble = Frames()
            _ = layOut(AgentBubble { MarkdownView(Self.plain) }.modifier(Probe(frames: bubble, index: nil)))
            #expect(split.whole == bubble.whole)
        }

        /// `SplitReply` itself is as wide as its parts' one width.
        @Test func theReplyIsAsWideAsItsParts() {
            for text in [Self.wide, Self.narrowUnderText] {
                let reply = Frames()
                _ = layOut(SplitReply(text: text).modifier(Probe(frames: reply, index: nil)))
                #expect(reply.whole.width == parts(text).first?.width)
            }
        }

        /// A room's member has less room beside its avatar: the parts share what there is.
        @Test func inARoomThePartsShareTheMembersWidth() {
            let shown = parts(Self.wide, width: 554)
            expectOneEdge(shown, width: 554)
            let narrow = parts(Self.narrowUnderText, width: 554)
            #expect(Set(narrow.map(\.maxX)).count == 1)
        }

        @Test func at125PercentTheyShareA700PtBubble() {
            expectOneEdge(parts(Self.wide, width: 743, zoom: .xxLarge), width: 700)
        }

        // MARK: - iPhone, as on `main`

        /// iPhone's rule (`tablesMatchBubbles` off), laid out here with the Mac's sizes: a phone's
        /// row (370 pt on a 402 pt screen) and a room member's (332). Each card is the row's whole
        /// width, as it is on `main` (at least a bubble's 560, at most what's offered), and each
        /// text bubble as wide as its own words.
        @Test func iPhoneKeepsMainsCardsAndBubbles() {
            for (text, width) in [(Self.wide, 370), (Self.narrowUnderText, 370), (Self.wide, 332)] {
                let shown = parts(text, width: CGFloat(width), matchesBubbles: false)
                let segments = ReplySegment.split(MarkdownBlock.blocks(of: text))
                for (part, segment) in zip(shown, segments) {
                    #expect(part.minX == 0)
                    switch segment {
                    case .table: #expect(part.width == CGFloat(width))
                    case .text(let run):
                        let alone = Frames()
                        _ = layOut(
                            AgentBubble { MarkdownView(blocks: run) }.modifier(Probe(frames: alone, index: nil)),
                            width: CGFloat(width))
                        #expect(part.width == alone.whole.width)
                    }
                }
            }
        }

        @Test func iPhonesTableOnlyReplyIsTheRowsWidth() {
            #expect(parts(Self.onlyNarrow, width: 370, matchesBubbles: false).map(\.width) == [370])
        }

        /// The width of `text` in a bubble on its own.
        private func layOutAlone(_ text: String) -> CGFloat {
            let frames = Frames()
            _ = layOut(AgentBubble { MarkdownView(text) }.modifier(Probe(frames: frames, index: nil)))
            return frames.whole.width
        }
    }
#endif
