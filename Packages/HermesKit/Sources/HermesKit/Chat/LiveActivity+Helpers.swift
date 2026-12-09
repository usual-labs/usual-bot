import Foundation

extension LiveActivity {
    /// A subagent the turn handed part of the work to. A finished turn keeps its finished helpers
    /// in the transcript (`TranscriptItem.Content.progress`), so every field added later is
    /// optional: older caches don't have it.
    public struct Helper: Identifiable, Equatable, Sendable, Codable {
        public enum Status: String, Sendable, Codable { case running, done, failed, stopped }

        public let id: String
        public var goal: String
        public var status = Status.running
        /// The tool it used last, and on what.
        public var tool: String?
        public var detail: String?
        /// Hermes's ID for it, which Stop, Steer and its output need. Older gateways leave it out.
        public var subagentID: String?
        /// When it started, as Hermes said (`subagent.list`) or when this app heard.
        public var startedAt: Date?
        /// How long it ran, once it's finished.
        public var seconds: Double?
        /// The model it runs on, when Hermes says.
        public var model: String?
        /// The last thing you told it, while it runs.
        public var steer: String?
        /// `false` when Hermes says it can't take a message now (`accepting_steer`).
        public var acceptsSteer: Bool?

        public var isRunning: Bool { status == .running }

        /// It's over: it isn't doing anything now, and its time is up.
        mutating func end(_ status: Status, at date: Date, seconds: Double? = nil) {
            self.status = status
            self.seconds = seconds ?? self.seconds ?? startedAt.map(date.timeIntervalSince)
            tool = nil
            detail = nil
            steer = nil
        }
    }

    /// Follows one helper's `subagent.*` event.
    mutating func updateHelper(_ type: String, _ payload: JSONValue, at date: Date) {
        // Hermes may leave the ID out; then a helper is its place in the batch, as in its own app.
        let goal = payload["goal"]?.stringValue?.nonBlank
        let place = "\(payload["parent_id"]?.stringValue ?? "root"):\(payload["task_index"]?.intValue ?? 0)"
        let subagentID = payload["subagent_id"]?.stringValue?.nonBlank
        let id = subagentID ?? "\(place):\(goal ?? "")"
        var helper = helpers.first { $0.id == id } ?? Helper(id: id, goal: goal ?? String(localized: "Helper"))
        if let goal { helper.goal = goal }
        if let subagentID { helper.subagentID = subagentID }
        if let model = payload["model"]?.stringValue?.nonBlank { helper.model = model }
        // Its clock starts when it does; one waiting for a free slot hasn't started.
        if type == "subagent.start" || helper.startedAt == nil { helper.startedAt = date }
        if let tool = payload["tool_name"]?.stringValue?.nonBlank {
            helper.tool = tool
            helper.detail = payload["tool_preview"]?.stringValue?.nonBlank
        }
        if type == "subagent.complete" {
            helper.end(
                Self.outcome(payload["status"]?.stringValue), at: date,
                seconds: Self.number(payload["duration_seconds"]))
        }
        upsert(helper)
    }

    /// Takes `subagent.list`'s live children, so a chat that attaches while helpers run shows them.
    /// One this app thought running that the list leaves out ended while it wasn't looking, and
    /// goes; one first heard of after the list was asked for (`asked`) may be too new for it.
    mutating func adoptHelpers(_ rows: JSONValue?, asked: Date) {
        guard case .array(let rows) = rows else { return }
        var listed: Set<String> = []
        for row in rows {
            guard let subagentID = row["subagent_id"]?.stringValue?.nonBlank else { continue }
            let status = row["status"]?.stringValue
            guard status == nil || status == "running" || status == "queued" else { continue }
            listed.insert(subagentID)
            let goal = row["goal"]?.stringValue?.nonBlank
            var helper =
                helpers.first { $0.subagentID == subagentID || $0.id == subagentID }
                ?? Helper(id: subagentID, goal: goal ?? String(localized: "Helper"))
            helper.subagentID = subagentID
            helper.status = .running
            if let goal { helper.goal = goal }
            if let model = row["model"]?.stringValue?.nonBlank { helper.model = model }
            if let started = Self.number(row["started_at"]), status != "queued" {
                helper.startedAt = Date(timeIntervalSince1970: started)
            }
            if helper.tool == nil, let tool = row["last_tool"]?.stringValue?.nonBlank { helper.tool = tool }
            if let accepts = row["accepting_steer"]?.boolValue { helper.acceptsSteer = accepts }
            upsert(helper)
        }
        helpers.removeAll { helper in
            guard helper.isRunning, let id = helper.subagentID, !listed.contains(id) else { return false }
            return (helper.startedAt ?? .distantPast) < asked
        }
    }

    /// Changes one helper, by ID; nothing when it's gone.
    mutating func changeHelper(_ id: String, _ change: (inout Helper) -> Void) {
        guard let index = helpers.firstIndex(where: { $0.id == id }) else { return }
        change(&helpers[index])
    }

    /// The reply was stopped, on a gateway that can't list helpers: they're taken as stopped.
    mutating func stopRunningHelpers(at date: Date) {
        for index in helpers.indices where helpers[index].isRunning { helpers[index].end(.stopped, at: date) }
    }

    private mutating func upsert(_ helper: Helper) {
        if let index = helpers.firstIndex(where: { $0.id == helper.id }) {
            helpers[index] = helper
        } else {
            helpers.append(helper)
        }
    }

    /// Hermes's terminal statuses: `completed`, `interrupted`, and the rest are failures.
    static func outcome(_ status: String?) -> Helper.Status {
        switch status {
        case nil, "completed": .done
        case "interrupted": .stopped
        default: .failed
        }
    }

    private static func number(_ value: JSONValue?) -> Double? {
        if case .number(let number) = value { return number }
        return nil
    }
}
