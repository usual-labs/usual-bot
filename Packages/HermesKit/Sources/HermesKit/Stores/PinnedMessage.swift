import Foundation

/// A message you pinned in a chat or room, kept on this device with the chat's draft (`Drafts`):
/// Hermes has no pins. It's found again by the gateway's row when the message has one, and by its
/// words and time otherwise: item IDs start again each time a chat loads, and a message that
/// arrived live has no row until the chat reloads.
public struct PinnedMessage: Codable, Hashable, Sendable {
    public var rowID: Int?
    public var date: Date?
    /// Its words, folded, letters and digits only (`ChatFind.letters`), at most 160 of them.
    public var key: String
    /// Who wrote it: "You", the Bot or a room member.
    public var author: String
    /// One line of it, for the pinned bar.
    public var excerpt: String

    /// Pins `item`; `nil` for what isn't a message.
    public init?(_ item: TranscriptItem, author: String) {
        guard let raw = ChatFind.quotable(item) ?? Self.rawText(of: item) else { return nil }
        let plain = raw.isEmpty ? (Self.rawText(of: item) ?? "") : raw
        key = String(ChatFind.letters(of: plain).prefix(160))
        guard !key.isEmpty else { return nil }
        rowID = item.rowID
        date = item.date
        self.author = author
        let line = plain.split(whereSeparator: \.isNewline).joined(separator: " ")
        excerpt = line.count > 140 ? String(line.prefix(140)) + "…" : line
    }

    /// A message with no words to show (only attachments) still has its raw text to tell it apart.
    private static func rawText(of item: TranscriptItem) -> String? {
        switch item.content {
        case .user(let text), .assistant(let text), .member(_, let text): text
        default: nil
        }
    }

    /// Whether this pin is `item`: the same row, or the same words said within a few minutes of
    /// each other (a live message's arrival time against the gateway's time after a reload).
    public func isPin(of item: TranscriptItem) -> Bool {
        if let rowID, let other = item.rowID { return rowID == other }
        // The time first: it rules out nearly every message without reading its words.
        if let date, let other = item.date, abs(date.timeIntervalSince(other)) >= 300 { return false }
        return PinnedMessage(item, author: author)?.key == key
    }

    /// The item it is among `items`, the newest if more than one could be; `nil` when it isn't
    /// loaded here.
    public func itemID(in items: [TranscriptItem]) -> Int? {
        if let rowID, let item = items.last(where: { $0.rowID == rowID }) { return item.id }
        return items.last(where: isPin(of:))?.id
    }
}
