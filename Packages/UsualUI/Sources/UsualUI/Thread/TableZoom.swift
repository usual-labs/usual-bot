import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// How large the expanded table's words are: the window's own zoom steps (`Zoom.levels`, 80 % to
/// 150 %), starting where the chat is. Not kept: each opening starts again.
struct TableZoom: Equatable {
    static let factors: [CGFloat] = Zoom.levels.map { Zoom.factor($0) }

    /// The level it opened at, where ⌘0 goes back to: the chat's own size.
    let home: Int
    private(set) var level: Int

    init(home: Int, level: Int? = nil) {
        self.home = min(max(home, 0), Self.factors.count - 1)
        self.level = min(max(level ?? home, 0), Self.factors.count - 1)
    }

    /// The text's size against the chat's.
    var scale: CGFloat { Self.factors[level] / Self.factors[home] }
    var canZoomIn: Bool { level < Self.factors.count - 1 }
    var canZoomOut: Bool { level > 0 }
    var isHome: Bool { level == home }

    mutating func zoomIn() { if canZoomIn { level += 1 } }
    mutating func zoomOut() { if canZoomOut { level -= 1 } }
    mutating func reset() { level = home }

    /// iPhone: the largest step at or below the chat's size at which `fits` (every column as
    /// narrow as its longest word fits the screen), else the smallest.
    static func opening(home: Int = Zoom.actualSize, fits: (CGFloat) -> Bool) -> TableZoom {
        let base = TableZoom(home: home)
        for level in stride(from: base.home, through: 0, by: -1) {
            let zoom = TableZoom(home: base.home, level: level)
            if fits(zoom.scale) { return zoom }
        }
        return TableZoom(home: base.home, level: 0)
    }
}

/// How wide a table's words are, measured as the expanded view draws them.
@MainActor enum TableWords {
    #if DEBUG
        /// Tests: how many times each watched table was measured, keyed by that table's own lines,
        /// so another table of the same length doesn't move the count.
        static var measured: [String: Int] = [:]

        /// The key `measured` uses: the table's lines, which another test's table doesn't share.
        static func measureKey(_ table: MarkdownTable) -> String {
            table.lines.joined(separator: "\n")
        }

        /// Starts a count for `table` alone. Other tables aren't kept.
        static func watch(_ table: MarkdownTable) {
            measured[measureKey(table)] = 0
        }
    #endif

    /// Each column's longest word at `size`, the header's in semibold, with `gap` after every
    /// column but the last: what `TableLayout` takes as each column's narrowest.
    static func minimums(_ table: MarkdownTable, size: CGFloat, gap: CGFloat, arrow: CGFloat = 0) -> [CGFloat] {
        measure(table, size: size, gap: gap, arrow: arrow, longestWord)
    }

    /// Each column's widest line at `size`, measured the same way: its width with nothing wrapped.
    static func naturals(_ table: MarkdownTable, size: CGFloat, gap: CGFloat, arrow: CGFloat = 0) -> [CGFloat] {
        measure(table, size: size, gap: gap, arrow: arrow, widestLine)
    }

    /// The widest of a column's cells by `width`, `arrow` added to the header (the room a header
    /// that sorts keeps for its arrow) and `gap` to every column but the last.
    private static func measure(
        _ table: MarkdownTable, size: CGFloat, gap: CGFloat, arrow: CGFloat,
        _ width: (AttributedString, CGFloat, Bool) -> CGFloat
    ) -> [CGFloat] {
        #if DEBUG
            let key = measureKey(table)
            if measured[key] != nil { measured[key]! += 1 }
        #endif
        let count = table.alignments.count
        return (0..<count).map { column in
            let header = width(table.header[column], size, true) + arrow
            let cells = table.rows.map { width($0[column], size, false) }
            return ([header] + cells).max().map { $0 + (column == count - 1 ? 0 : gap) } ?? 0
        }
    }

    /// The widest word in `text`, bold runs measured bold.
    static func longestWord(_ text: AttributedString, size: CGFloat, bold: Bool) -> CGFloat {
        #if os(iOS)
            let text = InlineLinkDisplay.shown(
                text, size: size, ink: Theme.ink, mine: false, inCell: true, states: [:])
        #endif
        var widest: CGFloat = 0
        for run in text.runs {
            for word in String(text[run.range].characters).split(whereSeparator: \.isWhitespace) {
                var width = width(String(word), of: run, size: size, bold: bold)
                #if os(iOS)
                    if word.contains("\u{FFFC}") {
                        width += InlineLinkDisplay.Metrics(size: size).slot
                    }
                #endif
                widest = max(widest, width)
            }
        }
        return widest
    }

    /// The widest line in `text`, each run in its own font.
    static func widestLine(_ text: AttributedString, size: CGFloat, bold: Bool) -> CGFloat {
        #if os(iOS)
            let text = InlineLinkDisplay.shown(
                text, size: size, ink: Theme.ink, mine: false, inCell: true, states: [:])
        #endif
        var widest: CGFloat = 0
        var line: CGFloat = 0
        for run in text.runs {
            let parts = String(text[run.range].characters).split(separator: "\n", omittingEmptySubsequences: false)
            for (index, part) in parts.enumerated() {
                if index > 0 {
                    widest = max(widest, line)
                    line = 0
                }
                if !part.isEmpty {
                    var piece = width(String(part), of: run, size: size, bold: bold)
                    #if os(iOS)
                        if part.contains("\u{FFFC}") {
                            piece += InlineLinkDisplay.Metrics(size: size).slot
                        }
                    #endif
                    line += piece
                }
            }
        }
        return max(widest, line)
    }

    private static func width(
        _ text: String, of run: AttributedString.Runs.Run, size: CGFloat, bold: Bool
    ) -> CGFloat {
        let strong = bold || (run.inlinePresentationIntent?.contains(.stronglyEmphasized) ?? false)
        let code = run.inlinePresentationIntent?.contains(.code) ?? false
        let font = Self.font(size: code ? size * 0.9 : size, bold: strong, code: code)
        let width = NSAttributedString(string: text, attributes: [.font: font]).size().width
        // The Mac's message text is tracked a little wider (`Theme.messageTracking`).
        return (width + CGFloat(text.count) * 0.2).rounded(.up) + 1
    }

    #if canImport(AppKit)
        private static func font(size: CGFloat, bold: Bool, code: Bool) -> NSFont {
            code
                ? .monospacedSystemFont(ofSize: size, weight: .regular)
                : .systemFont(ofSize: size, weight: bold ? .semibold : .regular)
        }
    #else
        private static func font(size: CGFloat, bold: Bool, code: Bool) -> UIFont {
            code
                ? .monospacedSystemFont(ofSize: size, weight: .regular)
                : .systemFont(ofSize: size, weight: bold ? .semibold : .regular)
        }
    #endif
}

/// Each column's narrowest in a reply: its longest word (`TableWords`), and never under
/// `TableLayout.narrowest`. Kept for the table and size it was measured for, so a view made again
/// (a scroll, a reply being written around it) doesn't measure again.
@MainActor final class TableWordMinimums {
    private struct Key: Equatable {
        let table: MarkdownTable
        let size: CGFloat
        let gap: CGFloat
        let arrow: CGFloat
    }

    private var kept: (key: Key, minimums: [CGFloat])?

    func minimums(of table: MarkdownTable, size: CGFloat, gap: CGFloat, arrow: CGFloat) -> [CGFloat] {
        let key = Key(table: table, size: size, gap: gap, arrow: arrow)
        if let kept, kept.key == key { return kept.minimums }
        let minimums = Self.minimums(of: table, size: size, gap: gap, arrow: arrow)
        kept = (key, minimums)
        return minimums
    }

    static func minimums(of table: MarkdownTable, size: CGFloat, gap: CGFloat, arrow: CGFloat) -> [CGFloat] {
        TableWords.minimums(table, size: size, gap: gap, arrow: arrow).map { max($0, TableLayout.narrowest) }
    }
}

/// The expanded view's measurements of its table, kept per text size: sorting doesn't change
/// them (the same cells in another order), scrolling doesn't touch them, and a zoom step back
/// finds them again.
@MainActor final class TableMeasures {
    struct Columns {
        let minimums: [CGFloat]
        let naturals: [CGFloat]
    }

    private var sized: [CGFloat: Columns] = [:]

    func columns(of table: MarkdownTable, size: CGFloat, gap: CGFloat, arrow: CGFloat) -> Columns {
        if let columns = sized[size] { return columns }
        let columns = Columns(
            minimums: TableWords.minimums(table, size: size, gap: gap, arrow: arrow),
            naturals: TableWords.naturals(table, size: size, gap: gap, arrow: arrow))
        sized[size] = columns
        return columns
    }

    /// The columns' widths in `width`: each as wide as its widest line, narrowing as far as its
    /// longest word when they don't all fit (`TableLayout`), the last taking what's over. Wider
    /// than `width` when even the narrowest don't fit, and the view scrolls sideways.
    static func widths(_ columns: Columns, in width: CGFloat) -> [CGFloat] {
        let widths = TableLayout.widths(
            ideal: columns.naturals, capped: false, minimums: columns.minimums, narrowestIsIdeal: false,
            offered: width)
        return TableLayout.widened(widths, to: .infinity, offered: width, toLast: true)
    }
}
