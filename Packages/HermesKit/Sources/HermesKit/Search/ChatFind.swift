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
    /// when it changes: a chat's items change as a reply is written, and reading all of them
    /// again each time cost a long chat's Find a parse of every message.
    public struct Index: Sendable {
        /// Enough to tell a transcript changed: items are appended, removed or renumbered.
        private struct Signature: Equatable, Sendable {
            let count: Int
            let first: Int?
            let last: Int?
        }

        /// A message's texts as drawn, and folded (`FindPhrase.paragraphs(of:)`) for a fast
        /// first look.
        private struct Read: Sendable {
            let content: TranscriptItem.Content
            let texts: [String]
            let paragraphs: [[UInt8]]
        }

        private var signature: Signature?
        /// The messages Find looks in, oldest first.
        private var messages: [(id: Int, read: Read)] = []
        private var read: [Int: Read] = [:]
        /// How many messages the last call read, rather than kept from before.
        public private(set) var lastRead = 0

        public init() {}

        /// The items holding the phrase `query` (`FindPhrase`) in one of their `texts`, newest
        /// first: Find starts at the bottom of the chat, and each step goes further back. `texts`
        /// gives the texts a message draws, each as it's drawn and marked; none for what Find
        /// skips. A message counts only where `FindPhrase.ranges` finds the phrase, which is
        /// what's marked: folding alone would count "se" in "Straße", which folds to "strasse".
        /// Empty for a query too short to search with. `stop` is asked between messages while a
        /// chat is read: once it says so, the call ends with nothing found, keeping what it read
        /// for the next call to start from.
        public mutating func matches(
            _ query: String, in items: [TranscriptItem], texts: (TranscriptItem) -> [String],
            stop: () -> Bool = { false }
        ) -> [Int] {
            lastRead = 0
            guard let phrase = FindPhrase(query) else { return [] }
            let now = Signature(count: items.count, first: items.first?.id, last: items.last?.id)
            if now != signature {
                var kept: [Int: Read] = [:]
                var found: [(id: Int, read: Read)] = []
                for item in items {
                    if stop() {
                        read.merge(kept) { $1 }
                        return []
                    }
                    let known: Read
                    if let old = read[item.id], old.content == item.content {
                        known = old
                    } else {
                        let drawn = texts(item)
                        known = Read(
                            content: item.content, texts: drawn, paragraphs: drawn.flatMap(FindPhrase.paragraphs(of:)))
                        lastRead += 1
                    }
                    kept[item.id] = known
                    if !known.texts.isEmpty { found.append((item.id, known)) }
                }
                signature = now
                messages = found
                read = kept
            }
            return messages.reversed().filter { message in
                phrase.matches(folded: message.read.paragraphs)
                    && message.read.texts.contains { !phrase.ranges(in: $0).isEmpty }
            }
            .map(\.id)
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
