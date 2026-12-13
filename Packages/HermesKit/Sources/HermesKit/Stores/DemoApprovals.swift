#if DEBUG
    import Foundation

    /// The demo's approvals. Forge waits on a command and, behind it, a folder; before them it
    /// asked three times this turn (one allowed for the chat, one denied), which fold into one line,
    /// and it has Always-allow rules. Ops shows what you allowed in its chat; Forge also asks in
    /// the launch room.
    @MainActor
    enum DemoApprovals {
        /// Forge's Always-allow rules, as its `command_allowlist` would hold them: a glob, a
        /// command, and one of Hermes's rule names. Other Bots have none.
        static let rules: [Contact.ID: [String]] = [
            "forge": ["pnpm --filter web *", "docker compose up -d", "script execution via heredoc"]
        ]

        /// Call once the demo's chats play scripted replies: their cards then answer without a gateway.
        static func show(in threads: [Contact.ID: ChatThread]) {
            if let forge = threads["forge"] {
                let answered: [(String, String, ApprovalPrompt.Choice)] = [
                    ("pnpm --filter web test", "Runs the web tests", .once),
                    ("pnpm --filter web build", "Builds the site", .session),
                    ("git push --force origin main", "Force-pushes to the default branch", .deny),
                ]
                for (index, (command, description, choice)) in answered.enumerated() {
                    let prompt = ApprovalPrompt(
                        id: "demo-answered-\(index)", sessionID: "sample", command: command, description: description,
                        choices: [.once, .session, .always])
                    forge.receive(prompt)
                    forge.answer(prompt, with: choice)
                }
            }
            threads["forge"]?.receive(
                ApprovalPrompt(
                    id: "demo-approval", sessionID: "sample",
                    command: "psql \"$STAGING_DATABASE_URL\" -f migrations/0042_search_index.sql",
                    description: "Runs a database migration on staging", choices: [.once, .session, .always]))
            threads["forge"]?.receive(
                ApprovalPrompt(
                    id: "demo-folder", sessionID: "sample", command: "~/Projects/launch-site",
                    description: "Forge could change or delete any file in this folder.",
                    choices: [.once, .always, .deny], kind: .folder(readWrite: true)))
            // You allowed Ops's disk checks for the rest of its chat, so the line over its box shows.
            if let ops = threads["ops"] {
                let check = ApprovalPrompt(
                    id: "demo-allowed", sessionID: "sample", command: "ssh db-1 du -sh /var/*",
                    description: "Runs a command on another server", choices: [.once, .session, .always])
                ops.receive(check)
                ops.answer(check, with: .session)
            }
        }

        /// Forge waiting on a command in the launch room (`groups.state` → `pending_actions`).
        static let roomApproval: JSONValue = [
            "kind": "approval", "member_id": "forge", "task_id": "demo-room-task", "execution_generation": 1,
            "request_id": "demo-room-approval", "session_id": "demo-room-forge",
            "approval": [
                "command": "git push origin launch/search-flag",
                "description": "Pushes to a shared branch", "choices": ["once", "deny"],
            ],
        ]
    }
#endif
