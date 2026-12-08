import Foundation

/// A scheduled job an agent runs on its own (a Hermes cron job).
public struct Routine: Identifiable, Equatable, Sendable {
    public let id: String
    public internal(set) var name: String
    /// How the gateway describes the schedule, e.g. "every monday at 9am" or "0 9 * * 1".
    public internal(set) var schedule: String
    /// Runs on schedule; `false` while paused.
    public internal(set) var isOn: Bool
    /// Finished for good, e.g. a one-off that already ran.
    public internal(set) var isFinished: Bool
    public internal(set) var nextRun: Date?
    public internal(set) var lastRun: Date?
    /// The last run failed.
    public internal(set) var lastRunFailed: Bool
    /// What the agent is asked to do each time.
    public internal(set) var prompt: String
    /// Where the output goes, as the gateway stores it: `local`, `bot-chat:<profile>`, `telegram`…
    public internal(set) var deliver: String
    /// The schedule as text the gateway reads back the same way, for editing.
    public internal(set) var scheduleText: String
    /// Why the last run failed, in the gateway's words.
    public internal(set) var lastError: String?
    /// Runs a script or skills, so it needs no prompt of its own.
    public internal(set) var worksWithoutPrompt: Bool
    /// Why the last run's result couldn't be posted where it goes, in the gateway's words. The run
    /// itself may have worked.
    public internal(set) var deliveryError: String?
    /// The last run never started: Hermes's check before a run found something missing, such as a
    /// skill that isn't set up. `lastError` says what.
    public internal(set) var lastRunBlocked: Bool
    /// The clock its schedule keeps: the zone the job is pinned to, or else the gateway's, read
    /// from the offset of its next or last run. `nil` when neither says.
    public internal(set) var timeZone: TimeZone?
    /// Stops for good after this many runs (`repeat.times`); `nil` runs until removed.
    public internal(set) var repeatTimes: Int?
    /// Runs counted toward `repeatTimes` so far.
    public internal(set) var repeatCompleted: Int
    /// Each run is handed the last one's output: `self` in `context_from`.
    public internal(set) var continuity: Bool
    /// Other routines whose output each run is handed, kept as they are when continuity changes.
    public internal(set) var contextFrom: [String]
    /// What a run missed while the gateway was off does: run once when back (`true`), skip
    /// (`false`) or Hermes's default (`nil`).
    public internal(set) var catchUp: Bool?
    /// A run is going on the gateway now, whoever started it (`live_execution`).
    public internal(set) var isRunningNow: Bool
    /// The last run was stopped before it finished.
    public internal(set) var lastRunCancelled: Bool
    /// `once`, `interval` or `cron`, as the gateway parsed the schedule.
    public internal(set) var scheduleKind: String?

    public init(
        id: String, name: String, schedule: String, isOn: Bool, isFinished: Bool = false, nextRun: Date? = nil,
        lastRun: Date? = nil, lastRunFailed: Bool = false, prompt: String = "", deliver: String = "local",
        scheduleText: String? = nil, lastError: String? = nil, worksWithoutPrompt: Bool = false,
        deliveryError: String? = nil, lastRunBlocked: Bool = false, timeZone: TimeZone? = nil,
        repeatTimes: Int? = nil, repeatCompleted: Int = 0, continuity: Bool = false, contextFrom: [String] = [],
        catchUp: Bool? = nil, isRunningNow: Bool = false, lastRunCancelled: Bool = false, scheduleKind: String? = nil
    ) {
        self.id = id
        self.name = name
        self.schedule = schedule
        self.isOn = isOn
        self.isFinished = isFinished
        self.nextRun = nextRun
        self.lastRun = lastRun
        self.lastRunFailed = lastRunFailed
        self.prompt = prompt
        self.deliver = deliver
        self.scheduleText = scheduleText ?? schedule
        self.lastError = lastError
        self.worksWithoutPrompt = worksWithoutPrompt
        self.deliveryError = deliveryError
        self.lastRunBlocked = lastRunBlocked
        self.timeZone = timeZone
        self.repeatTimes = repeatTimes
        self.repeatCompleted = repeatCompleted
        self.continuity = continuity
        self.contextFrom = contextFrom
        self.catchUp = catchUp
        self.isRunningNow = isRunningNow
        self.lastRunCancelled = lastRunCancelled
        self.scheduleKind = scheduleKind
    }

    /// Runs once and is done: a schedule like "in 2h" or a date.
    public var isOneOff: Bool { scheduleKind == "once" }

    /// The clock its times are on when that isn't `device`'s, to name beside them.
    public func otherClock(from device: TimeZone = .current) -> TimeZone? {
        guard let timeZone, timeZone.identifier != device.identifier else { return nil }
        let at = nextRun ?? lastRun ?? .now
        return timeZone.secondsFromGMT(for: at) == device.secondsFromGMT(for: at) ? nil : timeZone
    }

    /// Reads one job from `/api/cron/jobs`. Returns `nil` for anything without an ID.
    init?(job: JSONValue) {
        guard let id = job["id"]?.stringValue else { return nil }
        let state = job["state"]?.stringValue
        let display =
            job["schedule_display"]?.stringValue?.nonBlank ?? job["schedule"]?["display"]?.stringValue
            ?? job["schedule"]?["expr"]?.stringValue ?? ""
        // A one-off's display ("once at 2026-11-02 09:00") doesn't parse again; its time does.
        let editable =
            job["schedule"]?["kind"]?.stringValue == "once"
            ? job["schedule"]?["run_at"]?.stringValue ?? display : display
        let hasSkills: Bool = {
            if case .array(let skills) = job["skills"] { return !skills.isEmpty }
            return job["skill"]?.stringValue?.nonBlank != nil
        }()
        let status = job["last_status"]?.stringValue ?? ""
        // Hermes's check before a run refused to start it (`scheduler_preflight.py`): not a failed
        // run, and not a finished one either.
        let blocked = status == "blocked_config"
        let failed = !blocked && (["error", "failed"].contains(status) || state == "error")
        let context = Self.contextList(job["context_from"])
        self.init(
            id: id,
            name: job["name"]?.stringValue?.nonBlank ?? job["prompt"]?.stringValue?.nonBlank ?? id,
            schedule: display,
            isOn: job["enabled"]?.boolValue != false && state != "paused",
            isFinished: state == "completed",
            nextRun: job["next_run_at"]?.stringValue.flatMap(Self.date),
            lastRun: job["last_run_at"]?.stringValue.flatMap(Self.date),
            lastRunFailed: failed,
            prompt: job["prompt"]?.stringValue ?? "",
            deliver: Self.deliverText(job["deliver"]),
            scheduleText: editable,
            lastError: failed || blocked ? job["last_error"]?.stringValue.map(Self.withoutMarker)?.nonBlank : nil,
            worksWithoutPrompt: hasSkills || job["script"]?.stringValue?.nonBlank != nil,
            deliveryError: job["last_delivery_error"]?.stringValue?.nonBlank, lastRunBlocked: blocked,
            timeZone: Self.clock(of: job), repeatTimes: Self.repeatTimes(job["repeat"]),
            repeatCompleted: Self.whole(job["repeat"]?["completed"]) ?? 0,
            continuity: context.contains { $0.lowercased() == "self" },
            contextFrom: context.filter { $0.lowercased() != "self" }, catchUp: job["catch_up"]?.boolValue,
            isRunningNow: { if case .object = job["live_execution"] { true } else { false } }(),
            lastRunCancelled: status == "cancelled", scheduleKind: job["schedule"]?["kind"]?.stringValue)
    }

    /// `repeat` as Hermes stores it, `{"times": 3, "completed": 1}`, or as a hand-edited job may
    /// hold it, a bare count. A count of 0 or less runs forever.
    private static func repeatTimes(_ value: JSONValue?) -> Int? {
        let times = whole(value?["times"]) ?? whole(value)
        return times.flatMap { $0 > 0 ? $0 : nil }
    }

    private static func whole(_ value: JSONValue?) -> Int? {
        switch value {
        case .number(let number): Int(exactly: number.rounded())
        case .string(let text): Int(text)
        default: nil
        }
    }

    /// `context_from` as a list, or one ID as a string.
    private static func contextList(_ value: JSONValue?) -> [String] {
        switch value {
        case .string(let text): text.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        case .array(let items): items.compactMap(\.stringValue)
        default: []
        }
    }

    /// A blocked run's error leads with the marker Hermes files it under: `[blocked_config] …`,
    /// or `[blocked_config:silent] …` once it has said so.
    private static func withoutMarker(_ error: String) -> String {
        error.replacing(/^\[blocked_config[^\]]*\]\s*/, with: "")
    }

    /// The zone a job is pinned to (`timezone`, Hermes 0.22.6 on), or else the gateway's offset,
    /// which its next or last run carries: Hermes writes both in the clock the job keeps.
    private static func clock(of job: JSONValue) -> TimeZone? {
        if let name = job["timezone"]?.stringValue?.nonBlank, let zone = TimeZone(identifier: name) { return zone }
        for key in ["next_run_at", "last_run_at"] {
            if let text = job[key]?.stringValue, let zone = offset(text) { return zone }
        }
        return nil
    }

    /// The zone of an ISO 8601 time's offset: `Z`, `+01:00`, `-0530`.
    private static func offset(_ text: String) -> TimeZone? {
        if text.hasSuffix("Z") { return TimeZone(secondsFromGMT: 0) }
        guard let match = text.firstMatch(of: /([+-])(\d{2}):?(\d{2})$/), let hours = Int(match.2),
            let minutes = Int(match.3)
        else { return nil }
        let seconds = (hours * 3600 + minutes * 60) * (match.1 == "-" ? -1 : 1)
        return TimeZone(secondsFromGMT: seconds)
    }

    /// Python's `isoformat()`: an offset is always present here, microseconds sometimes.
    static func date(_ text: String) -> Date? {
        if let date = try? Date(text, strategy: .iso8601) { return date }
        let trimmed = text.replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression)
        return try? Date(trimmed, strategy: .iso8601)
    }

    /// Hand-edited jobs may hold a list of targets instead of one comma-separated string.
    private static func deliverText(_ value: JSONValue?) -> String {
        switch value {
        case .string(let text): return text.nonBlank ?? "local"
        case .array(let parts): return parts.compactMap(\.stringValue).joined(separator: ",").nonBlank ?? "local"
        default: return "local"
        }
    }
}

/// Where a routine's output goes: the choices Usual Bot offers, and everything else.
public enum RoutineDelivery: Hashable, Sendable {
    /// Posted into the agent's Bot Chat, the chat Usual Bot shows. The agent reads it and replies.
    case thisChat
    /// Kept only in the routine's past runs.
    case pastRunsOnly
    /// Filed in the Bot's Inbox, unread until opened (Hermes 0.23.6 and later).
    case inbox
    /// Somewhere Usual Bot doesn't set up itself, like Telegram, kept as the gateway has it.
    case elsewhere(String)

    public init(deliver: String, profile: String) {
        let value = deliver.trimmingCharacters(in: .whitespaces).lowercased()
        switch value {
        case "", "local": self = .pastRunsOnly
        case "bot-chat", "bot-chat:\(profile.lowercased())": self = .thisChat
        case "inbox": self = .inbox
        default: self = .elsewhere(deliver)
        }
    }

    /// What the gateway stores for this choice.
    public func value(profile: String) -> String {
        switch self {
        case .thisChat: "bot-chat:\(profile)"
        case .pastRunsOnly: "local"
        case .inbox: "inbox"
        case .elsewhere(let raw): raw
        }
    }

    /// "Telegram and Discord": the places a raw `deliver` names, for saying where output goes.
    public static func places(_ deliver: String, profile: String) -> String {
        let names = deliver.split(separator: ",").map { part -> String in
            let token = part.trimmingCharacters(in: .whitespaces)
            switch RoutineDelivery(deliver: token, profile: profile) {
            case .thisChat: return String(localized: "this chat")
            case .pastRunsOnly: return String(localized: "past runs")
            case .inbox: return String(localized: "the Inbox")
            case .elsewhere:
                let platform = token.split(separator: ":").first.map(String.init) ?? token
                switch platform.lowercased() {
                case "origin": return String(localized: "the chat it was set up from")
                case "all": return String(localized: "every connected app")
                case "bot-chat":
                    let other = token.dropFirst("bot-chat:".count)
                    return String(localized: "\(String(other))'s chat")
                default: return platform.prefix(1).uppercased() + platform.dropFirst()
                }
            }
        }
        return names.formatted(.list(type: .and))
    }
}
