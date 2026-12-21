#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The Mac's times, shown by a two-finger swipe to the left (`TimeSwipe`), on real rows.
    @MainActor struct TimeRevealTests {
        /// Item IDs no other test uses: the counts are kept for the whole process.
        private static let ids = 7_300_000..<7_300_006
        private static let start = Date(timeIntervalSince1970: 1_800_000_000)
        /// The conversation's column after #252.
        private static let column: CGFloat = 768

        private static let tall = (1...30).map { "Paragraph \($0) of a long reply, which runs on for a while." }
            .joined(separator: "\n\n")

        private static var items: [TranscriptItem] {
            ids.map { id in
                let n = id - ids.lowerBound
                let content: TranscriptItem.Content =
                    n.isMultiple(of: 2)
                    ? .user("Can you check the deploy \(n)?")
                    : .assistant(n == 3 ? tall : "Done: the deploy \(n) went out.")
                return TranscriptItem(id: id, content: content, date: start.addingTimeInterval(Double(n) * 60))
            }
        }

        private struct Rows: View {
            let reveal: TimeReveal
            /// Still writing, the Bot's replies have no time; nor does detection run their rows again.
            let writing: Bool

            var body: some View {
                VStack(spacing: 12) {
                    ForEach(TimeRevealTests.items) { item in
                        ItemView(item: item, agentName: "Forge", isWriting: writing).equatable()
                    }
                }
                .frame(width: TimeRevealTests.column)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .coordinateSpace(.named(ConversationPointer.space))
                .environment(reveal)
            }
        }

        private func settle(_ window: NSWindow) {
            for _ in 0..<8 {
                window.contentView?.layoutSubtreeIfNeeded()
                _ = RunLoop.main.run(mode: .default, before: .distantPast)
            }
        }

        private var bodies: Int { Self.ids.reduce(0) { $0 + PerfCounts.rowBodiesByItem[$1, default: 0] } }

        private func window(_ reveal: TimeReveal, writing: Bool = true) -> (NSWindow, NSView) {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 900, height: 2400), styleMask: [.titled], backing: .buffered,
                defer: false)
            window.isReleasedWhenClosed = false
            let host = NSHostingView(rootView: Rows(reveal: reveal, writing: writing))
            window.contentView = host
            settle(window)
            return (window, host)
        }

        private func textViews(in view: NSView) -> [SelectableTextView] {
            view.subviews.flatMap { ($0 as? SelectableTextView).map { [$0] } ?? textViews(in: $0) }
        }

        @Test func aSwipeRunsNoRowsBodyAndBuildsTimesOnlyWhileShown() {
            let reveal = TimeReveal()
            let (window, _) = window(reveal)
            let drawn = bodies
            #expect(drawn >= Self.ids.count)
            let before = PerfCounts.stripTimes
            // Closed, no time is made.
            reveal.offset = 0
            settle(window)
            #expect(PerfCounts.stripTimes == before)

            reveal.isOpen = true
            for step in 1...10 {
                reveal.offset = CGFloat(step) * 6
                settle(window)
            }
            reveal.offset = 0
            reveal.isOpen = false
            settle(window)

            #expect(bodies == drawn)
            let made = PerfCounts.stripTimes - before
            // Each time once a frame at most: the open, ten steps and the close.
            #expect(made > 0)
            #expect(made <= Self.ids.count * 12)
            window.close()
        }

        @Test func theTimesSitAtTheColumnsEdgeLevelWithEachFirstLine() throws {
            let reveal = TimeReveal()
            var frames: [Date: CGRect] = [:]
            reveal.probe = { frames[$0] = $1 }
            let (window, host) = window(reveal, writing: false)
            print("time reveal: host flipped \(host.isFlipped), frame \(host.frame)")
            let texts = textViews(in: host)
            #expect(texts.count == Self.ids.count)
            // Your first message's words, before the swipe.
            let mine = try #require(texts.first)
            let rest = host.convert(mine.bounds, from: mine)
            let bot = texts[1]
            let botRest = host.convert(bot.bounds, from: bot)

            reveal.isOpen = true
            reveal.offset = reveal.width
            settle(window)
            let moved = host.convert(mine.bounds, from: mine)
            let shift = rest.minX - moved.minX
            print("time reveal: bubble shift \(shift) pt for a reveal of \(reveal.width) pt")
            #expect(abs(shift - reveal.width) < 0.5)

            // The Bot's words don't move.
            #expect(host.convert(bot.bounds, from: bot).minX == botRest.minX)

            let ascender = NSFont.systemFont(ofSize: 11.5).ascender
            for (index, item) in Self.items.enumerated() {
                let date = try #require(item.date)
                print("time reveal: row \(index) probed \(frames[date].map { "\($0)" } ?? "nothing")")
                let time = try #require(frames[date])
                let text = texts[index]
                let firstLine = host.convert(NSPoint(x: 0, y: text.firstBaselineOffsetFromTop), from: text).y
                let baseline = time.minY + ascender
                print(
                    "time reveal: row \(index) time \(time.width)×\(time.height) at x \(time.minX)…\(time.maxX), "
                        + "baseline \(baseline) vs first line \(firstLine) (row text top \(host.convert(text.bounds, from: text).minY))"
                )
                // Level with the first line, not the middle of a tall reply.
                #expect(abs(baseline - firstLine) < 1.5)
                // At the column's right edge, inside the strip the bubbles left.
                #expect(abs(time.maxX - Self.column) < 0.5)
                #expect(time.width <= reveal.width)
            }
            window.close()
        }
    }
#endif
