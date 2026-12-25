import CoreGraphics
import Foundation
import SwiftUI

#if canImport(AppKit)
    import AppKit
#endif
#if canImport(UIKit)
    import UIKit
#endif

/// Which table a hold landed on, and the menu group that hold adds.
enum TableHold {
    static let space = "messageHold"
    static let copyTableSymbol = "tablecells"
    static let expandSymbol = "arrow.up.left.and.arrow.down.right"

    /// The card whose frame holds `point`, or `nil` when the press missed every table.
    static func card(at point: CGPoint, frames: [CGRect]) -> Int? {
        frames.firstIndex { $0.contains(point) }
    }

    static func groupTitles(onTable: Bool, canExpand: Bool) -> [[String]] {
        guard onTable else { return [] }
        return [canExpand ? ["Copy Table", "Expand"] : ["Copy Table"]]
    }

    static func menuGroups(onTable: Bool) -> [String] {
        onTable ? ["table", "answer", "words", "rewind"] : ["answer", "words", "rewind"]
    }

    #if canImport(AppKit)
        static func copy(_ table: MarkdownTable, to pasteboard: NSPasteboard) {
            TableClipboard.copy(table, to: pasteboard)
        }
    #elseif canImport(UIKit)
        static func copy(_ table: MarkdownTable, to pasteboard: UIPasteboard) {
            TableClipboard.copy(table, to: pasteboard)
        }
    #endif
}

/// Cards on one message, so a hold can copy or expand the one under the finger with that
/// card's sort. A class, not observed: a frame change must not redraw the row.
@MainActor
final class TableHoldRegistry {
    struct Card {
        var frame: CGRect
        var copy: () -> Void
        var expand: (() -> Void)?
    }

    private var cards: [UUID: Card] = [:]

    func put(_ id: UUID, card: Card) {
        cards[id] = card
    }

    func remove(_ id: UUID) {
        cards[id] = nil
    }

    func card(at point: CGPoint) -> Card? {
        let ordered = Array(cards.values)
        guard let index = TableHold.card(at: point, frames: ordered.map(\.frame)) else { return nil }
        return ordered[index]
    }
}

extension EnvironmentValues {
    @Entry var tableHold: TableHoldRegistry? = nil
}
