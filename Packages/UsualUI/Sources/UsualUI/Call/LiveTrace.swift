import Foundation

/// What a GPT-Live call's page reports about its connection, as `Trace` fields: numbers, states and
/// codec names, never words. Nobody has run the page against a real call, so a call's first trace
/// is what tells an empty track from one that arrives and doesn't play.
enum LiveTrace {
    /// The page's `getStats()` sample (`sampleStats` in `live-call.html`), in a fixed order.
    static let statKeys = [
        "at", "codec", "clockRate", "channels", "packetsReceived", "packetsLost", "bytesReceived", "jitter",
        "audioLevel", "totalAudioEnergy", "concealedSamples", "totalSamplesReceived", "packetsSent", "micLevel",
        "muted", "paused", "contextRate",
    ]

    /// `events`, when given, adds the counts of the server's frames so far (`Events.field`).
    static func stats(_ message: [String: Any], events: Events = Events()) -> String {
        let fields = statKeys.compactMap { key in
            if key == "codec" { return (message[key] as? String).map { "codec=\(mime($0))" } }
            return (message[key] as? NSNumber).map { "\(key)=\(number($0))" }
        }
        return (fields + [events.field].compactMap(\.self)).joined(separator: " ")
    }

    /// The server's frames in one call, by type. Only the first of each type is its own
    /// `live.event` line: a line a frame filled the 400-line ring `Trace` keeps for Report a
    /// Problem during a call and pushed out everything else. The rest are counted on `live.stats`.
    struct Events {
        private(set) var counts: [String: Int] = [:]

        /// Counts a frame of `type` (an identifier, `LiveCall.identifier`); `true` for the first.
        mutating func record(_ type: String) -> Bool {
            counts[type, default: 0] += 1
            return counts[type] == 1
        }

        /// `events=response.done:3,session.started:1`, by type; `nil` before any frame.
        var field: String? {
            guard !counts.isEmpty else { return nil }
            return "events=" + counts.sorted { $0.key < $1.key }.map { "\($0.key):\($0.value)" }.joined(separator: ",")
        }
    }

    static func state(_ message: [String: Any]) -> String {
        "connection=\(LiveCall.identifier(message["connection"])) ice=\(LiveCall.identifier(message["ice"]))"
    }

    /// `audio/opus`: letters, digits and the slash only.
    static func mime(_ text: String) -> String {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789/.-")
        let kept = String(text.lowercased().unicodeScalars.filter(allowed.contains)).prefix(32)
        return kept.isEmpty ? "none" : String(kept)
    }

    static func number(_ value: NSNumber) -> String {
        let double = value.doubleValue
        guard double.isFinite else { return "none" }
        if double == double.rounded(), abs(double) < 1e15 { return String(Int64(double)) }
        return String(format: "%.4g", double)
    }
}
