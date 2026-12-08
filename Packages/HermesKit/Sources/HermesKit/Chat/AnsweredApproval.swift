import Foundation

/// An approval you answered, as the transcript keeps it: one quiet line per turn that opens to
/// show each command, folder or site with its answer (`TranscriptItem.Content.approvals`).
public struct AnsweredApproval: Equatable, Sendable, Codable {
    /// What the card asked about. A plain value, so the transcript cache can keep it.
    public enum Subject: String, Equatable, Sendable, Codable {
        case command, folder, site

        init(_ kind: ApprovalPrompt.Kind) {
            switch kind {
            case .command: self = .command
            case .folder: self = .folder
            case .site: self = .site
            }
        }
    }

    /// Shortened as the card showed it: a command, or a folder's path or a site's host.
    public let command: String
    public let choice: ApprovalPrompt.Choice
    /// Rooms only: the member that asked, by name as the room showed it then.
    public let asker: String?
    /// `nil` in caches written before it was kept: a command, as every card was then.
    private let kind: Subject?

    public var subject: Subject { kind ?? .command }

    public init(
        command: String, choice: ApprovalPrompt.Choice, asker: String? = nil, subject: Subject = .command
    ) {
        self.command = command
        self.choice = choice
        self.asker = asker
        kind = subject
    }

    /// The folded line: "Allowed 3 commands · Denied 1", or bare counts ("Allowed 3 · Denied 1")
    /// once a folder or site is among them.
    public static func summary(of answers: [AnsweredApproval]) -> String {
        let allowed = answers.filter { $0.choice != .deny }.count
        let denied = answers.count - allowed
        guard answers.allSatisfy({ $0.subject == .command }) else {
            var parts: [String] = []
            if allowed > 0 { parts.append(String(localized: "Allowed \(allowed)")) }
            if denied > 0 { parts.append(String(localized: "Denied \(denied)")) }
            return parts.joined(separator: " · ")
        }
        var parts: [String] = []
        if allowed > 0 {
            parts.append(
                allowed == 1 ? String(localized: "Allowed 1 command") : String(localized: "Allowed \(allowed) commands")
            )
        }
        if denied > 0 {
            parts.append(
                parts.isEmpty
                    ? (denied == 1
                        ? String(localized: "Denied 1 command") : String(localized: "Denied \(denied) commands"))
                    : String(localized: "Denied \(denied)"))
        }
        return parts.joined(separator: " · ")
    }

    /// A folder or site says which it is above its path or host; a command needs no label.
    public var subjectLabel: String? {
        switch subject {
        case .command: nil
        case .folder: String(localized: "Folder")
        case .site: String(localized: "Site")
        }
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
    /// `from`: where the running turn began. A turn started on another device may have no item that
    /// starts it yet (a photo alone, or a prompt shown only once stored), so a line above that
    /// belongs to the turn before.
    func approvalsLineInTurn(from start: Int = 0) -> Int? {
        for index in indices.reversed() where index >= start {
            if case .approvals = self[index].content { return index }
            if self[index].startsTurn { return nil }
        }
        return nil
    }
}
