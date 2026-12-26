import SwiftUI

/// A caret kept across the editor closing. The offset is UTF-16, taken once against the draft
/// at that moment. A later string gets a fresh index, clamped to its length and to a character
/// boundary: a `String.Index` from one draft traps when it is measured against another.
enum DraftCaret {
    /// Where the editor's caret was, as a UTF-16 offset in `text`.
    static func closeOffset(panelCaret: NSRange?, selection: TextSelection?, in text: String) -> Int {
        if let panelCaret {
            return clamp(panelCaret.location + panelCaret.length, in: text)
        }
        guard let selection else { return text.utf16.count }
        switch selection.indices {
        case .selection(let range):
            return offset(of: range.upperBound, in: text) ?? text.utf16.count
        case .multiSelection(let ranges):
            guard let last = ranges.ranges.last else { return text.utf16.count }
            return offset(of: last.upperBound, in: text) ?? text.utf16.count
        @unknown default:
            return text.utf16.count
        }
    }

    /// `offset` inside `text`, moved back to a character boundary when it fell inside one.
    static func clamp(_ offset: Int, in text: String) -> Int {
        let limit = text.utf16.count
        var at = min(max(offset, 0), limit)
        while at > 0, index(utf16: at, in: text) == nil { at -= 1 }
        return at
    }

    /// A selection at that offset in this string. Never an index kept from another string.
    static func selection(utf16 offset: Int, in text: String) -> TextSelection {
        let at = clamp(offset, in: text)
        let index = index(utf16: at, in: text) ?? text.startIndex
        return TextSelection(insertionPoint: index)
    }

    /// The index at a UTF-16 offset, or `nil` when that offset is inside a character.
    private static func index(utf16 offset: Int, in text: String) -> String.Index? {
        let utf = text.utf16
        let at = utf.index(utf.startIndex, offsetBy: offset)
        return at.samePosition(in: text)
    }

    /// The offset of `index` in `text`, or `nil` when the index is not in this string.
    private static func offset(of index: String.Index, in text: String) -> Int? {
        guard index >= text.startIndex, index <= text.endIndex else { return nil }
        let at = text.utf16.distance(from: text.utf16.startIndex, to: index)
        return clamp(at, in: text)
    }
}
