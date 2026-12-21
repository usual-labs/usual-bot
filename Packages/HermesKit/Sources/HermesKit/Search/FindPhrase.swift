import Foundation

/// What Find (⌘F) looks for in the open chat or room: the query as one phrase, as Safari's Find
/// does. The characters as typed, ignoring case, accents and width as search across chats does
/// (`MessageSearch.fold`), where any run of white space in the query stands for any run in the
/// message, a line break included, and it may start or end inside a word. Search across chats
/// (⌘K) keeps its own rule, every word in any order (`MessageSearch`).
///
/// Find counts and marks in the same text: each text a message draws on its own (a paragraph, a
/// list item, a table cell, a code block, your bubble's words; `ChatFind.Index`), so a message is
/// counted exactly when a mark lands in it. Within one, a blank line ends the phrase too.
public struct FindPhrase: Sendable {
    /// The query's words as typed, without the white space between them.
    let words: [String]
    /// The words folded and one space apart, as `paragraphs(of:)` folds a text.
    private let folded: [UInt8]

    /// `nil` when the query is too short to find with (`MessageSearch.minimumLength`).
    public init?(_ query: String) {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= MessageSearch.minimumLength else { return nil }
        words = trimmed.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return nil }
        folded = Array(MessageSearch.fold(words.joined(separator: " ")).utf8)
    }

    /// Whether the phrase is in one of a message's texts, given as `paragraphs(of:)` folds them:
    /// their white space is one space, so the phrase is a run of bytes in one of them.
    func matches(folded paragraphs: [[UInt8]]) -> Bool {
        paragraphs.contains { MessageSearch.contains(folded, in: $0) }
    }

    /// `text` cut where `ranges(in:)` won't cross, each part's white space one space, folded.
    static func paragraphs(of text: String) -> [[UInt8]] {
        var paragraphs: [[UInt8]] = []
        var current = ""
        var gap = ""
        func close() {
            if !current.isEmpty { paragraphs.append(Array(MessageSearch.fold(current).utf8)) }
            current = ""
        }
        for character in text {
            if character.isWhitespace {
                gap.append(character)
                continue
            }
            if !gap.isEmpty {
                if isBreak(gap) { close() } else if !current.isEmpty { current.append(" ") }
                gap = ""
            }
            current.append(character)
        }
        close()
        return paragraphs
    }

    /// Every place the phrase is in `text`, a text a message draws on its own, in order and apart.
    /// `text` is what's drawn, its Markdown already gone, so a phrase across bold and plain is whole.
    /// A place counts only where it folds to the phrase, as counting reads it: `range(of:)` alone
    /// takes "👍" for "👍🏽".
    public func ranges(in text: String) -> [Range<String.Index>] {
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive, .widthInsensitive]
        var found: [Range<String.Index>] = []
        var from = text.startIndex
        while from < text.endIndex,
            let first = text.range(of: words[0], options: options, range: from..<text.endIndex)
        {
            if let end = rest(after: first.upperBound, in: text, options: options),
                Self.paragraphs(of: String(text[first.lowerBound..<end])) == [folded]
            {
                found.append(first.lowerBound..<end)
                from = end
            } else {
                from = text.index(after: first.lowerBound)
            }
        }
        return found
    }

    /// Where the phrase ends when its first word ends at `start`, or `nil` when the rest isn't there.
    private func rest(after start: String.Index, in text: String, options: String.CompareOptions) -> String.Index? {
        var at = start
        for word in words.dropFirst() {
            var gap = at
            while gap < text.endIndex, text[gap].isWhitespace { gap = text.index(after: gap) }
            guard gap > at, !Self.isBreak(text[at..<gap]),
                let next = text.range(of: word, options: options.union(.anchored), range: gap..<text.endIndex)
            else { return nil }
            at = next.upperBound
        }
        return at
    }

    /// White space the phrase doesn't cross: a blank line (two line breaks, which the Mac's text
    /// views write as U+2028) or a paragraph separator.
    private static func isBreak(_ gap: some StringProtocol) -> Bool {
        var lineBreaks = 0
        for character in gap where character.isNewline {
            if character == "\u{2029}" { return true }
            lineBreaks += 1
        }
        return lineBreaks >= 2
    }
}
