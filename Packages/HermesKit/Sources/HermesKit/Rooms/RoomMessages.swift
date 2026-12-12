import Foundation

/// A file sent with a room message: an entry of a `message.user` or `message.member` event's
/// `attachments` (`session_rules/hosted_attachments.py`). The bytes stay on the gateway until
/// `groups.attachment.download` reads them.
public struct RoomFile: Identifiable, Hashable, Sendable {
    public enum Kind: String, Sendable {
        case image, pdf, file
    }

    public var id: String { attachmentID }
    /// `att_` and 32 hex digits.
    public let attachmentID: String
    /// The message it came with, which the download names.
    public let eventID: String
    public let kind: Kind
    public let name: String
    public let size: Int
    public let mime: String

    public init(attachmentID: String, eventID: String, kind: Kind, name: String, size: Int, mime: String) {
        self.attachmentID = attachmentID
        self.eventID = eventID
        self.kind = kind
        self.name = name
        self.size = size
        self.mime = mime
    }

    /// An event's `attachments`; entries it can't read are left out.
    static func list(_ value: JSONValue?, eventID: String) -> [RoomFile] {
        guard case .array(let rows) = value else { return [] }
        return rows.compactMap { row in
            guard let id = row["attachment_id"]?.stringValue, let name = row["name"]?.stringValue else { return nil }
            return RoomFile(
                attachmentID: id, eventID: eventID,
                kind: row["kind"]?.stringValue.flatMap(Kind.init(rawValue:)) ?? .file, name: name,
                size: row["size"]?.intValue ?? 0, mime: row["mime"]?.stringValue ?? "application/octet-stream")
        }
    }

    /// As `groups.send`'s `attachments` names it: exactly these five fields, or the gateway refuses it.
    var manifest: JSONValue {
        [
            "attachment_id": .string(attachmentID), "kind": .string(kind.rawValue), "name": .string(name),
            "size": .number(Double(size)), "mime": .string(mime),
        ]
    }
}

/// The message a member's reply answers, shown as a small quote above the reply.
public struct RoomReplyTo: Equatable, Sendable {
    /// The transcript item to jump to.
    public let itemID: Int
    /// Who wrote it: a member ID, or `nil` for you (or a routine posting as you).
    public let memberID: String?
    /// One plain line of it.
    public let text: String
}

/// Which message each member reply answers, worked out from the log as it's applied.
///
/// Hermes doesn't say it outright. A reply carries its discussion (`discussion_event_id`, the
/// message that started it) and its round (`round_index`). A first-round reply answers the
/// discussion's message; a later one answers the newest reply from the round before that
/// @mentioned it, which is what put it in the round, and otherwise the discussion's message too.
/// A quote is only shown where it isn't plain from the order: when something other than another
/// answer to the same message came between the two.
struct RoomReplies: Equatable, Sendable {
    private struct Message: Equatable, Sendable {
        let itemID: Int
        let memberID: String?
        /// As written, for its @mentions; the quote makes it one plain line.
        let text: String
        let discussion: String?
        let round: Int?
        /// The message this one answers, by event ID.
        let answers: String?
    }

    private var messages: [String: Message] = [:]
    /// Event IDs of the messages above, in the order they were shown.
    private var order: [String] = []
    private(set) var quotes: [Int: RoomReplyTo] = [:]

    /// Your message, or a routine's post.
    mutating func user(eventID: String, itemID: Int, text: String) {
        record(eventID, Message(itemID: itemID, memberID: nil, text: text, discussion: nil, round: nil, answers: nil))
    }

    /// A member's reply. `mentions(text)` says whether a message's text @mentions this member.
    mutating func member(
        eventID: String, itemID: Int, memberID: String, text: String, discussion: String?, round: Int?,
        mentions: (String) -> Bool
    ) {
        let answers = original(discussion: discussion, round: round, mentions: mentions)
        record(
            eventID,
            Message(
                itemID: itemID, memberID: memberID, text: text, discussion: discussion, round: round, answers: answers))
        guard let answers, let answered = messages[answers], let start = order.firstIndex(of: answers) else { return }
        // Shown right above, or after only other answers to it: the order says it already.
        let between = order[(start + 1)...].dropLast()
        if between.allSatisfy({ messages[$0]?.answers == answers }) { return }
        quotes[itemID] = RoomReplyTo(
            itemID: answered.itemID, memberID: answered.memberID, text: RoomThread.readable(answered.text))
    }

    private func original(discussion: String?, round: Int?, mentions: (String) -> Bool) -> String? {
        guard let discussion else { return nil }
        if let round, round > 0 {
            let handedOff = order.reversed().first { id in
                guard let message = messages[id] else { return false }
                return message.memberID != nil && message.discussion == discussion && message.round == round - 1
                    && mentions(message.text)
            }
            if let handedOff { return handedOff }
        }
        return messages[discussion] == nil ? nil : discussion
    }

    private mutating func record(_ eventID: String, _ message: Message) {
        if messages[eventID] == nil { order.append(eventID) }
        messages[eventID] = message
    }
}
