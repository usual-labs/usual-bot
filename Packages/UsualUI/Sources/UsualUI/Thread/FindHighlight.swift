import HermesKit
import SwiftUI

/// Find's words, marked where a matched message draws them (`ChatFinder.highlight(of:)`): a soft
/// tint behind them, or the bright one and its own ink in the message shown.
struct FindHighlight: Equatable {
    let query: String
    let isCurrent: Bool

    var fill: Color { isCurrent ? Theme.findCurrent : Theme.findMatch }

    /// Where the words are in `text`, as `NSString` counts: what a Mac text view marks.
    func ranges(in text: String) -> [NSRange] {
        ChatFind.ranges(of: query, in: text).map { NSRange($0, in: text) }
    }

    /// `text` with the words tinted, for a `Text`.
    func marked(_ text: AttributedString) -> AttributedString {
        let plain = String(text.characters)
        var text = text
        for range in ChatFind.ranges(of: query, in: plain) {
            // The same characters, counted the same way in both.
            let lower = text.characters.index(
                text.startIndex, offsetBy: plain.distance(from: plain.startIndex, to: range.lowerBound))
            let upper = text.characters.index(
                lower, offsetBy: plain.distance(from: range.lowerBound, to: range.upperBound))
            text[lower..<upper].backgroundColor = fill
            if isCurrent { text[lower..<upper].foregroundColor = Theme.findCurrentInk }
        }
        return text
    }
}

/// The Find highlight for the message this text is in, read where its words are drawn: in a
/// matched message of the open chat or room, while Find is open. Closed, it costs a row one read of
/// `ChatFinder.isFinding`, which doesn't change until Find opens.
struct FoundWords: DynamicProperty {
    @Environment(\.chatFinder) private var finder
    @Environment(\.chatContact) private var chatContact
    @Environment(\.widgetPlace) private var place

    @MainActor var highlight: FindHighlight? {
        // A chat kept out of sight numbers its items too: only the open one's are marked.
        guard let finder, let place, chatContact == nil || chatContact?.id == finder.chat else { return nil }
        return finder.highlight(of: place.item)
    }
}
