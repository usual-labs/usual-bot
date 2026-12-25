import HermesKit
import SwiftUI

/// Find's phrase, marked where a matched message draws it (`ChatFinder.highlight(of:)`): a soft
/// tint behind each place it is, or the bright one and its own ink in the message shown.
struct FindHighlight: Equatable {
    let query: String
    let isCurrent: Bool

    var fill: Color { isCurrent ? Theme.findCurrent : Theme.findMatch }

    /// Where the phrase is in `text`, a text drawn on its own, as `NSString` counts.
    func ranges(in text: String) -> [NSRange] {
        ChatFind.ranges(of: query, in: text).map { NSRange($0, in: text) }
    }

    #if os(macOS)
        /// Where the phrase is in a Mac text view's text: within each of its blocks when it holds
        /// a reply's (`RichText.findable`), never in a list's markers or across the line between
        /// two, as `FindText` counts; otherwise anywhere in it. Searched in the words as written,
        /// so an address shown as "#128" is found by its address, and marked whole, icon and
        /// label, once however many times the phrase is in it.
        func ranges(in text: NSAttributedString) -> [NSRange] {
            var blocks: [NSRange] = []
            let whole = NSRange(location: 0, length: text.length)
            text.enumerateAttribute(RichText.findable, in: whole) { value, range, _ in
                if value != nil { blocks.append(range) }
            }
            var found: [NSRange] = []
            for block in blocks.isEmpty ? [whole] : blocks {
                let written = WrittenText(text, range: block)
                for range in ranges(in: written.string).map(written.stored) where found.last != range {
                    found.append(range)
                }
            }
            return found
        }
    #endif

    /// The marks' look in a web page: a paragraph with maths in it (`MathText.html`).
    func css(in environment: EnvironmentValues) -> String {
        func rgba(_ color: Color) -> String {
            let resolved = color.resolve(in: environment)
            let channels = [resolved.red, resolved.green, resolved.blue].map { String(Int(($0 * 255).rounded())) }
            return "rgba(\(channels.joined(separator: ",")),\(resolved.opacity))"
        }
        let ink = isCurrent ? "color:\(rgba(Theme.findCurrentInk));" : "color:inherit;"
        return "background:\(rgba(fill));\(ink)border-radius:2px"
    }

    /// `text` with the phrase tinted, for a `Text`. A shortened link is searched as written, and
    /// a match inside its address marks the whole icon and label once.
    func marked(_ text: AttributedString) -> AttributedString {
        if InlineLinkDisplay.hasWrittenLinks(text) { return markedWritten(text) }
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

    /// Marks in a text whose links have been shortened (`InlineLinkDisplay`).
    private func markedWritten(_ text: AttributedString) -> AttributedString {
        let mapped = InlineLinkDisplay.written(in: text)
        var text = text
        var marked: [NSRange] = []
        for range in ranges(in: mapped.string) {
            guard let stored = InlineLinkDisplay.stored(range, in: mapped.parts), !marked.contains(stored)
            else { continue }
            marked.append(stored)
            let plain = String(text.characters)
            guard let swift = Range(stored, in: plain) else { continue }
            let lower = text.characters.index(
                text.startIndex, offsetBy: plain.distance(from: plain.startIndex, to: swift.lowerBound))
            let upper = text.characters.index(
                lower, offsetBy: plain.distance(from: swift.lowerBound, to: swift.upperBound))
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
