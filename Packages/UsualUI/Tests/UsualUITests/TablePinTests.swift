import CoreGraphics
import Foundation
import Testing

@testable import UsualUI

/// iPhone's wide table: a pinned first column, fades by scroll, and the hold menu's table group.
/// Decisions are pure, so nothing here scrolls or sleeps.
struct TablePinTests {
    // MARK: - When the first column pins

    @Test func aTableWhoseMinimumsFitIsNotPinned() {
        #expect(!TablePin.pins(scrolling: false, macRules: false))
    }

    @Test func aTableTooWideToFitPinsItsFirstColumnOnIPhone() {
        #expect(TablePin.pins(scrolling: true, macRules: false))
    }

    @Test func macRulesNeverPin() {
        #expect(!TablePin.pins(scrolling: true, macRules: true))
        #expect(!TablePin.pins(scrolling: false, macRules: true))
    }

    // MARK: - The pinned column's width

    @Test func underTheCapThePinnedColumnKeepsItsNaturalWidth() {
        #expect(TablePin.columnWidth(natural: 107, innerWidth: 342) == 107)
    }

    @Test func overTheCapThePinnedColumnStopsAtFortyPercent() {
        #expect(TablePin.columnWidth(natural: 200, innerWidth: 342) == 342 * 0.4)
    }

    @Test func theCapScalesWithTheOfferedWidth() {
        #expect(TablePin.columnWidth(natural: 400, innerWidth: 342) == 342 * 0.4)
        #expect(TablePin.columnWidth(natural: 400, innerWidth: 500) == 500 * 0.4)
        #expect(TablePin.cap(innerWidth: 342) == 342 * 0.4)
    }

    /// Scrolling, a first column wider than the cap is held there; the others keep their widths.
    @Test func theLayoutHoldsTheFirstColumnAtTheCap() {
        var layout = TableFit.cardAtLeast(minimumWidth: 560).layout(
            columns: 4, narrowestIsIdeal: false, scrolling: true, inset: 14)
        layout.firstColumnCap = TablePin.cap(innerWidth: 342)
        let widths = layout.placedWidths(ideal: [200, 124, 116, 280], offered: nil)
        #expect(widths[0] == TablePin.cap(innerWidth: 342))
        #expect(Array(widths.dropFirst()) == [124, 116, 280])
        // Under the cap, today's scrolled widths.
        layout.firstColumnCap = TablePin.cap(innerWidth: 342)
        #expect(layout.placedWidths(ideal: [107, 124, 116, 280], offered: nil)[0] == 107)
        // No cap: today's widths, even past 40 %.
        layout.firstColumnCap = nil
        #expect(layout.placedWidths(ideal: [200, 124, 116, 280], offered: nil)[0] == 200)
    }

    // MARK: - Row heights

    @Test func theSameWidthsGiveTheSameRowHeightsWithAndWithoutThePin() {
        let widths: [CGFloat] = [107, 124, 116, 280]
        let cells: [[CGFloat]] = [
            [22, 22, 22, 22],
            [40, 56, 40, 72],
            [40, 40, 40, 56],
        ]
        let without = TableLayout.rowHeights(cellHeights: cells)
        var layout = TableFit.cardAtLeast(minimumWidth: 560).layout(
            columns: 4, narrowestIsIdeal: false, scrolling: true, inset: 14)
        layout.firstColumnCap = nil
        #expect(layout.placedWidths(ideal: widths, offered: nil) == widths)
        layout.firstColumnCap = 200
        #expect(layout.placedWidths(ideal: widths, offered: nil) == widths)
        #expect(TableLayout.rowHeights(cellHeights: cells) == without)
        #expect(without == [22, 72, 56])
    }

    // MARK: - Fades by scroll position

    @Test func atRestOnlyTheRightFadeShows() {
        let edges = TablePin.fades(offset: 0, content: 800, container: 370)
        #expect(!edges.left && edges.right)
    }

    @Test func midScrollBothFadesShow() {
        let edges = TablePin.fades(offset: 80, content: 800, container: 370)
        #expect(edges.left && edges.right)
    }

    @Test func atTheEndOnlyTheLeftFadeShows() {
        let edges = TablePin.fades(offset: 430, content: 800, container: 370)
        #expect(edges.left && !edges.right)
    }

    @Test func backAtTheStartOnlyTheRightFadeShows() {
        let edges = TablePin.fades(offset: 0, content: 800, container: 370)
        #expect(!edges.left && edges.right)
        let almost = TablePin.fades(offset: 0.5, content: 800, container: 370)
        #expect(!almost.left && almost.right)
    }

    @Test func iPhoneFadesAreThirtyTwoAndTwentyEightPoints() {
        #expect(TablePin.rightFadeWidth == 32)
        #expect(TablePin.leftFadeWidth == 28)
        #expect(TablePin.rightSolidFrom == 0.58)
        #expect(TablePin.leftSolidThrough == 0.20)
    }

    // MARK: - The Mac's fade

    @Test func theMacFadeStaysInsetPlusThirtySix() {
        #expect(TablePin.macFadeWidth(inset: 14) == 50)
        #expect(TablePin.macFadeWidth(inset: 0) == 36)
        #expect(TablePin.macFadeWidth(inset: 12) == 48)
    }

    // MARK: - Which table a hold landed on

    @Test func aHoldOnATablePicksThatCard() {
        let first = CGRect(x: 16, y: 100, width: 370, height: 180)
        let second = CGRect(x: 16, y: 320, width: 370, height: 180)
        #expect(TableHold.card(at: CGPoint(x: 40, y: 140), frames: [first, second]) == 0)
        #expect(TableHold.card(at: CGPoint(x: 40, y: 360), frames: [first, second]) == 1)
        #expect(TableHold.card(at: CGPoint(x: 40, y: 40), frames: [first, second]) == nil)
    }

    @Test func aHoldOnTheReplysWordsIsNotATable() {
        let card = CGRect(x: 16, y: 200, width: 370, height: 160)
        #expect(TableHold.card(at: CGPoint(x: 40, y: 80), frames: [card]) == nil)
    }

    // MARK: - Menu groups

    @Test func aHoldOnATablePutsCopyTableAndExpandFirst() {
        #expect(
            TableHold.groupTitles(onTable: true, canExpand: true)
                == [["Copy Table", "Expand"]])
        #expect(TableHold.menuGroups(onTable: true) == ["table", "answer", "words", "rewind"])
        #expect(TableHold.copyTableSymbol == "tablecells")
        #expect(TableHold.expandSymbol == "arrow.up.left.and.arrow.down.right")
    }

    @Test func aHoldElsewhereKeepsTodaysGroups() {
        #expect(TableHold.groupTitles(onTable: false, canExpand: true) == [])
        #expect(TableHold.menuGroups(onTable: false) == ["answer", "words", "rewind"])
    }

    @Test func expandIsLeftOutWhenNothingShowsTheViewer() {
        #expect(TableHold.groupTitles(onTable: true, canExpand: false) == [["Copy Table"]])
    }
}

#if canImport(UIKit)
    import UIKit

    extension TablePinTests {
        @Test func theMenusCopyTablePutsTheSameItemsOnThePasteboardAsTheCard() throws {
            let table = try #require(
                MarkdownBlock.parse(
                    "| A | B |\n| --- | --- |\n| 1 | 2 |"
                ).compactMap { if case .table(let t) = $0 { t } else { nil } }.first)
            let cardBoard = UIPasteboard(name: UIPasteboard.Name("card-\(UUID().uuidString)"), create: true)!
            let menuBoard = UIPasteboard(name: UIPasteboard.Name("menu-\(UUID().uuidString)"), create: true)!
            TableClipboard.copy(table, to: cardBoard)
            TableHold.copy(table, to: menuBoard)
            #expect(cardBoard.items.count == menuBoard.items.count)
            #expect(cardBoard.items.first?.keys.sorted() == menuBoard.items.first?.keys.sorted())
            for key in cardBoard.items.first?.keys ?? [:].keys {
                #expect(
                    String(describing: cardBoard.items.first?[key] ?? "")
                        == String(describing: menuBoard.items.first?[key] ?? ""))
            }
        }
    }
#endif

#if canImport(AppKit)
    import AppKit

    extension TablePinTests {
        @Test func theMenusCopyTablePutsTheSameItemsOnThePasteboardAsTheCardOnTheMac() throws {
            let table = try #require(
                MarkdownBlock.parse(
                    "| A | B |\n| --- | --- |\n| 1 | 2 |"
                ).compactMap { if case .table(let t) = $0 { t } else { nil } }.first)
            let cardBoard = NSPasteboard(name: NSPasteboard.Name("TablePinCard-\(UUID().uuidString)"))
            let menuBoard = NSPasteboard(name: NSPasteboard.Name("TablePinMenu-\(UUID().uuidString)"))
            TableClipboard.copy(table, to: cardBoard)
            TableHold.copy(table, to: menuBoard)
            #expect(cardBoard.string(forType: .string) == menuBoard.string(forType: .string))
            #expect(cardBoard.string(forType: .html) == menuBoard.string(forType: .html))
            #expect(
                cardBoard.string(forType: TableClipboard.tabSeparatedType)
                    == menuBoard.string(forType: TableClipboard.tabSeparatedType))
            cardBoard.releaseGlobally()
            menuBoard.releaseGlobally()
        }
    }
#endif
