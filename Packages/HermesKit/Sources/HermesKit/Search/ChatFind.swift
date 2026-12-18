import Foundation

/// Finding words in the open chat or room, and the message a quote or a pin points at. It reads
/// the same text as search across chats (`MessageSearch`): yours and the agents', not tool steps,
/// command output or Hermes's notes, and not a reply's quote, which is another message.
public enum ChatFind {
    /// What Find looks in: the message as a reader sees it, on one line. `nil` for what it skips.
    public static func plain(of item: TranscriptItem) -> String? {
        switch item.content {
        case .user(let text), .assistant(let text), .member(_, let text):
            let plain = MessageSearch.plain(text)
            return plain.isEmpty ? nil : plain
        default:
            return nil
        }
    }

    /// One chat's messages ready to search, built again only when its transcript changes.
    public struct Index: Sendable {
        /// Enough to tell a transcript changed: the text of a message never changes in place.
        private struct Signature: Equatable, Sendable {
            let count: Int
            let first: Int?
            let last: Int?
        }

        private var signature: Signature?
        private var messages: [(id: Int, folded: [UInt8])] = []

        public init() {}

        /// The items holding every word of `query`, newest first: Find starts at the bottom of the
        /// chat, and each step goes further back. Empty for a query too short to search with.
        public mutating func matches(_ query: String, in items: [TranscriptItem]) -> [Int] {
            guard let search = MessageSearch(query) else { return [] }
            let now = Signature(count: items.count, first: items.first?.id, last: items.last?.id)
            if now != signature {
                signature = now
                messages = items.compactMap { item in
                    ChatFind.plain(of: item).map { (item.id, Array(MessageSearch.fold($0).utf8)) }
                }
            }
            return messages.reversed().filter { search.matches(folded: $0.folded) }.map(\.id)
        }
    }

    /// Where each word of `query` is in `text`, as a message shows it, to mark there: every place,
    /// ignoring case and accents as `matches` does, in order, with words that overlap as one.
    /// `text` is what's drawn, its Markdown already gone, so a word split by formatting is whole.
    public static func ranges(of query: String, in text: String) -> [Range<String.Index>] {
        guard let search = MessageSearch(query) else { return [] }
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive, .widthInsensitive]
        var found: [Range<String.Index>] = []
        for word in Set(search.words) {
            var from = text.startIndex
            while from < text.endIndex, let range = text.range(of: word, options: options, range: from..<text.endIndex)
            {
                found.append(range)
                from = range.upperBound
            }
        }
        var merged: [Range<String.Index>] = []
        for range in found.sorted(by: { $0.lowerBound < $1.lowerBound }) {
            if let last = merged.last, range.lowerBound <= last.upperBound {
                merged[merged.count - 1] = last.lowerBound..<max(last.upperBound, range.upperBound)
            } else {
                merged.append(range)
            }
        }
        return merged
    }

    // MARK: - Quotes

    /// The message a quote in your message `itemID` came from: the newest one before it whose
    /// words hold the quote's. A quote reads "Name: words", as the app sends it, cut at 200
    /// characters with "…". `nil` when it isn't in what's loaded.
    public static func original(ofQuote quote: String, before itemID: Int?, in items: [TranscriptItem]) -> Int? {
        var words = Substring(quote)
        // The author's name, as `QuotedMessage` writes it: up to 80 characters without a colon.
        if let colon = words.range(of: ": "), words.distance(from: words.startIndex, to: colon.lowerBound) <= 80,
            !words[..<colon.lowerBound].contains(":")
        {
            words = words[colon.upperBound...]
        }
        if words.hasSuffix("…") { words = words.dropLast() }
        let needle = String(letters(of: String(words)).prefix(80))
        guard needle.count >= 3 else { return nil }
        let end = itemID.flatMap { id in items.firstIndex { $0.id == id } } ?? items.count
        return items[..<end].last { item in
            quotable(item).map { letters(of: $0).contains(needle) } ?? false
        }?.id
    }

    /// What a quote can be taken from: messages, and a routine's or background task's result.
    static func quotable(_ item: TranscriptItem) -> String? {
        switch item.content {
        case .user(let text), .assistant(let text), .member(_, let text), .routine(_, let text),
            .background(_, let text):
            MessageSearch.plain(text)
        default:
            nil
        }
    }

    /// Only the letters and digits, folded: a quote's excerpt and the message it came from lose
    /// their Markdown differently, and this is what's left of both.
    static func letters(of text: String) -> String {
        let kept = MessageSearch.fold(text).unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }
        return String(String.UnicodeScalarView(kept))
    }
}
