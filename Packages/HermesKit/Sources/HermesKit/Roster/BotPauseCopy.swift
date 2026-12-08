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

    /// Saves `pause` for `profile`, or takes it away. `profiles.configure` merges `ui_meta` key by
    /// key and `null` deletes one, and only Usual Bot writes this key, so it needs no revision.
    static func write(_ pause: BotPause?, profile: String, on channel: JSONRPCChannel) async throws {
        let value: JSONValue
        if let pause {
            let copy = BotPauseCopy(pause)
            value = [
                "pause": [
                    "since": .number(copy.since), "routines": .array(copy.routines.map(JSONValue.string)),
                ]
            ]
        } else {
            value = .null
        }
        let result = try await channel.call(
            "profiles.configure", params: ["name": .string(profile), "ui_meta": .object([namespace: value])])
        guard result["applied"]?["ui_meta"]?.boolValue == true else {
            throw GatewayError.rpc(code: 0, message: String(localized: "The gateway didn't keep it."))
        }
    }
}
