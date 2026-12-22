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

    static func stats(_ message: [String: Any]) -> String {
        statKeys.compactMap { key in
            if key == "codec" { return (message[key] as? String).map { "codec=\(mime($0))" } }
            return (message[key] as? NSNumber).map { "\(key)=\(number($0))" }
        }.joined(separator: " ")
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
