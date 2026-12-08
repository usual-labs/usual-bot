import Foundation

/// The gateway's copy of a Bot's pause, in the profile's `ui_meta['usual-bot']`: Hermes keeps it in
/// `profile.yaml` and sends it with every roster read, so your other devices show the Bot paused
/// and any of them can resume it. Hermes itself doesn't read it; the routines are what's held.
struct BotPauseCopy: Decodable, Equatable, Sendable {
    /// Unix seconds.
    var since: Double
    var routines: [String]

    init(_ pause: BotPause) {
        since = pause.since.timeIntervalSince1970
        routines = pause.heldRoutines
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        since = (try? container.decodeIfPresent(Double.self, forKey: .since)) ?? 0
        routines = (try? container.decodeIfPresent([String].self, forKey: .routines)) ?? []
    }

    /// The pause as this device keeps it: settled, since another device made it.
    var pause: BotPause {
        var pause = BotPause(since: Date(timeIntervalSince1970: since), heldRoutines: routines)
        pause.isSettled = true
        pause.isOnGateway = true
        return pause
    }

    private enum CodingKeys: String, CodingKey { case since, routines }

    private static let namespace = "usual-bot"

    /// What the gateway holds for `profile` now, and the revision to write against.
    private struct Stored {
        var copy: BotPauseCopy?
        /// `nil` on an older gateway, which reports no revisions and takes writes unguarded.
        var revision: Int?
    }

    private static let attempts = 3

    /// The copy the gateway holds for `profile`, if any: another device's pause.
    static func current(profile: String, on channel: JSONRPCChannel) async throws -> BotPauseCopy? {
        try await read(profile: profile, on: channel).copy
    }

    /// Saves `pause` with whatever another device's copy already holds, so two devices pausing the
    /// same Bot at once both keep the routines they turned off. Guarded by the namespace's
    /// revision, read again on a conflict. Answers the pause as saved.
    static func merge(_ pause: BotPause, profile: String, on channel: JSONRPCChannel) async throws -> BotPause {
        for _ in 0..<attempts {
            let stored = try await read(profile: profile, on: channel)
            var merged = pause
            if let copy = stored.copy {
                merged.heldRoutines = union(copy.routines, pause.heldRoutines)
                merged.since = min(pause.since, Date(timeIntervalSince1970: copy.since))
            }
            if try await write(.object(["pause": BotPauseCopy(merged).json]), profile, stored.revision, channel) {
                return merged
            }
        }
        throw conflict
    }

    /// Takes the copy away for Resume, guarded as `merge` is. Answers the routines it held, which
    /// may be more than this device knew of.
    static func take(profile: String, on channel: JSONRPCChannel) async throws -> [String] {
        for _ in 0..<attempts {
            let stored = try await read(profile: profile, on: channel)
            guard let copy = stored.copy else { return [] }
            if try await write(.null, profile, stored.revision, channel) { return copy.routines }
        }
        throw conflict
    }

    /// `first`, then what `second` adds, without repeats.
    static func union(_ first: [String], _ second: [String]) -> [String] {
        var seen = Set(first)
        return first + second.filter { seen.insert($0).inserted }
    }

    private var json: JSONValue {
        ["since": .number(since), "routines": .array(routines.map(JSONValue.string))]
    }

    private static func read(profile: String, on channel: JSONRPCChannel) async throws -> Stored {
        let list = try await channel.call("profiles.list", params: ["include_sessions": false])
        guard case .array(let rows) = list["profiles"],
            let row = rows.first(where: { $0["name"]?.stringValue == profile })
        else { throw GatewayError.invalidResponse }
        let copy = row["ui_meta"]?[namespace]?["pause"].flatMap { try? $0.decode(BotPauseCopy.self) }
        var revision: Int?
        if case .object(let revisions) = row["ui_meta_revisions"] {
            revision = max(revisions[namespace]?.intValue ?? 0, 0)
        }
        return Stored(copy: copy, revision: revision)
    }

    /// `profiles.configure` merges `ui_meta` key by key and `null` deletes one. Answers `false` when
    /// another device wrote in between.
    private static func write(
        _ value: JSONValue, _ profile: String, _ revision: Int?, _ channel: JSONRPCChannel
    ) async throws -> Bool {
        var params: [String: JSONValue] = ["name": .string(profile), "ui_meta": .object([namespace: value])]
        if let revision { params["ui_meta_expected_revisions"] = [namespace: .number(Double(revision))] }
        let result = try await channel.call("profiles.configure", params: .object(params))
        if result["applied"]?["ui_meta_conflicts"] != nil { return false }
        guard result["applied"]?["ui_meta"]?.boolValue == true else {
            throw GatewayError.rpc(code: 0, message: String(localized: "The gateway didn't keep it."))
        }
        return true
    }

    private static var conflict: GatewayError {
        .rpc(code: 0, message: String(localized: "This Bot's pause was changing on another device. Try again."))
    }
}
