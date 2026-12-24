import CoreGraphics
import Foundation
import Testing

@testable import UsualUI

#if canImport(AppKit)
    import AppKit
#endif

/// A reply's tables on cards of their own: where the reply splits, how wide a card is, what Copy
/// puts on the pasteboard, how a header click sorts and how far the expanded view zooms.
struct TableCardTests {
    private static let table = """
        | | Runs on | Cost |
        | --- | --- | ---: |
        | **pgvector** | our Postgres | nothing extra |
        | **Qdrant** | a server we run | ~$40 a month |
        """

    private func kinds(_ markdown: String) -> [String] {
        ReplySegment.split(MarkdownBlock.parse(markdown)).map {
            switch $0 {
            case .text: "text"
            case .table: "table"
            }
        }
    }

    // MARK: - The split

    @Test func aReplySplitsAroundItsTable() {
        #expect(kinds("Turbopuffer fits best.\n\n\(Self.table)\n\nWant the plan?") == ["text", "table", "text"])
    }

    @Test func aReplyThatsOnlyATableIsOnlyTheCard() {
        #expect(kinds(Self.table) == ["table"])
    }

    @Test func twoTablesInARowAreTwoCards() {
        #expect(kinds("Two:\n\n\(Self.table)\n\n\(Self.table)") == ["text", "table", "table"])
    }

    @Test func aReplyWithNoTableIsOneBubble() {
        let blocks = MarkdownBlock.parse("# Plan\n\nIndex nightly.\n\n- one\n- two\n\n```\ncode\n```")
        #expect(!ReplySegment.hasTable(blocks))
        #expect(ReplySegment.split(blocks) == [.text(blocks)])
    }

    @Test func aTableInAListBreaksOutOfItAndTheListCarriesOnWithItsNumbers() {
        let indented = Self.table.replacingOccurrences(of: "\n", with: "\n   ")
        let segments = ReplySegment.split(MarkdownBlock.parse("1. Options:\n\n   \(indented)\n2. Done\n3. Shipped"))
        #expect(segments.count == 3)
        guard segments.count == 3, case .text(let before) = segments[0], case .table = segments[1],
            case .text(let after) = segments[2]
        else { return }
        #expect(before.contains { if case .listItem("1.", _, _) = $0 { true } else { false } })
        let markers = after.compactMap { if case .listItem(let marker, _, _) = $0 { marker } else { nil } }
        #expect(markers == ["2.", "3."])
    }

    @Test func aTableInACodeFenceStaysCode() {
        let blocks = MarkdownBlock.parse("Here:\n\n```\n\(Self.table)\n```")
        #expect(!ReplySegment.hasTable(blocks))
        #expect(kinds("Here:\n\n```\n\(Self.table)\n```") == ["text"])
    }

    /// It breaks out as a card and loses the quote's bar (`known-issues.md`).
    @Test func aTableInAQuoteBreaksOutOfIt() {
        let quoted = "> Said:\n>\n> " + Self.table.replacingOccurrences(of: "\n", with: "\n> ")
        #expect(kinds(quoted).contains("table"))
    }

    // MARK: - Around the card

    @Test func aCardKeepsItsGapToWhatFollowsItInTheMessage() {
        // A reply ending in a card, then its link chips: 16 pt between, not the stack's 4.
        #expect(MessageParts.tops([100, 40, 20], spacing: 4, afterFirst: SplitReply.cardGap) == [0, 116, 160])
        #expect(MessageParts.tops([100], spacing: 4, afterFirst: SplitReply.cardGap) == [0])
    }

    @Test func anEmptyHeaderIsNamedForVoiceOver() {
        #expect(MarkdownTableView.headerName(AttributedString(""), column: 0) == "Column 1")
        #expect(MarkdownTableView.headerName(AttributedString(" Cost "), column: 2) == "Cost")
    }

    @Test func copiedTabSeparatedTextQuotesACellThatNeedsIt() throws {
        let table = try #require(
            MarkdownBlock.parse("| A | B |\n| --- | --- |\n| say \"hi\" | plain |").compactMap {
                if case .table(let t) = $0 { t } else { nil }
            }.first)
        #expect(table.tsv == "A\tB\n\"say \"\"hi\"\"\"\tplain")
    }

    // MARK: - Find

    @Test @MainActor func findOutlinesThePartsThatHoldTheMatchAndJumpsToTheFirst() {
        let segments = ReplySegment.split(MarkdownBlock.parse("Before Qdrant.\n\n\(Self.table)\n\nAfter."))
        // Only in the card: the card alone is outlined, and the jump lands on it.
        let cost = ReplySegment.found(in: segments) { $0.contains("a month") }
        #expect(cost.outlined == [1] && cost.jump == 1)
        // In the words before it and in the card: both, the jump on the first.
        let qdrant = ReplySegment.found(in: segments) { $0.contains("Qdrant") }
        #expect(qdrant.outlined == [0, 1] && qdrant.jump == 0)
        #expect(ReplySegment.found(in: segments) { $0.contains("After") }.jump == 2)
        // A jump with no phrase (a search result, a link) outlines the first part.
        let none = ReplySegment.found(in: segments, matching: nil)
        #expect(none.outlined == [0] && none.jump == 0)
    }

    // MARK: - The card's width

    /// The Atlas table's columns at their natural widths, as the mockup measured them.
    private let atlas: [CGFloat] = [107, 124, 116, 341]

    /// A card's table, wrapping, takes all it's offered: shared out in whole points, its columns
    /// alone came to a few points short. The card's width itself is measured in `TableCardWidthTests`.
    @Test func aWrappingCardTableTakesAllItsOffered() {
        // Three long columns share 536 pt as 178 each, 2 pt short without the fill.
        let layout = TableFit.card.layout(columns: 3, narrowestIsIdeal: true)
        #expect(layout.placedWidths(ideal: [300, 320, 340], offered: 536).reduce(0, +) == 536)
        #expect(layout.placedWidths(ideal: [300, 320, 340], offered: 537).reduce(0, +) == 537)
        // One that fits keeps its own widths.
        #expect(layout.placedWidths(ideal: [60, 80], offered: 536) == [60, 80])
        // Inline, as in a document, it doesn't.
        let inline = TableFit.inline.layout(columns: 3, narrowestIsIdeal: true)
        #expect(inline.placedWidths(ideal: [300, 300, 300], offered: 538).reduce(0, +) < 538)
    }

    @Test func aColumnTakesTheRoomItNeedsOnACard() {
        // Today's cap of 280 pt no longer holds a column back when there's room.
        #expect(TableLayout.widths(ideal: atlas, capped: false, narrowestIsIdeal: true, offered: 756) == atlas)
        #expect(TableLayout.widths(ideal: atlas, narrowestIsIdeal: true, offered: 756).last == TableLayout.widest)
    }

    // MARK: - Copy

    @Test func copyHasATableForSpreadsheetsAndMarkdownForTextFields() throws {
        let table = try #require(
            MarkdownBlock.parse(Self.table).compactMap { if case .table(let t) = $0 { t } else { nil } }.first)
        let forms = TableClipboard.forms(of: table).map(\.0)
        #expect(forms == [.html, .tabSeparated, .markdown])
        #expect(
            table.tsv == "\tRuns on\tCost\npgvector\tour Postgres\tnothing extra\nQdrant\ta server we run\t~$40 a month"
        )
        #expect(table.html.contains("<th>Runs on</th>"))
        #expect(table.html.contains("<td><b>pgvector</b></td>"))
        #expect(table.html.contains("<td style=\"text-align:right\">~$40 a month</td>"))
        #if canImport(AppKit)
            let pasteboard = NSPasteboard(name: NSPasteboard.Name("TableCardTests-\(UUID().uuidString)"))
            TableClipboard.copy(table.sorted(by: TableSort(column: 2, ascending: true)), to: pasteboard)
            // In the order shown: sorted, numbers first, so Qdrant's ~$40 before pgvector's "nothing extra".
            #expect(pasteboard.string(forType: .string)?.contains("| **Qdrant** |") == true)
            #expect(pasteboard.string(forType: .html)?.contains("<table>") == true)
            let tsv = try #require(pasteboard.string(forType: TableClipboard.tabSeparatedType))
            #expect(tsv.split(separator: "\n")[1].hasPrefix("Qdrant"))
            pasteboard.releaseGlobally()
        #endif
    }

    // MARK: - Sorting

    @Test func aHeaderClickSortsUpThenDownThenBack() {
        var sort: TableSort?
        sort = TableSort.next(after: sort, column: 2)
        #expect(sort == TableSort(column: 2, ascending: true))
        sort = TableSort.next(after: sort, column: 2)
        #expect(sort == TableSort(column: 2, ascending: false))
        sort = TableSort.next(after: sort, column: 2)
        #expect(sort == nil)
        // Another column starts again, ascending.
        #expect(TableSort.next(after: TableSort(column: 1, ascending: false), column: 0)?.ascending == true)
    }

    // MARK: - Zoom

    @Test func zoomStepsThroughTheWindowsLevelsAndStopsAtTheEnds() {
        var zoom = TableZoom(home: Zoom.actualSize)
        #expect(zoom.scale == 1)
        zoom.zoomIn()
        zoom.zoomIn()
        #expect(abs(zoom.scale - 1.25) < 0.001)
        for _ in 0..<10 { zoom.zoomIn() }
        #expect(!zoom.canZoomIn)
        #expect(abs(zoom.scale - 1.5) < 0.001)
        for _ in 0..<10 { zoom.zoomOut() }
        #expect(!zoom.canZoomOut)
        #expect(abs(zoom.scale - 0.8) < 0.001)
        zoom.reset()
        #expect(zoom.isHome && zoom.scale == 1)
        // Opened in a window zoomed to 125 %, the chat's size is the viewer's 100 %.
        var zoomed = TableZoom(home: 4)
        zoomed.zoomIn()
        #expect(abs(zoomed.scale - 1.5 / 1.25) < 0.001)
    }

    @Test func iPhoneOpensAtTheLargestStepWhereEveryColumnFits() {
        #expect(TableZoom.opening { _ in true }.scale == 1)
        #expect(abs(TableZoom.opening { $0 <= 0.95 }.scale - 0.9) < 0.001)
        #expect(abs(TableZoom.opening { _ in false }.scale - 0.8) < 0.001)
    }

    // MARK: - Closing by a click beside the sheet

    @Test func aClickBesideTheSheetClosesButANearMissOrADragDoesnt() {
        let close = CGRect(x: 1028, y: 8, width: 38, height: 38)
        func closes(_ point: CGPoint, moved: CGSize = .zero, pressedAt: TimeInterval? = 10) -> Bool {
            TableClick.closes(at: point, moved: moved, keep: [close], pressedAt: pressedAt, quietSince: 5)
        }
        #expect(closes(CGPoint(x: 10, y: 600)))
        // Within 8 pt of Close: a near miss.
        #expect(!closes(CGPoint(x: 1024, y: 30)))
        #expect(!closes(CGPoint(x: 10, y: 600), moved: CGSize(width: 12, height: 0)))
        // The click that brought the window forward or closed a menu.
        #expect(!closes(CGPoint(x: 10, y: 600), pressedAt: 4))
        #expect(!closes(CGPoint(x: 10, y: 600), pressedAt: nil))
    }

    // MARK: - The expanded view

    @Test func theToolbarStripIsTheViewersButTheTrafficLightsAndItsCloseArent() {
        let lights = [CGRect(x: 20, y: 1030, width: 60, height: 14)]
        let close = CGRect(x: 1028, y: 1004, width: 38, height: 38)
        // Window 1050 pt tall, the content below 998: the strip is 998 and up.
        #expect(ToolbarStrip.takes(CGPoint(x: 166, y: 1024), stripBottom: 998, lights: lights, keep: [close]))
        #expect(!ToolbarStrip.takes(CGPoint(x: 166, y: 990), stripBottom: 998, lights: lights, keep: [close]))
        #expect(!ToolbarStrip.takes(CGPoint(x: 30, y: 1036), stripBottom: 998, lights: lights, keep: [close]))
        // On Close, and in the near-miss band around it.
        #expect(!ToolbarStrip.takes(CGPoint(x: 1040, y: 1020), stripBottom: 998, lights: lights, keep: [close]))
        #expect(!ToolbarStrip.takes(CGPoint(x: 1022, y: 1020), stripBottom: 998, lights: lights, keep: [close]))
        // A click closes on its release; a drag, or a press that brought the window forward, doesn't.
        #expect(ToolbarStrip.closes(moved: .zero, pressedAt: 10, quietSince: 5))
        #expect(!ToolbarStrip.closes(moved: CGSize(width: 12, height: 0), pressedAt: 10, quietSince: 5))
        #expect(!ToolbarStrip.closes(moved: .zero, pressedAt: 10, quietSince: 10))
        #expect(!ToolbarStrip.closes(moved: .zero, pressedAt: 0, quietSince: 0))
    }

    @Test func keysScrollTheRowsAndStopAtTheEnds() {
        let place = Scrolled.Place(offset: 100, visible: 500, content: 1300)
        #expect(Scrolled.target(.lineDown, from: place, line: 40) == 140)
        #expect(Scrolled.target(.lineUp, from: place, line: 40) == 60)
        #expect(Scrolled.target(.pageDown, from: place, line: 40) == 560)
        #expect(Scrolled.target(.pageUp, from: place, line: 40) == 0)
        #expect(Scrolled.target(.bottom, from: place, line: 40) == 800)
        #expect(Scrolled.target(.top, from: place, line: 40) == 0)
        #expect(
            Scrolled.target(.pageDown, from: Scrolled.Place(offset: 700, visible: 500, content: 1300), line: 40) == 800)
        #if os(macOS)
            #expect(TableViewer.step(keyCode: 49, shift: false) == .pageDown)
            #expect(TableViewer.step(keyCode: 49, shift: true) == .pageUp)
            #expect(TableViewer.step(keyCode: 125, shift: false) == .lineDown)
            #expect(TableViewer.step(keyCode: 119, shift: false) == .bottom)
            #expect(TableViewer.step(keyCode: 0, shift: false) == nil)
        #endif
    }

    @Test func aDownwardSwipeClosesTheTableOnlyAtTheTop() {
        let down = CGSize(width: 4, height: 160)
        #expect(TableViewer.swipeCloses(offset: 0, translation: down))
        // Still reading further down: the same swipe scrolls, and the table stays open.
        #expect(!TableViewer.swipeCloses(offset: 40, translation: down))
        // A short pull, or a sideways one, doesn't close.
        #expect(!TableViewer.swipeCloses(offset: 0, translation: CGSize(width: 0, height: 80)))
        #expect(!TableViewer.swipeCloses(offset: 0, translation: CGSize(width: 180, height: 140)))
        // A scroll that begins lower and ends at the top stays open: the offset is the start.
        var scroll = TableSwipeClose()
        scroll.moved(offset: 80)
        scroll.moved(offset: 0)
        let scrolledClosed = scroll.ended(translation: down)
        #expect(!scrolledClosed)
        var top = TableSwipeClose()
        top.moved(offset: 0)
        let topClosed = top.ended(translation: down)
        #expect(topClosed)
    }

    @Test func theRoutinesBadgeSaysHowManyNeedYou() {
        #expect(routinesBadgeSpoken(0) == "")
        #expect(routinesBadgeSpoken(1) == "1 routine needs you")
        #expect(routinesBadgeSpoken(2) == "2 routines need you")
    }
}
