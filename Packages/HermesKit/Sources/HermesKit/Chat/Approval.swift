import Foundation

/// The gateway asking whether the agent may run a dangerous command, or, in a sandbox, open a
/// folder or reach a site.
public struct ApprovalPrompt: Identifiable, Equatable, Sendable {
    public enum Choice: String, CaseIterable, Sendable {
        /// Run it this time.
        case once
        /// Allow commands like it for the rest of this chat.
        case session
        /// Allow commands like it from now on.
        case always
        case deny
    }

    /// What's asked for (`kind` in Hermes's `ApprovalRequestParams`, v0.23.4). Only the dashboard
    /// (legacy) dialect says; the canonical protocol's prompt has no kind, so it's always a command.
    public enum Kind: Equatable, Sendable {
        case command
        /// A folder in the sandbox: `readWrite` to change files too.
        case folder(readWrite: Bool)
        case site
    }

    /// The server request ID the answer goes back to.
    public let id: String
    public let sessionID: String
    /// Redacted by the gateway before it is sent. For a folder or site, its path or host.
    public let command: String
    public let description: String
    /// What the gateway offers, in its order. `deny` is always possible.
    public let choices: [Choice]
    public let kind: Kind

    init(
        id: String, sessionID: String, command: String, description: String, choices: [Choice],
        kind: Kind = .command
    ) {
        self.id = id
        self.sessionID = sessionID
        self.command = command
        self.description = description
        self.choices = choices.contains(.deny) ? choices : choices + [.deny]
        self.kind = kind
    }

    init?(_ request: ServerRequest) {
        guard request.method == "approval", let sessionID = request.sessionID else { return nil }
        id = request.id
        self.sessionID = sessionID
        let params = request.params
        switch params["kind"]?.stringValue {
        case "access":
            kind = .folder(readWrite: params["access"]?.stringValue == "read_write")
            command = params["path"]?.stringValue ?? params["command"]?.stringValue ?? ""
        case "network":
            kind = .site
            command =
                params["label"]?.stringValue ?? params["host"]?.stringValue ?? params["command"]?.stringValue ?? ""
        default:
            kind = .command
            command = params["command"]?.stringValue ?? ""
        }
        // A folder or site card's one line of risk stands where a command's description does.
        description = params["description"]?.stringValue?.nonBlank ?? params["risk"]?.stringValue ?? ""
        var choices: [Choice] = []
        if case .array(let offered) = params["choices"] {
            choices = offered.compactMap { $0.stringValue.flatMap(Choice.init(rawValue:)) }
        }
        if choices.isEmpty { choices = [.once] }
        if !choices.contains(.deny) { choices.append(.deny) }
        self.choices = choices
    }

    /// Whether a Deny can carry your reason to the Bot. Hermes passes `ApprovalResult.reason` on
    /// for folder and site cards only; a command's deny ignores it, and the canonical protocol's
    /// `approval.respond` has no field for it.
    public var takesReason: Bool { kind != .command }
}
