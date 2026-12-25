import CoreGraphics
import Foundation
import Testing

@testable import UsualUI

/// A wide table's fades by scroll, the hold menu's table group, and that a scrolling
/// first column keeps its natural width. Layout decisions are pure; the iPhone frame
/// test hosts one card.
@Suite(.serialized, .timeLimit(.minutes(6))) struct TableFadesTests {
    // MARK: - Fades by scroll position

    @Test func atRestOnlyTheRightFadeShows() {
        let edges = TableFades.fades(offset: 0, content: 800, container: 370)
        #expect(!edges.left && edges.right)
    }

    @Test func midScrollBothFadesShow() {
        let edges = TableFades.fades(offset: 80, content: 800, container: 370)
        #expect(edges.left && edges.right)
    }

    @Test func atTheEndOnlyTheLeftFadeShows() {
        let edges = TableFades.fades(offset: 430, content: 800, container: 370)
        #expect(edges.left && !edges.right)
    }

    @Test func backAtTheStartOnlyTheRightFadeShows() {
        let edges = TableFades.fades(offset: 0, content: 800, container: 370)
        #expect(!edges.left && edges.right)
        let almost = TableFades.fades(offset: 0.5, content: 800, container: 370)
        #expect(!almost.left && almost.right)
    }

    @Test func iPhoneFadesAreThirtyTwoPointsAndTheLeftMirrorsTheRight() {
        #expect(TableFades.rightFadeWidth == 32)
        #expect(TableFades.leftFadeWidth == TableFades.rightFadeWidth)
        #expect(TableFades.solidFrom == 0.58)
    }

    // MARK: - The Mac's fade

    @Test func theMacFadeStaysInsetPlusThirtySix() {
        #expect(TableFades.macFadeWidth(inset: 14) == 50)
        #expect(TableFades.macFadeWidth(inset: 0) == 36)
        #expect(TableFades.macFadeWidth(inset: 12) == 48)
    }

    /// Scrolling, a first column wider than 40 % of the card keeps its natural width, as the
    /// other columns do.
    @Test func aTooWideIPhoneTablesFirstColumnIsNotCapped() {
        var layout = TableFit.cardAtLeast(minimumWidth: 560).layout(
            columns: 4, narrowestIsIdeal: false, scrolling: true, inset: 14)
        layout.sharesStretch = false
        layout.keepsWordsWhole = false
        let widths = layout.placedWidths(ideal: [200, 124, 116, 280], offered: nil)
        #expect(widths[0] == 200, "first column width \(widths[0]), not its natural 200")
        #expect(Array(widths.dropFirst()) == [124, 116, 280])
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

#if os(iOS)
    import SwiftUI
    import UIKit

    extension TableFadesTests {
        /// A too-wide table on iPhone: the first column's window frame moves by the scroll
        /// offset, and its width is not held at 40 % of the card.
        @Test @MainActor func aTooWideTablesFirstColumnScrollsWithTheRestAndIsNotCapped() async throws {
            let table = try #require(
                MarkdownBlock.parse(
                    """
                    | InternationalisationHost | Region | Owner | State | Since | Cost | Notes |
                    | --- | --- | --- | --- | --- | --- | --- |
                    | web-1 | Frankfurt | Platform | Running | Spring | $1200 | night |
                    """
                ).compactMap { if case .table(let t) = $0 { t } else { nil } }.first)
            let host = WideTableHostedCard(table: table, width: 370)
            defer { host.close() }

            try await poll("the wide table to lay out and scroll") {
                host.layout()
                return host.scrollView() != nil && host.header("InternationalisationHost") != nil
            }

            let header = try #require(host.header("InternationalisationHost"))
            let before = header.accessibilityFrame
            let cap = 0.4 * max(0, host.width - 2 * 14)
            #expect(
                before.width > cap + 1,
                "first column width \(before.width) is held at the 40 % cap \(cap)")

            let scroll = try #require(host.scrollView())
            let offset: CGFloat = 80
            scroll.contentOffset.x = offset
            try await poll("the first column to move with the scroll") {
                host.layout()
                guard let moved = host.header("InternationalisationHost") else { return false }
                return abs((before.minX - moved.accessibilityFrame.minX) - offset) < 2
            }
            let after = try #require(host.header("InternationalisationHost")).accessibilityFrame
            #expect(
                abs((before.minX - after.minX) - offset) < 2,
                "first column moved \(before.minX - after.minX), scroll offset \(offset)")
        }
    }

    @MainActor private final class WideTableHostedCard {
        let width: CGFloat
        private let window: UIWindow
        private let root: UIViewController

        init(table: MarkdownTable, width: CGFloat) {
            self.width = width
            let view = TableCard(table: table)
                .environment(\.accessibilityEnabled, true)
                .frame(width: width, alignment: .leading)
            let root = UIHostingController(rootView: view)
            var scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            let until = Date().addingTimeInterval(2)
            while scene == nil, Date() < until {
                RunLoop.main.run(until: Date().addingTimeInterval(0.05))
                scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            }
            let window: UIWindow
            if let scene {
                window = UIWindow(windowScene: scene)
            } else {
                window = UIWindow(frame: CGRect(x: 0, y: 0, width: width, height: 600))
            }
            window.rootViewController = root
            window.makeKeyAndVisible()
            root.view.layoutIfNeeded()
            self.window = window
            self.root = root
        }

        func close() {
            window.isHidden = true
            window.rootViewController = nil
        }

        func layout() {
            root.view.setNeedsLayout()
            root.view.layoutIfNeeded()
        }

        func scrollView() -> UIScrollView? {
            func walk(_ view: UIView) -> UIScrollView? {
                if let scroll = view as? UIScrollView, scroll.contentSize.width > scroll.bounds.width + 1 {
                    return scroll
                }
                for child in view.subviews {
                    if let found = walk(child) { return found }
                }
                return nil
            }
            return walk(root.view)
        }

        func header(_ name: String) -> NSObject? {
            var seen = Set<ObjectIdentifier>()
            return element(in: root.view, name: name, seen: &seen)
        }

        private func element(in root: Any, name: String, seen: inout Set<ObjectIdentifier>) -> NSObject? {
            guard let object = root as? NSObject, seen.insert(ObjectIdentifier(object)).inserted else { return nil }
            if object.accessibilityLabel == name { return object }
            let count = object.accessibilityElementCount()
            if count != NSNotFound && count > 0 {
                for index in 0..<count {
                    if let child = object.accessibilityElement(at: index),
                        let found = element(in: child, name: name, seen: &seen)
                    {
                        return found
                    }
                }
            }
            if let view = object as? UIView {
                for child in view.subviews {
                    if let found = element(in: child, name: name, seen: &seen) { return found }
                }
            }
            return nil
        }
    }
#endif

#if canImport(UIKit)
    import UIKit

    extension TableFadesTests {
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

    extension TableFadesTests {
        @Test func theMenusCopyTablePutsTheSameItemsOnThePasteboardAsTheCardOnTheMac() throws {
            let table = try #require(
                MarkdownBlock.parse(
                    "| A | B |\n| --- | --- |\n| 1 | 2 |"
                ).compactMap { if case .table(let t) = $0 { t } else { nil } }.first)
            let cardBoard = NSPasteboard(name: NSPasteboard.Name("TableFadesCard-\(UUID().uuidString)"))
            let menuBoard = NSPasteboard(name: NSPasteboard.Name("TableFadesMenu-\(UUID().uuidString)"))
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
