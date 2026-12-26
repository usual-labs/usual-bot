import Foundation

/// What the app keeps of a chat between launches.
struct CachedThread: Codable, Equatable, Sendable {
    static let itemLimit = 150

    var state: ThreadState
    var lastViewed: Date?
    var unreadCount: Int
    /// Optional, so caches written before these existed still load.
    var sideQuestions: [SideQuestion]? = nil
    var backgroundTasks: [BackgroundTask]? = nil
    var backgroundResults: [BackgroundResult]? = nil
    /// Queued messages held on this device. The ones waiting on the gateway come with its snapshot.
    var heldMessages: [QueuedMessage]? = nil
    /// The chat's goal as last seen, so it shows before the gateway answers and while offline.
    var goal: Goal? = nil
    /// Marked unread, and the message it was marked from (`ChatThread+ReadState.swift`).
    var markedUnreadAt: Date? = nil
    var returnPoint: ReturnPoint? = nil
    /// How full the context was, which the gateway can't say again until the next message.
    var usage: ChatUsage? = nil
}

extension TranscriptItem {
    var isReply: Bool {
        if case .assistant = content { return true }
        return false
    }
}

extension ApprovalPrompt {
    /// The command shortened for one line of text.
    public var shortCommand: String {
        let line = command.split(whereSeparator: \.isNewline).first.map(String.init) ?? command
        return line.count > 60 ? String(line.prefix(59)) + "…" : line
    }
}
