import CoreGraphics
import Testing

@testable import HermesKit
@testable import UsualUI

#if os(macOS)

    /// The drop, applied to rows of one height. Rows go only past `reach + 2` screens, and
    /// then only down to `reach + 1`. A chat left at its end must settle. Nothing fills in.
    struct RowsBackScreensTests {
        private let heights: [CGFloat] = [20, 60, 140, 300, 600]
        private let windows: [CGFloat] = [500, 800, 1_400]
        private let reach: CGFloat = 3

        @Test func anIdleChatAtItsEndSettles() {
            for height in heights {
                for window in windows {
                    for start in [0, 80, 200] {
                        let settled = settle(row: height, window: window, start: start)
                        #expect(
                            settled.fixed, "row \(height) window \(window) start \(start): \(settled.starts.suffix(8))")
                        let built = CGFloat(settled.built) * height
                        let bound = (1 + RowsBack.drop(reach: reach)) * window + height
                        #expect(
                            built <= bound || settled.start == 0,
                            "row \(height) window \(window): built \(built) over \(bound)")
                    }
                }
            }
        }

        /// The same decisions `ConversationScroll.apply` takes, against a window and a fake viewport.
        /// `apply` itself is private to the view; these call what it calls, in that order.
        @Test func arrivingAtTheEndByScrollingDropsOnlyPastTheKeptScreens() {
            var harness = Harness(row: 40, height: 800, builtFrom: 40)
            harness.scroll(to: 200)
            harness.scrollToEnd()
            #expect(harness.state.followsEnd)
            let asked = harness.state.takeKeptScreensAsk()
            #expect(asked)
            let firstOnScreen = harness.firstOnScreen()
            harness.trimIfAsked(asked: asked)
            #expect(harness.start > 40)
            #expect(harness.start <= firstOnScreen)
        }

        @Test func scrollingUpSixtyPointsAndBackKeepsTheRowsOnScreen() {
            var harness = Harness(row: 40, height: 800, builtFrom: 80)
            let before = harness.start
            harness.scroll(to: harness.end - 60)
            harness.scrollToEnd()
            let asked = harness.state.takeKeptScreensAsk()
            #expect(asked)
            let firstOnScreen = harness.firstOnScreen()
            harness.trimIfAsked(asked: asked)
            #expect(harness.start >= before)
            #expect(harness.start <= firstOnScreen)
        }

        @Test func afterADropAHardScrollUpStillReachesTheFirstMessage() {
            var harness = Harness(row: 40, height: 800, builtFrom: 0)
            harness.scroll(to: 400)
            harness.scrollToEnd()
            let asked = harness.state.takeKeptScreensAsk()
            #expect(asked)
            let firstOnScreen = harness.firstOnScreen()
            harness.trimIfAsked(asked: asked)
            #expect(harness.start > 0)
            #expect(harness.start <= firstOnScreen)
            var pages = 0
            while harness.window.showEarlier(TranscriptWindow.page, in: harness.items) { pages += 1 }
            #expect(pages > 1)
            #expect(harness.window.start(in: harness.items) == 0)
        }

        @Test func touchingTheScrollDuringADropDropsNothing() {
            var harness = Harness(row: 20, height: 800, builtFrom: 0)
            harness.scrollToEnd()
            #expect(harness.state.mayDropRowsAbove())
            let start = harness.start
            _ = harness.state.scrollingByHand(true, touching: true)
            let drop = harness.state.mayDropRowsAbove()
            #expect(!drop)
            harness.trimIfAsked(asked: drop)
            #expect(harness.start == start)
        }

        /// Coming back to the end keeps every row that meets the fold.
        @Test func comingBackKeepsTheRowsOnScreen() {
            let window: CGFloat = 800
            let row: CGFloat = 20
            let count = 400
            let built = count
            let content = CGFloat(built) * row
            let fold = content - window
            let rows = (0..<count).map { (id: $0, bottom: CGFloat($0 + 1) * row) }
            let kept = RowsBack.firstKept(
                rows: rows, fold: fold, screen: window, screens: RowsBack.kept(reach: reach))
            let firstOnScreen = rows.first { $0.bottom > fold }?.id ?? 0
            #expect(kept != nil)
            #expect((kept ?? 0) <= firstOnScreen)
        }

        /// A hidden chat's drop still keeps `reach + 1` screens, so a shown-again fill has a
        /// screen of room before the kept screens. The drop itself is the hidden path.
        @Test func keepingOnlyTheReachLeavesNoScreenPastTheRefill() {
            let window: CGFloat = 800
            for row: CGFloat in [20, 60, 140] {
                let real = hiddenDrop(row: row, window: window, start: 80, kept: RowsBack.kept(reach: reach))
                let realAbove = CGFloat(real.built) * row - window
                #expect(
                    realAbove >= window * (reach + 1) - row,
                    "real keep row \(row) left \(realAbove)")
            }
        }

        private func hiddenDrop(row: CGFloat, window: CGFloat, start: Int, kept: CGFloat) -> (
            built: Int, start: Int
        ) {
            let items = (0..<480).map { TranscriptItem(id: $0, content: .assistant("\($0)")) }
            var transcript = TranscriptWindow()
            transcript.reset(items)
            while transcript.start(in: items) > start, transcript.showEarlier(TranscriptWindow.page, in: items) {}
            let from = transcript.start(in: items)
            let content = CGFloat(items.count - from) * row
            let end = max(content - window, 0)
            let rows = (from..<items.count).map { (id: $0, bottom: CGFloat($0 - from + 1) * row) }
            if let id = RowsBack.firstKept(rows: rows, fold: end, screen: window, screens: kept) {
                _ = transcript.keep(from: id, in: items)
            }
            let now = transcript.start(in: items)
            return (items.count - now, now)
        }

        private func settle(row: CGFloat, window: CGFloat, start: Int, kept: CGFloat? = nil) -> (
            fixed: Bool, starts: [Int], built: Int, start: Int
        ) {
            let keptScreens = kept ?? RowsBack.kept(reach: reach)
            let items = (0..<480).map { TranscriptItem(id: $0, content: .assistant("\($0)")) }
            var transcript = TranscriptWindow()
            transcript.reset(items)
            while transcript.start(in: items) > start, transcript.showEarlier(TranscriptWindow.page, in: items) {}
            var state = ConversationScrollState(reach: reach)
            var starts: [Int] = []
            for _ in 0..<300 {
                let from = transcript.start(in: items)
                let built = items.count - from
                let content = CGFloat(built) * row
                let end = max(content - window, 0)
                _ = state.update(.init(contentHeight: content, height: window, offset: end))
                starts.append(from)
                let asked = state.takeKeptScreensAsk()
                if asked || state.mayDropRowsAbove() {
                    let rows = (from..<items.count).map { (id: $0, bottom: CGFloat($0 - from + 1) * row) }
                    if let id = RowsBack.firstKept(rows: rows, fold: end, screen: window, screens: keptScreens) {
                        _ = transcript.keep(from: id, in: items)
                    }
                }
            }
            let tail = Array(starts.suffix(8))
            let from = transcript.start(in: items)
            return (Set(tail).count == 1, starts, items.count - from, from)
        }

        /// A window, a scroll state and rows of one height, driven the way `apply` drives them.
        private struct Harness {
            let row: CGFloat
            let windowHeight: CGFloat
            let items: [TranscriptItem]
            var window = TranscriptWindow()
            var state = ConversationScrollState(reach: 3)

            init(row: CGFloat, height: CGFloat, builtFrom: Int) {
                self.row = row
                self.windowHeight = height
                self.items = (0..<480).map { TranscriptItem(id: $0, content: .assistant("\($0)")) }
                window.reset(items)
                while window.start(in: items) > builtFrom, window.showEarlier(TranscriptWindow.page, in: items) {}
                scrollToEnd()
            }

            var start: Int { window.start(in: items) }
            var built: Int { items.count - start }
            var content: CGFloat { CGFloat(built) * row }
            var end: CGFloat { max(content - windowHeight, 0) }

            mutating func scroll(to offset: CGFloat) {
                _ = state.scrollingByHand(true)
                _ = state.update(.init(contentHeight: content, height: windowHeight, offset: offset))
                _ = state.scrollingByHand(false)
                _ = state.update(.init(contentHeight: content, height: windowHeight, offset: offset))
            }

            mutating func scrollToEnd() {
                scroll(to: end)
            }

            mutating func trimIfAsked(asked: Bool) {
                guard asked else { return }
                let rows = (start..<items.count).map { (id: $0, bottom: CGFloat($0 - start + 1) * row) }
                if let id = RowsBack.firstKept(
                    rows: rows, fold: end, screen: windowHeight, screens: RowsBack.kept(reach: 3))
                {
                    _ = window.keep(from: id, in: items)
                }
            }

            func firstOnScreen() -> Int {
                let fold = end
                let rows = (start..<items.count).map { (id: $0, bottom: CGFloat($0 - start + 1) * row) }
                return rows.first(where: { $0.bottom > fold })?.id ?? start
            }
        }
    }
#endif
