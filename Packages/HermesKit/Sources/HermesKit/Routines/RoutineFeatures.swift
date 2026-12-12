import Foundation

/// What the gateway's cron routes take beyond a routine's name, prompt, schedule and results.
/// Read from the Hermes version `/api/status` names: no route lists them, and an older gateway
/// drops an unknown field on create or stores it as is on edit, so a choice it can't honour is
/// never offered.
public struct RoutineFeatures: Equatable, Sendable {
    /// Stop a run in flight (`POST /api/cron/jobs/{id}/cancel`).
    public var stop: Bool
    /// "Stop after N runs" (`repeat`).
    public var stopAfter: Bool
    /// "Each run sees the last one's output" (`self` in `context_from`).
    public var continuity: Bool
    /// "Missed runs" (`catch_up`).
    public var missedRuns: Bool

    public init(stop: Bool = false, stopAfter: Bool = false, continuity: Bool = false, missedRuns: Bool = false) {
        self.stop = stop
        self.stopAfter = stopAfter
        self.continuity = continuity
        self.missedRuns = missedRuns
    }

    /// A gateway that didn't say its version: only what every one takes.
    public static let none = RoutineFeatures()
    /// The demo and previews.
    public static let all = RoutineFeatures(stop: true, stopAfter: true, continuity: true, missedRuns: true)

    /// Whether the editor has anything past the basics to show.
    public var hasOptions: Bool { stopAfter || continuity || missedRuns }

    /// The cancel route, `catch_up` and the run ledger that `repeat` and Stop count against came in
    /// Hermes 0.22.6; `continuity` is in 0.22.7's contract. Both read from Hermes's source and
    /// contract, not yet tried against those versions with the app.
    public init(version: String?) {
        guard let version = version.flatMap(Self.parts) else {
            self = .none
            return
        }
        let ledger = version.lexicographicallyPrecedes([0, 22, 6]) == false
        let continuity = version.lexicographicallyPrecedes([0, 22, 7]) == false
        self.init(stop: ledger, stopAfter: ledger, continuity: continuity, missedRuns: ledger)
    }

    /// "0.23.6", "v0.23.6", "0.23.6.dev0", "0.23.6+abc" as `[0, 23, 6]`.
    static func parts(_ version: String) -> [Int]? {
        let text = version.trimmingCharacters(in: .whitespaces).drop { $0 == "v" || $0 == "V" }
        var parts: [Int] = []
        for piece in text.split(separator: ".", maxSplits: 3) {
            let digits = piece.prefix { $0.isNumber }
            guard let number = Int(digits) else { break }
            parts.append(number)
            if parts.count == 3 || digits.count != piece.count { break }
        }
        guard !parts.isEmpty else { return nil }
        return parts + Array(repeating: 0, count: 3 - parts.count)
    }
}
