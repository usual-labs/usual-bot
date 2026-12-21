import Foundation

/// Finding a phrase in the open chat or room, and the message a quote or a pin points at. Find
/// reads what each message draws, as the app gives it (`Index`); quotes, pins and the rail read
/// the plain text search across chats does (`MessageSearch.plain`).
public enum ChatFind {
    /// A message as a reader sees it, on one line, for the rail. `nil` for what it skips: tool
    /// steps, command output and Hermes's notes.
    public static func plain(of item: TranscriptItem) -> String? {
        switch item.content {
        case .user(let text), .assistant(let text), .member(_, let text):
            let plain = MessageSearch.plain(text)
            return plain.isEmpty ? nil : plain
        default:
            return nil
        }
    }

    /// One chat's messages ready to find in. Each message's texts are read once, and again only
    /// when it changes: a chat's items change as a reply is written, which would otherwise read
    /// every message again (`MarkdownBlock.blocks` keeps only the latest 500 parses).
    public struct Index: Sendable {
        /// Enough to tell a transcript changed: items are appended, removed or renumbered.
        private struct Signature: Equatable, Sendable {
            let count: Int
            let first: Int?
            let last: Int?
        }

        private var signature: Signature?
        /// The messages Find looks in, oldest first, with their texts folded
        /// (`FindPhrase.paragraphs(of:)`).
        private var messages: [(id: Int, paragraphs: [[UInt8]])] = []
        private var read: [Int: (content: TranscriptItem.Content, paragraphs: [[UInt8]])] = [:]

        public init() {}

        /// The items holding the phrase `query` (`FindPhrase`) in one of their `texts`, newest
        /// first: Find starts at the bottom of the chat, and each step goes further back. `texts`
        /// gives the texts a message draws, each as it's drawn and marked; none for what Find
        /// skips. Empty for a query too short to search with.
        public mutating func matches(
            _ query: String, in items: [TranscriptItem], texts: (TranscriptItem) -> [String]
        ) -> [Int] {
            guard let phrase = FindPhrase(query) else { return [] }
            let now = Signature(count: items.count, first: items.first?.id, last: items.last?.id)
            if now != signature {
                signature = now
                var kept: [Int: (content: TranscriptItem.Content, paragraphs: [[UInt8]])] = [:]
                messages = items.compactMap { item in
                    let paragraphs =
                        if let known = read[item.id], known.content == item.content {
                            known.paragraphs
                        } else {
                            texts(item).flatMap(FindPhrase.paragraphs(of:))
                        }
                    kept[item.id] = (item.content, paragraphs)
                    return paragraphs.isEmpty ? nil : (item.id, paragraphs)
                }
                read = kept
            }
            return messages.reversed().filter { phrase.matches(folded: $0.paragraphs) }.map(\.id)
        }
    }

    /// Where the phrase `query` is in `text`, a text a message draws on its own, to mark there:
    /// each whole place, in order (`FindPhrase.ranges`). Nothing for a query too short to find with.
    public static func ranges(of query: String, in text: String) -> [Range<String.Index>] {
        FindPhrase(query)?.ranges(in: text) ?? []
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
