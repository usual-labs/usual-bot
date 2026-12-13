import Foundation

/// A Bot Chat you started over from. Hermes keeps it, archived and without its "Bot Chat" name, so
/// only its ID finds it again: this device keeps that ID, with when it ended and how it ended, to
/// list it in the Bot's profile and read it back (`ChatThread.readEarlier`).
public struct EarlierChat: Codable, Hashable, Identifiable, Sendable {
    /// The stored session's ID.
    public let id: String
    /// When the next chat started.
    public let endedAt: Date
    /// When its first message was written, when this device knew.
    public let startedAt: Date?
    /// Its last message, as the sidebar showed it.
    public let preview: String?

    public init(id: String, endedAt: Date, startedAt: Date? = nil, preview: String? = nil) {
        self.id = id
        self.endedAt = endedAt
        self.startedAt = startedAt
        self.preview = preview
    }
}

/// An earlier chat's messages, read without attaching to it.
public struct EarlierTranscript: Sendable {
    public let items: [TranscriptItem]
    /// The gateway sends a chat's newest messages only, up to `pageLimit`; older ones aren't shown.
    public let isCut: Bool

    /// The most `GET /api/sessions/{id}/messages` sends at once.
    static let pageLimit = 500

    public init(items: [TranscriptItem], isCut: Bool = false) {
        self.items = items
        self.isCut = isCut
    }
}
