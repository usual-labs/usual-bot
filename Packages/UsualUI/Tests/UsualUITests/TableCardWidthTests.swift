#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// A reply's table card, laid out in a window: no wider than a reply's bubble, ending on the
    /// bubble's right edge when its table wraps, and scrolling when the table can't narrow enough.
    @MainActor struct TableCardWidthTests {
        final class Measured {
            var width: CGFloat = 0
        }

        private static func table(_ markdown: String) -> MarkdownTable {
            MarkdownBlock.parse(markdown).compactMap { if case .table(let t) = $0 { t } else { nil } }[0]
        }

        /// Three long columns, wider than a bubble at their natural widths, narrow enough to wrap
        /// into one. Shared evenly in whole points, they'd come to a point or two short of it.
        private static let wraps = table(
            "| What | Why | Who |\n| --- | --- | --- |\n"
                + "| A long note about what the service does all day | A long note about why it is there at all |"
                + " A long note about who to ask before changing it |")
        /// Seven columns: at 90 pt each they can't fit a bubble.
        private static let scrolls = table(
            "| Name | Region | Owner | State | Since | Cost | Notes |\n| --- | --- | --- | --- | --- | --- | --- |\n"
                + "| The first service | Europe west | Platform team | Running fine | Last spring | $1,200 a month |"
                + " A long note about what it does and why it's there |")
        private static let narrow = table("| A | B |\n| --- | --- |\n| 1 | 2 |")

        /// The card's width offered `width`, and whether it scrolls sideways.
        private func layOut(_ table: MarkdownTable, in width: CGFloat) -> (width: CGFloat, scrolls: Bool) {
            let measured = Measured()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 600), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(
                rootView: TableCard(table: table)
                    .onGeometryChange(for: CGFloat.self, of: \.size.width) { measured.width = $0 }
                    .frame(width: width, alignment: .leading))
            window.contentView = host
            for _ in 0..<6 {
                host.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            return (measured.width, Self.hasScrollView(host))
        }

        private static func hasScrollView(_ view: NSView) -> Bool {
            view is NSScrollView || view.subviews.contains(where: hasScrollView)
        }

        @Test func aTableThatWrapsEndsOnTheBubblesRightEdge() {
            let card = layOut(Self.wraps, in: 768)
            #expect(card.width == Theme.bubbleWidth)
            #expect(!card.scrolls)
        }

        @Test func aTableThatCantNarrowEnoughScrollsInABubblesWidth() {
            let card = layOut(Self.scrolls, in: 768)
            #expect(card.width == Theme.bubbleWidth)
            #expect(card.scrolls)
        }

        @Test func aNarrowTableKeepsItsOwnWidth() {
            let card = layOut(Self.narrow, in: 768)
            #expect(card.width < Theme.bubbleWidth / 2)
            #expect(!card.scrolls)
        }

        @Test func offeredLessThanABubbleTheCardKeepsToIt() {
            #expect(layOut(Self.wraps, in: 400).width == 400)
        }
    }
#endif
