import Foundation

/// One time a routine ran, from `/api/cron/jobs/{id}/runs`.
///
/// An agent run is a stored session whose messages can be read. A script-only run left an output
/// file, and the gateway sends only a short preview of it.
public struct RoutineRun: Identifiable, Equatable, Sendable {
    public enum Status: Equatable, Sendable {
        case running
        case finished
        /// Stopped without a final reply from the agent.
        case incomplete
        case failed
        /// Never started: Hermes's check before a run stopped it.
        case didNotRun
        /// Stopped while it ran, with Stop or by deleting the routine.
        case cancelled
        /// Its time passed while the gateway was off, and it was skipped.
        case missed
    }

    public let id: String
    public let started: Date
    public let status: Status
    /// The first part of what it said, when the gateway sends one.
    public let preview: String?
    /// A script-only run: there are no messages to open, only `preview`.
    public let isScriptOnly: Bool
    /// Why it failed, never started or was stopped, in the gateway's words.
    public let reason: String?
    /// When it ended; `nil` while it runs, and for a script-only run, whose row has only its start.
    public let ended: Date?

    public init(
        id: String, started: Date, status: Status, preview: String? = nil, isScriptOnly: Bool = false,
        reason: String? = nil, ended: Date? = nil
    ) {
        self.id = id
        self.started = started
        self.status = status
        self.preview = preview
        self.isScriptOnly = isScriptOnly
        self.reason = reason
        self.ended = ended
    }

    /// How long it took, once it has ended.
    public var duration: TimeInterval? {
        guard let ended, ended >= started, !isScriptOnly else { return nil }
        return ended.timeIntervalSince(started)
    }

    /// Reads one row. Session rows and `cron_output` rows share the session list's shape.
    init?(row: JSONValue) {
        guard let id = row["id"]?.stringValue, let started = Self.seconds(row["started_at"]) else { return nil }
        // An agent run's session preview is its first message, which is Hermes's own cron
        // instructions ("[IMPORTANT: You are running as a scheduled cron job…"), not what it said.
        let preview = row["preview"]?.stringValue?.nonBlank.flatMap { $0.hasPrefix("[IMPORTANT:") ? nil : $0 }
        // A ledger status leads the title where the gateway knows one: "FAILED · error",
        // "CANCELLED · cancelled on request (Stop)", "MISSED · missed ×3 (…)" (Hermes 0.22.6 on).
        let title = row["title"]?.stringValue ?? ""
        let parts = title.components(separatedBy: " · ")
        let label = parts.first?.uppercased() ?? ""
        let said = parts.count > 1 ? parts.dropFirst().joined(separator: " · ").nonBlank : nil
        if id.hasPrefix("cron_output:") || row["source"]?.stringValue == "cron_output" {
            let status: Status =
                switch label {
                case "FAILED", "ERROR": .failed
                case "CANCELLED": .cancelled
                case "MISSED": .missed
                default: .finished
                }
            self.init(
                id: id, started: started, status: status, preview: preview, isScriptOnly: true,
                reason: status == .finished ? nil : said)
            return
        }
        let ended = Self.seconds(row["ended_at"])
        if label == "CANCELLED" {
            self.init(id: id, started: started, status: .cancelled, preview: preview, reason: said, ended: ended)
            return
        }
        let status: Status
        if row["ended_at"] == nil || row["ended_at"] == .null {
            // `is_active` only means something happened in the last five minutes; `scheduler_owned`,
            // where the gateway sends it, is whether the run still holds its claim. A run Hermes
            // refused before asking the agent anything never ends its session.
            let live = row["scheduler_owned"]?.boolValue ?? (row["is_active"]?.boolValue == true)
            if live {
                status = .running
            } else {
                status = row["message_count"] == .number(0) ? .didNotRun : .incomplete
            }
        } else {
            status = row["end_reason"]?.stringValue == "cron_incomplete_no_output" ? .incomplete : .finished
        }
        self.init(id: id, started: started, status: status, preview: preview, ended: ended)
    }

    private static func seconds(_ value: JSONValue?) -> Date? {
        if case .number(let seconds) = value { return Date(timeIntervalSince1970: seconds) }
        return nil
    }
}

extension HistoryMessage {
    /// A stored message from `/api/sessions/{id}/messages`: the database row, not `session.resume`'s
    /// projection, so the text is `content` and a tool's name is `tool_name`.
    init?(storedRow row: JSONValue) {
        guard let role = row["role"]?.stringValue, row["display_kind"]?.stringValue != "hidden" else { return nil }
        let timestamp: Double? = {
            if case .number(let seconds) = row["timestamp"] { return seconds }
            return nil
        }()
        self.init(
            role: role, text: row["display_content"]?.stringValue ?? row["content"]?.stringValue,
            name: row["tool_name"]?.stringValue, toolCallId: row["tool_call_id"]?.stringValue, timestamp: timestamp,
            displayKind: row["display_kind"]?.stringValue)
    }
}
