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

/// The narrowest a table's columns can go without breaking a word.
@MainActor enum TableWords {
    /// Each column's longest word at `size`, the header's in semibold, with `gap` after every
    /// column but the last: what `TableLayout` takes as each column's narrowest.
    static func minimums(_ table: MarkdownTable, size: CGFloat, gap: CGFloat) -> [CGFloat] {
        let count = table.alignments.count
        return (0..<count).map { column in
            let header = longestWord(table.header[column], size: size, bold: true)
            let cells = table.rows.map { longestWord($0[column], size: size, bold: false) }
            return ([header] + cells).max().map { $0 + (column == count - 1 ? 0 : gap) } ?? 0
        }
    }

    /// The widest word in `text`, bold runs measured bold.
    static func longestWord(_ text: AttributedString, size: CGFloat, bold: Bool) -> CGFloat {
        var widest: CGFloat = 0
        for run in text.runs {
            let strong = bold || (run.inlinePresentationIntent?.contains(.stronglyEmphasized) ?? false)
            let code = run.inlinePresentationIntent?.contains(.code) ?? false
            let font = Self.font(size: code ? size * 0.9 : size, bold: strong, code: code)
            for word in String(text[run.range].characters).split(whereSeparator: \.isWhitespace) {
                let width = NSAttributedString(string: String(word), attributes: [.font: font]).size().width
                // The Mac's message text is tracked a little wider (`Theme.messageTracking`).
                widest = max(widest, (width + CGFloat(word.count) * 0.2).rounded(.up) + 1)
            }
        }
        return widest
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
