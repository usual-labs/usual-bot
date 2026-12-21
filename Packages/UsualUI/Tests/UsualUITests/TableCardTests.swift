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

    @Test func aTableInAListBreaksOutOfIt() {
        let kinds = kinds("- Options:\n\n  \(Self.table.replacingOccurrences(of: "\n", with: "\n  "))\n- Done")
        #expect(kinds.contains("table"))
    }

    // MARK: - Find

    @Test func findOutlinesThePartThatHoldsTheMatch() {
        let segments = ReplySegment.split(MarkdownBlock.parse("Before.\n\n\(Self.table)\n\nAfter."))
        #expect(ReplySegment.found(in: segments) { $0.contains("Qdrant") } == 1)
        #expect(ReplySegment.found(in: segments) { $0.contains("After") } == 2)
        // A jump with no phrase (a search result, a link) outlines the first part.
        #expect(ReplySegment.found(in: segments, matching: nil) == 0)
    }

    // MARK: - The card's width

    /// The Atlas table's columns at their natural widths, as the mockup measured them.
    private let atlas: [CGFloat] = [107, 124, 116, 341]

    /// The card's width: the table's, plus the bubbles' 12 pt either side.
    private func card(_ natural: [CGFloat], column: CGFloat) -> CGFloat {
        let inside = column - 24
        let widths = TableLayout.widths(ideal: natural, capped: false, narrowestIsIdeal: true, offered: inside)
        return TableLayout.widened(widths, to: Theme.bubbleWidth - 24, offered: inside).reduce(0, +) + 24
    }

    @Test func aCardIsAsWideAsItsTableNeeds() {
        // 1100 pt window: a 780 pt column. 1500 pt: the column's 960 pt cap.
        #expect(card(atlas, column: 780) == 712)
        #expect(card(atlas, column: 960) == 712)
    }

    @Test func aNarrowTableStillGetsABubblesWidth() {
        #expect(card([60, 80], column: 780) == Theme.bubbleWidth)
        #expect(card([60, 80], column: 960) == Theme.bubbleWidth)
        // A window too narrow for that: the card keeps to the column.
        #expect(card([60, 80], column: 400) == 400)
    }

    @Test func aWideTableTakesTheColumnBeforeWrapping() {
        let wide: [CGFloat] = [110, 150, 100, 90, 100, 120, 380]  // 1050 pt at natural width
        #expect(card(wide, column: 780) <= 780)
        // Shared out in whole points, so it can fall a point or two short of the column.
        #expect(card(wide, column: 960) > 955)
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
}
