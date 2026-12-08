import Foundation

/// An approval you answered, as the transcript keeps it: one quiet line per turn that opens to
/// show each command with its answer (`TranscriptItem.Content.approvals`).
public struct AnsweredApproval: Equatable, Sendable, Codable {
    /// Shortened as the card showed it.
    public let command: String
    public let choice: ApprovalPrompt.Choice
    /// Rooms only: the member that asked, by name as the room showed it then.
    public let asker: String?

    public init(command: String, choice: ApprovalPrompt.Choice, asker: String? = nil) {
        self.command = command
        self.choice = choice
        self.asker = asker
    }

    /// The folded line: "Allowed 3 commands · Denied 1".
    public static func summary(of answers: [AnsweredApproval]) -> String {
        let allowed = answers.filter { $0.choice != .deny }.count
        let denied = answers.count - allowed
        var parts: [String] = []
        if allowed > 0 {
            parts.append(
                allowed == 1 ? String(localized: "Allowed 1 command") : String(localized: "Allowed \(allowed) commands"))
        }
        if denied > 0 {
            parts.append(
                parts.isEmpty
                    ? (denied == 1 ? String(localized: "Denied 1 command") : String(localized: "Denied \(denied) commands"))
                    : String(localized: "Denied \(denied)"))
        }
        return parts.joined(separator: " · ")
    }

    /// What the answer was, in a few words, beside the command when the line opens.
    public var answer: String {
        switch choice {
        case .once: String(localized: "Allowed once")
        case .session: String(localized: "Allowed in this chat")
        case .always: String(localized: "Always allowed")
        case .deny: String(localized: "Denied")
        }
    }
}

extension [TranscriptItem] {
    /// The approvals line of the turn under way: answers are kept together until a new turn starts.
    var approvalsLineInTurn: Int? {
        for index in indices.reversed() {
            if case .approvals = self[index].content { return index }
            if self[index].startsTurn { return nil }
        }
        return nil
    }
}
