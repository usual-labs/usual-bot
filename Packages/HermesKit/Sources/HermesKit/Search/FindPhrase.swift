import Foundation

/// What Find (⌘F) looks for in the open chat or room: the query as one phrase, as Safari's Find
/// does. The characters as typed, ignoring case, accents and width as search across chats does
/// (`MessageSearch.fold`), where any run of white space in the query stands for any run in the
/// message, line breaks included, and it may start or end inside a word. It stays within one
/// block: a phrase across two paragraphs, list items, table cells or code blocks isn't found.
/// Search across chats (⌘K) keeps its own rule, every word in any order (`MessageSearch`).
public struct FindPhrase: Sendable {
    /// The query's words as typed, without the white space between them.
    let words: [String]
    /// The words folded and one space apart, as a block of `MessageSearch.blocks` reads folded.
    private let folded: [UInt8]

    /// `nil` when the query is too short to find with (`MessageSearch.minimumLength`).
    public init?(_ query: String) {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= MessageSearch.minimumLength else { return nil }
        words = trimmed.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return nil }
        folded = Array(MessageSearch.fold(words.joined(separator: " ")).utf8)
    }

    /// Whether a message holds the phrase, given its blocks folded (`MessageSearch.blocks`). Their
    /// white space is already one space, so the phrase is a run of bytes in one of them.
    func matches(foldedBlocks blocks: [[UInt8]]) -> Bool {
        blocks.contains { MessageSearch.contains(folded, in: $0) }
    }

    /// Where a text breaks between blocks, which the phrase doesn't cross.
    public enum Breaks: Sendable {
        /// A blank line: a bubble's or code's words, or paragraphs that a blank line parts.
        case blankLine
        /// Any line feed: the Mac's text view of a reply's paragraphs, headings, list items and
        /// quotes, which parts them with one, and a line break within one with U+2028.
        case lineFeed
    }

    /// Every place the phrase is in `text`, as a message draws it, in order and apart. `text` is
    /// what's drawn, its Markdown already gone, so a phrase across bold and plain is whole.
    public func ranges(in text: String, breaks: Breaks = .blankLine) -> [Range<String.Index>] {
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive, .widthInsensitive]
        var found: [Range<String.Index>] = []
        var from = text.startIndex
        while from < text.endIndex,
            let first = text.range(of: words[0], options: options, range: from..<text.endIndex)
        {
            if let end = rest(after: first.upperBound, in: text, options: options, breaks: breaks) {
                found.append(first.lowerBound..<end)
                from = end
            } else {
                from = text.index(after: first.lowerBound)
            }
        }
        return found
    }

    /// Where the phrase ends when its first word ends at `start`, or `nil` when the rest isn't there.
    private func rest(
        after start: String.Index, in text: String, options: String.CompareOptions, breaks: Breaks
    ) -> String.Index? {
        var at = start
        for word in words.dropFirst() {
            var gap = at
            var lineBreaks = 0
            while gap < text.endIndex, text[gap].isWhitespace {
                let character = text[gap]
                if character == "\u{2029}" {
                    return nil
                } else if character.isNewline, character != "\u{2028}" {
                    lineBreaks += 1
                }
                gap = text.index(after: gap)
            }
            guard gap > at, lineBreaks < (breaks == .lineFeed ? 1 : 2),
                let next = text.range(of: word, options: options.union(.anchored), range: gap..<text.endIndex)
            else { return nil }
            at = next.upperBound
        }
        return at
    }
}
