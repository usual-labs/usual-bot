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

    /// A narrow table stretched to its reply's width: the extra is shared in proportion to the
    /// columns, not all given to the last (#252's room table drew 142 / 63 / 317).
    @Test func aStretchedTableSharesTheExtraAcrossItsColumns() {
        let widened = TableLayout.widened([142, 63, 137], to: 522, offered: 522)
        #expect(widened == [216, 96, 210])
        #expect(widened.reduce(0, +) == 522)
        // One that already fills or overflows keeps its widths.
        #expect(TableLayout.widened([300, 300], to: 522, offered: 522) == [300, 300])
        #expect(TableLayout.widened([261, 261], to: 522, offered: 522) == [261, 261])
        // The expanded view's last column still takes all of it.
        #expect(TableLayout.widened([142, 63, 137], to: .infinity, offered: 522, toLast: true) == [142, 63, 317])
        // Offered less than it'd be widened to, it's widened only as far as it's offered.
        #expect(TableLayout.widened([100, 100], to: 560, offered: 370).reduce(0, +) == 370)
    }

    /// A squeezed column stays as wide as its longest word, so no word breaks mid-letter.
    @Test @MainActor func aSqueezedColumnKeepsItsLongestWordWhole() throws {
        let table = try #require(
            MarkdownBlock.parse(
                "| Word | Note |\n| --- | --- |\n| Internationalisation | a long note about what it means here |"
            ).compactMap { if case .table(let t) = $0 { t } else { nil } }.first)
        let word = TableWords.longestWord(AttributedString("Internationalisation"), size: 15, bold: false)
        let minimums = TableWordMinimums.minimums(of: table, size: 15, gap: TableLayout.gap, arrow: 0)
        #expect(minimums[0] >= word + TableLayout.gap)
        // Short words keep today's narrowest.
        #expect(minimums[1] == TableLayout.narrowest)
        let widths = TableLayout.widths(
            ideal: [400, 400], minimums: minimums, narrowestIsIdeal: false, offered: 200)
        #expect(widths[0] >= word + TableLayout.gap)
        // A column wider than its longest word still wraps.
        #expect(widths[1] < 400)
    }

    /// A column held at its longest word leaves the others less, rather than the table running
    /// past what it's offered.
    @Test func aColumnHeldAtItsWordNarrowsTheOthers() {
        #expect(
            TableLayout.fitted(ideal: [160, 300], minimum: [156, 90], into: 270, narrowsOthers: true) == [156, 114])
        #expect(
            TableLayout.fitted(ideal: [60, 300, 300], minimum: [60, 200, 90], into: 400, narrowsOthers: true)
                == [60, 200, 140])
        // Minimums that don't fit: each at its minimum, and the card scrolls.
        #expect(
            TableLayout.fitted(ideal: [300, 300], minimum: [200, 200], into: 300, narrowsOthers: true) == [200, 200])
    }

    /// The expanded view lays its columns out as it always has: the others keep their share, and
    /// the last column takes what's over.
    @Test @MainActor func theExpandedViewKeepsItsWidths() {
        let held = TableMeasures.Columns(minimums: [156, 90], naturals: [160, 300])
        #expect(TableMeasures.widths(held, in: 270) == [156, 135])
        let narrow = TableMeasures.Columns(minimums: [90, 63, 90], naturals: [142, 63, 137])
        #expect(TableMeasures.widths(narrow, in: 522) == [142, 63, 317])
    }

    /// The Mac's rules for a reply's table, and iPhone's, which are as they were: the last column
    /// takes a stretch, and a column narrows to 90 pt whatever its words.
    private func replyLayout(mac: Bool, minimums: [CGFloat]? = nil, narrowestIsIdeal: Bool = false) -> TableLayout {
        var layout = TableFit.cardAtLeast(minimumWidth: 560).layout(
            columns: 3, narrowestIsIdeal: narrowestIsIdeal, inset: 14)
        layout.sharesStretch = mac
        layout.keepsWordsWhole = mac
        layout.minimums = minimums
        return layout
    }

    /// A 402 pt iPhone's card has 342 pt for its table. These are the demo's "Check" table and
    /// three long words, measured at iPhone's 18 pt.
    @Test func iPhoneTablesKeepTheirWidths() {
        let check: [CGFloat] = [130, 91, 62]
        #expect(replyLayout(mac: false).placedWidths(ideal: check, offered: 342) == [130, 91, 121])
        #expect(replyLayout(mac: true).placedWidths(ideal: check, offered: 342) == [157, 109, 76])

        let words: [CGFloat] = [174, 153, 170]
        // iPhone: each column at 90 pt fits, so the card doesn't scroll, and the columns share it.
        #expect(
            replyLayout(mac: false, minimums: words, narrowestIsIdeal: true).placedWidths(ideal: words, offered: nil)
                == [90, 90, 90])
        #expect(replyLayout(mac: false, minimums: words).placedWidths(ideal: words, offered: 342) == [114, 114, 114])
        // The Mac's rule: the words don't fit, so the card scrolls.
        #expect(
            replyLayout(mac: true, minimums: words, narrowestIsIdeal: true).placedWidths(ideal: words, offered: nil)
                == words)
        #if os(iOS)
            #expect(!TableLayout.macRules)
        #else
            #expect(TableLayout.macRules)
        #endif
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
        let scroll = TableSwipeClose()
        scroll.moved(offset: 80)
        scroll.moved(offset: 0)
        let scrolledClosed = scroll.ended(translation: down)
        #expect(!scrolledClosed)
        let top = TableSwipeClose()
        top.moved(offset: 0)
        let topClosed = top.ended(translation: down)
        #expect(topClosed)
    }

    @Test func theRoutinesButtonSaysHowManyNeedYou() {
        #expect(routinesSpoken(0) == "Routines")
        #expect(routinesSpoken(1) == "Routines, 1 needs you")
        #expect(routinesSpoken(2) == "Routines, 2 need you")
    }
}
