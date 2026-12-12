import Foundation

extension ApprovalPrompt {
    /// Why it asks, in plain words, for the Simple view's card. A command's `description` is
    /// Hermes's label for the pattern it matched (`approval/detection/patterns.py`, such as
    /// "recursive delete" or "git force push (rewrites remote history)"): a label this knows reads
    /// as what the command does, any other as Hermes wrote it, so a card never hides why it asks.
    /// A folder or site card's line is already plain.
    public var plainDescription: String {
        guard kind == .command else { return description }
        return Self.plainWords(for: description) ?? description.prefix(1).uppercased() + description.dropFirst()
    }

    /// What it asks, in the Simple view's notification: no command or path.
    public var plainAsk: String {
        switch kind {
        case .command: String(localized: "Wants to run a command")
        case .folder: String(localized: "Wants to open a folder")
        case .site: String(localized: "Wants to reach a site")
        }
    }

    /// A chat's notification for it: the command in the Advanced view, only what kind of request
    /// in the Simple one.
    public func waitingAsk(advanced: Bool) -> String {
        advanced ? String(localized: "Wants to run “\(shortCommand)”") : plainAsk
    }

    /// A room's notification for it, which names the Bot asking.
    public func waitingAsk(by name: String, advanced: Bool) -> String {
        if advanced { return String(localized: "\(name) wants to run “\(shortCommand)”") }
        return switch kind {
        case .command: String(localized: "\(name) wants to run a command")
        case .folder: String(localized: "\(name) wants to open a folder")
        case .site: String(localized: "\(name) wants to reach a site")
        }
    }

    /// Under the request in Waiting on you: the command in the Advanced view, what it does in the
    /// Simple one.
    public func waitingDetail(advanced: Bool) -> String {
        advanced ? shortCommand : plainDescription
    }

    /// The first rule whose words are in `label`, so the narrower ones come first: "SQL DELETE" is
    /// a database's, not files'.
    static func plainWords(for label: String) -> String? {
        let label = label.lowercased()
        return wordRules.first { rule in rule.matches.contains { label.contains($0) } }?.words
    }

    private static let wordRules: [(matches: [String], words: String)] = [
        (["sql "], String(localized: "Deletes data in a database")),
        (["force push"], String(localized: "Overwrites code others share")),
        (["reset --hard"], String(localized: "Throws away unsaved code changes")),
        (["git branch"], String(localized: "Deletes a code branch")),
        (
            ["hermes update", "hermes gateway", "hermes launchd", "gateway outside", "hermes/gateway"],
            String(localized: "Restarts Hermes, which stops what your Bots are doing")
        ),
        (
            ["hermes config", "hermes home", "hermes session", "hermes secrets", "approval settings"],
            String(localized: "Changes Hermes's own files")
        ),
        (["exfiltration"], String(localized: "Sends a password file to the internet")),
        (["credential", "ssh key", "metadata endpoint"], String(localized: "Touches passwords or keys")),
        (["remote content", "remote script"], String(localized: "Runs code from the internet")),
        (["obfuscation"], String(localized: "Runs hidden code")),
        (["reverse shell"], String(localized: "Lets another computer control this one")),
        (["fork bomb"], String(localized: "Could freeze the computer")),
        (["disk copy"], String(localized: "Copies a whole disk")),
        (
            [
                "format filesystem", "format drive", "format-volume", "wipe disk", "partitioning", "block device",
                "shadow copies", "delete backups", "free space",
            ],
            String(localized: "Erases a disk or its backups")
        ),
        (
            [
                "registry", "system config", "system file", "boot configuration", "system service", "stop service",
                "service (sc)",
            ],
            String(localized: "Changes system settings")
        ),
        (["project env"], String(localized: "Overwrites a project's settings")),
        (["chmod +x"], String(localized: "Runs a new script")),
        (
            ["permissions", "chown", "acls", "everyone access", "writable"],
            String(localized: "Changes who can open files")
        ),
        (["docker", "podman"], String(localized: "Controls containers")),
        (["kill", "stop-process"], String(localized: "Stops running programs")),
        (["uninstall"], String(localized: "Uninstalls software")),
        (["sudo"], String(localized: "Runs as administrator")),
        (["delete", " rm", "git clean"], String(localized: "Deletes files")),
        (
            ["overwrite", "in-place edit", "copy/move", "create a file", "link a file"],
            String(localized: "Changes important files")
        ),
        (["execution", "execute", "heredoc"], String(localized: "Runs a script")),
    ]
}
