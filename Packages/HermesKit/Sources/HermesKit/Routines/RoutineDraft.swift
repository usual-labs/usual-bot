import Foundation

/// What the New Routine and Edit forms hold.
public struct RoutineDraft: Equatable, Sendable {
    public var name: String
    /// What to do each time.
    public var prompt: String
    /// When, as text the gateway parses: "every day at 9am", "0 9 * * 1-5", "every 2h".
    public var schedule: String
    public var delivery: RoutineDelivery
    /// Stop after this many runs; `nil` keeps running. Sent only where the gateway takes it.
    public var repeatTimes: Int?
    /// Each run is handed the last one's output.
    public var continuity: Bool
    /// Runs missed while the gateway was off: run once when back, skip, or Hermes's default (`nil`).
    public var catchUp: Bool?

    public init(
        name: String = "", prompt: String = "", schedule: String = "", delivery: RoutineDelivery = .thisChat,
        repeatTimes: Int? = nil, continuity: Bool = false, catchUp: Bool? = nil
    ) {
        self.name = name
        self.prompt = prompt
        self.schedule = schedule
        self.delivery = delivery
        self.repeatTimes = repeatTimes
        self.continuity = continuity
        self.catchUp = catchUp
    }

    /// A form filled with `routine` as it is.
    public init(_ routine: Routine, profile: String) {
        self.init(
            name: routine.name, prompt: routine.prompt, schedule: routine.scheduleText,
            delivery: RoutineDelivery(deliver: routine.deliver, profile: profile),
            repeatTimes: routine.isOneOff ? nil : routine.repeatTimes, continuity: routine.continuity,
            catchUp: routine.catchUp)
    }

    /// Something to do and a time to do it. An existing routine that runs a script or skills
    /// may have no prompt.
    public func isComplete(editing routine: Routine? = nil) -> Bool {
        guard schedule.nonBlank != nil else { return false }
        return prompt.nonBlank != nil || routine?.worksWithoutPrompt == true
    }

    /// The body for `POST /api/cron/jobs`. A blank name lets the gateway name it from the prompt.
    /// The job keeps `timeZone`'s clock, so a time picked here means the same time on the gateway.
    /// The options go only where `features` says the gateway takes them, and only when set: an
    /// older gateway would drop or refuse a field it doesn't know.
    func createBody(
        profile: String, timeZone: TimeZone = .current, features: RoutineFeatures = .none
    ) -> JSONValue {
        var body: [String: JSONValue] = [
            "name": .string(name.trimmed), "prompt": .string(prompt.trimmed), "schedule": .string(schedule.trimmed),
            "deliver": .string(delivery.value(profile: profile)),
        ]
        if let zone = Self.pin(timeZone) { body["timezone"] = .string(zone) }
        if features.stopAfter, let times = repeatTimes, times > 0, !RoutineSchedule.isOneOff(schedule) {
            body["repeat"] = .number(Double(times))
        }
        if features.continuity, continuity { body["context_from"] = ["self"] }
        if features.missedRuns, let catchUp { body["catch_up"] = .bool(catchUp) }
        return .object(body)
    }

    /// The name Hermes takes for `zone`: an IANA key. A bare offset ("GMT+0100") isn't one.
    static func pin(_ zone: TimeZone) -> String? {
        zone.identifier.wholeMatch(of: /GMT[+-]\d+/) == nil ? zone.identifier : nil
    }

    /// The `updates` for `PUT /api/cron/jobs/{id}`: only what changed, so an unchanged schedule
    /// keeps its next run and other settings the form doesn't show stay as they are.
    func updates(from routine: Routine, profile: String) -> JSONValue {
        var updates: [String: JSONValue] = [:]
        if let name = name.nonBlank, name.trimmed != routine.name { updates["name"] = .string(name.trimmed) }
        if prompt.trimmed != routine.prompt.trimmed { updates["prompt"] = .string(prompt.trimmed) }
        if !RoutineSchedule.same(schedule, routine.scheduleText) { updates["schedule"] = .string(schedule.trimmed) }
        let deliver = delivery.value(profile: profile)
        if delivery != RoutineDelivery(deliver: routine.deliver, profile: profile) {
            updates["deliver"] = .string(deliver)
        }
        // A one-off runs once whatever its count says; Hermes sets it when the schedule changes kind.
        let times = RoutineSchedule.isOneOff(schedule) ? nil : repeatTimes.flatMap { $0 > 0 ? $0 : nil }
        if !RoutineSchedule.isOneOff(schedule), times != routine.repeatTimes {
            // The shape Hermes stores, so the runs counted so far stay counted.
            updates["repeat"] = [
                "times": times.map { JSONValue.number(Double($0)) } ?? JSONValue.null,
                "completed": JSONValue.number(Double(routine.repeatCompleted)),
            ]
        }
        if continuity != routine.continuity {
            // Other routines it reads from stay; an empty list clears the field.
            let sources = routine.contextFrom + (continuity ? ["self"] : [])
            updates["context_from"] = .array(sources.map(JSONValue.string))
        }
        if catchUp != routine.catchUp { updates["catch_up"] = catchUp.map(JSONValue.bool) ?? .null }
        return .object(updates)
    }
}

extension String {
    fileprivate var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
