#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Mac's times, shown by a two-finger swipe to the left (`TimeSwipe`), on real rows in the
    /// conversation's column. Each test has its own item IDs and counts on its own reveal.
    @MainActor struct TimeRevealTests {
        private static let start = Date(timeIntervalSince1970: 1_800_000_000)

        private static let tall = (1...30).map { "Paragraph \($0) of a long reply, which runs on for a while." }
            .joined(separator: "\n\n")
        private static let table =
            "Here's the table.\n\n| Host | Region | CPU | Notes | Owner | Since |\n| --- | --- | ---: | --- | --- | --- |\n"
            + (1...4).map { "| host-\($0) | eu-west-\($0) | \($0 * 7) % | a note that runs on | team \($0) | 2026 |" }
            .joined(separator: "\n")

        /// Yours and the Bot's in turn; the fourth is a long reply, the sixth starts with a table's
        /// lead-in and has a wide table.
        private static func items(from first: Int) -> [TranscriptItem] {
            (0..<6).map { n in
                let content: TranscriptItem.Content =
                    n.isMultiple(of: 2)
                    ? .user("Can you check the deploy \(n)?")
                    : .assistant(n == 3 ? tall : n == 5 ? table : "Done: the deploy \(n) went out.")
                return TranscriptItem(id: first + n, content: content, date: start.addingTimeInterval(Double(n) * 60))
            }
        }

        private struct Rows: View {
            let items: [TranscriptItem]
            let reveal: TimeReveal
            /// Still writing, the Bot's replies have no time; nor does detection run their rows again.
            let writing: Bool

            var body: some View {
                VStack(spacing: 12) {
                    ForEach(items) { item in
                        ItemView(item: item, agentName: "Forge", isWriting: writing).equatable()
                    }
                }
                // As `ConversationScroll` lays the messages out.
                .inConversationColumn(margin: ThreadPane.contentMargin)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .coordinateSpace(.named(ConversationPointer.space))
                .environment(\.messageActions, MessageActions())
                .environment(reveal)
            }
        }

        private func settle(_ window: NSWindow) {
            for _ in 0..<8 {
                window.contentView?.layoutSubtreeIfNeeded()
                _ = RunLoop.main.run(mode: .default, before: .distantPast)
            }
        }

        private func window(
            _ items: [TranscriptItem], _ reveal: TimeReveal, writing: Bool = true, width: CGFloat = 1100,
            zoom: DynamicTypeSize = .large
        ) -> (NSWindow, NSView) {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 2400), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(
                rootView: Rows(items: items, reveal: reveal, writing: writing)
                    .environment(\.windowZoom, zoom)
                    .dynamicTypeSize(zoom))
            window.contentView = host
            settle(window)
            return (window, host)
        }

        private func views<T: NSView>(_ type: T.Type, in view: NSView) -> [T] {
            view.subviews.flatMap { ($0 as? T).map { [$0] } ?? views(type, in: $0) }
        }

        @Test func aSwipeRunsNoRowsBodyAndWordsEachTimeOnceAnOpening() {
            let items = Self.items(from: 7_300_000)
            let ids = items.map(\.id)
            let bodies = { ids.reduce(0) { $0 + PerfCounts.rowBodiesByItem[$1, default: 0] } }
            let reveal = TimeReveal()
            let (window, _) = window(items, reveal)
            let drawn = bodies()
            #expect(drawn >= items.count)
            // Closed, no time is made.
            #expect(reveal.built == 0)

            reveal.isOpen = true
            settle(window)
            let worded = reveal.built
            for step in 1...10 {
                reveal.offset = CGFloat(step) * 6
                settle(window)
            }
            // The swipe's steps word nothing again, and fade each time once a step at most.
            #expect(reveal.built == worded)
            #expect(reveal.faded > 0)
            #expect(reveal.faded <= worded * 11)
            reveal.offset = 0
            reveal.isOpen = false
            settle(window)

            #expect(bodies() == drawn)
            // Still writing, the Bot's rows have none: only your three.
            #expect(worded == 3)
            window.close()
        }

        /// Lays the rows out with the times open, and checks where they sit.
        private func measure(width: CGFloat, zoom: DynamicTypeSize, first: Int) throws {
            let items = Self.items(from: first)
            let reveal = TimeReveal()
            reveal.width = Theme.zoomed(64, for: zoom)
            var frames: [Date: CGRect] = [:]
            reveal.probe = { frames[$0] = $1 }
            let (window, host) = window(items, reveal, writing: false, width: width, zoom: zoom)
            defer { window.close() }
            // Every message's words, top to bottom: a reply split round its table has more than one.
            let texts = views(SelectableTextView.self, in: host)
                .sorted { host.convert($0.bounds, from: $0).minY < host.convert($1.bounds, from: $1).minY }
            #expect(texts.count >= items.count)
            let column = Theme.zoomed(Theme.columnWidth, for: zoom)
            let edge = (width + min(column, width - 2 * ThreadPane.contentMargin)) / 2
            // Yours end at the column's edge; the Bot's don't.
            let isMine = { (text: NSView) in abs(host.convert(text.bounds, from: text).maxX - edge) < 30 }
            let mine = try #require(texts.first(where: isMine))
            let rest = host.convert(mine.bounds, from: mine)
            let bots = texts.filter { !isMine($0) }
            let bot = try #require(bots.first)
            let botRest = host.convert(bot.bounds, from: bot)

            reveal.isOpen = true
            reveal.offset = reveal.width
            settle(window)
            let moved = host.convert(mine.bounds, from: mine)
            #expect(abs(rest.minX - moved.minX - reveal.width) < 0.5)
            #expect(host.convert(bot.bounds, from: bot).minX == botRest.minX)

            // Everything of the Bot's: its words and the table card's sideways scroller.
            let botRight =
                (bots.map { host.convert($0.bounds, from: $0).maxX }
                + views(NSScrollView.self, in: host).map { host.convert($0.bounds, from: $0).maxX }).max() ?? 0
            let ascender = NSFont.systemFont(ofSize: Theme.zoomed(11.5, for: zoom)).ascender
            var report =
                "time reveal at \(Int(width)) pt, zoom \(zoom): column edge \(edge), strip \(reveal.width), "
                + "your bubble moved \(rest.minX - moved.minX), the Bot's right edge \(botRight), "
                + "\(texts.count) texts for \(items.count) messages"
            for (index, item) in items.enumerated() {
                let date = try #require(item.date)
                let time = try #require(frames[date])
                // The row's first words: the first text that reaches below the time's top.
                let text = try #require(texts.first { host.convert($0.bounds, from: $0).maxY > time.minY })
                let firstLine = host.convert(NSPoint(x: 0, y: text.firstBaselineOffsetFromTop), from: text).y
                let baseline = time.minY + ascender
                report +=
                    "\n  row \(index): time \(time.minX)…\(time.maxX) (\(time.width) wide), baseline off \(baseline - firstLine)"
                #expect(abs(baseline - firstLine) < 1.5)
                #expect(abs(time.maxX - edge) < 0.5)
                #expect(time.width <= reveal.width)
                // Never over the Bot's bubble or its table card.
                #expect(time.minX > botRight)
            }
            print(report)
        }

        /// The scroll view hears of the zoomed width before it's given the reveal (`TranscriptScroller`).
        @Test func aChatOpenedZoomedInRevealsAsFarAsTheZoomSays() {
            let swipe = TimeSwipe(view: NSView())
            swipe.cap = Theme.zoomed(64, for: .xxLarge)
            let reveal = TimeReveal()
            swipe.reveal = reveal
            #expect(reveal.width == 80)
        }

        @Test func theTimesSitAtTheColumnsEdgeLevelWithEachFirstLine() throws {
            try measure(width: 1100, zoom: .large, first: 7_300_100)
        }

        @Test func atAZoomOf125PercentToo() throws {
            try measure(width: 1456, zoom: .xxLarge, first: 7_300_200)
        }

        @Test func inAWindowNarrowerThanTheColumnAndItsMargins() throws {
            try measure(width: 760, zoom: .large, first: 7_300_300)
        }

        @Test func inA1000PointWindow() throws {
            try measure(width: 1000, zoom: .large, first: 7_300_400)
        }
    }
#endif
