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
        /// Three columns at 90 pt fit 300 pt, but not their longest words.
        private static let longWords = table(
            "| Word | Kind | Area |\n| --- | --- | --- |\n"
                + "| Internationalisation | Characterisation | Telecommunications |")

        /// The card's width offered `width`, and whether it scrolls sideways.
        private func layOut(_ table: MarkdownTable, in width: CGFloat) -> (width: CGFloat, scrolls: Bool) {
            let (width, scrolls, _) = host(table, in: width)
            return (width, scrolls)
        }

        private func host(_ table: MarkdownTable, in width: CGFloat) -> (CGFloat, Bool, NSView) {
            let measured = Measured()
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 600), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(
                rootView: TableCard(table: table)
                    .onGeometryChange(for: CGFloat.self, of: \.size.width) { measured.width = $0 }
                    .frame(width: width, alignment: .leading)
                    // SwiftUI makes accessibility elements only with this on.
                    .environment(\.accessibilityEnabled, true))
            window.contentView = host
            for _ in 0..<6 {
                host.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            return (measured.width, Self.hasScrollView(host), host)
        }

        /// Every element VoiceOver finds under `view`, as its label and value.
        private static func elements(in view: NSView) -> [(label: String, value: String)] {
            var found: [(String, String)] = []
            func walk(_ element: Any) {
                // SwiftUI's elements answer AppKit's accessibility calls without its protocol.
                let object = element as AnyObject
                let label = object.accessibilityLabel?() ?? ""
                let value = (element as? NSObject)?.value(forKey: "accessibilityValue") as? String ?? ""
                if object.isAccessibilityElement?() == true { found.append((label, value)) }
                for child in object.accessibilityChildren?() ?? [] { walk(child) }
            }
            walk(view)
            return found
        }

        private static func hasScrollView(_ view: NSView) -> Bool {
            view is NSScrollView || view.subviews.contains(where: hasScrollView)
        }

        @Test func aTableThatWrapsEndsOnTheBubblesRightEdge() {
            let card = layOut(Self.wraps, in: 768)
            #expect(card.width == 768)
            #expect(!card.scrolls)
        }

        @Test func aTableThatCantNarrowEnoughScrollsInABubblesWidth() {
            let card = layOut(Self.scrolls, in: 768)
            #expect(card.width == 768)
            // Seven columns fit the column; they still scroll when the card is narrower.
            #expect(layOut(Self.scrolls, in: 400).scrolls)
        }

        @Test func aNarrowTableKeepsItsOwnWidth() {
            let card = layOut(Self.narrow, in: 768)
            #expect(card.width == 768)
            #expect(!card.scrolls)
        }

        @Test func offeredLessThanABubbleTheCardKeepsToIt() {
            #expect(layOut(Self.wraps, in: 400).width == 400)
        }

        /// Rather than break a word mid-letter, the card scrolls.
        @Test func aTableWhoseWordsDontFitScrolls() {
            #expect(layOut(Self.longWords, in: 300).scrolls)
            #expect(!layOut(Self.longWords, in: 560).scrolls)
        }

        /// An empty header is "Column 1" to VoiceOver, and every header says how it's sorted.
        @Test func everyHeaderHasANameAndItsSortState() {
            let (_, _, view) = host(
                Self.table("| | Runs on | Cost |\n| --- | --- | ---: |\n| pgvector | Postgres | nothing |"), in: 560)
            let elements = Self.elements(in: view)
            for name in ["Column 1", "Runs on", "Cost"] {
                let header = elements.first { $0.label == name }
                #expect(header?.value == "Not sorted", "\(name): \(elements)")
            }
        }
    }
#endif
