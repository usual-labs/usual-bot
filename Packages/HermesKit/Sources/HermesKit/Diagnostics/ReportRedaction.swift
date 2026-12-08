import Foundation

/// What a problem report may say about the app's own records. It keeps what's known to be safe and
/// leaves out everything else: a field it doesn't know, or a value that doesn't look like a
/// number, a flag or one of the app's own words, goes, even when it might have been harmless.
public enum ReportRedaction {
    /// The fields a `Trace` line may keep: timings, sizes, counts, outcomes and the app's own
    /// words for states. `chat`, `device` and `id` stand for a chat, a device or a turn, and stay
    /// out, as does any field not listed.
    static let keptFields: Set<String> = [
        "ms", "since_launch_ms", "since_submit_ms", "since_changed_ms", "since_foreground_ms", "since_start_ms",
        "offline_ms", "retry_ms", "quiet_ms", "open_ms", "attempt", "bytes", "sent_bytes", "chars", "chats",
        "waiting", "failing", "interfaces", "method", "kind", "status", "origin", "dialect", "link", "reason",
        "error", "outcome", "action", "via", "known", "catch_up", "shown", "unread", "fresh", "loaded",
        "foreground", "reused", "active", "first", "moved", "expensive", "constrained", "version", "build",
    ]

    /// The first word of every line `Trace` logs today (`connect.socket`, `link.dropped`). A line
    /// added later under a new word stays out of reports until it's listed here.
    static let keptEvents: Set<String> = [
        "app", "cache", "chat", "connect", "frame", "glance", "launch", "link", "live_activity", "mac", "media",
        "network", "notification", "presence", "push", "read", "resume", "roster", "rpc", "socket", "stt", "tts",
        "turn", "upload",
    ]

    /// The first word of the gateway's calls (`session.history`), Hermes's and the canonical
    /// protocol's.
    static let keptMethods: Set<String> = [
        "agent", "apps", "approval", "bot_delivery", "browser", "clarify", "client", "commands", "config",
        "connection", "connectors", "cron", "display", "gateway", "groups", "image", "mcp", "message", "model",
        "models", "plugins", "process", "profiles", "prompt", "secret", "session", "sessions", "setup", "skills",
        "slash", "sudo", "terminal", "tools", "usage", "vault", "voice",
    ]

    /// Words a `Span` ends with on their own.
    static let keptWords: Set<String> = ["ok", "error", "none", "changed", "unchanged", "conflict"]

    /// A `Trace` line as a report may show it, or `nil` to leave it out: its name isn't one of
    /// the app's own (`connect.socket`, `link.dropped`).
    public static func traceLine(_ line: String) -> String? {
        let parts = line.split(separator: " ", omittingEmptySubsequences: true).map(String.init)
        guard let name = parts.first, isDotted(name, firstWordIn: keptEvents) else { return nil }
        var kept = [name]
        for part in parts.dropFirst() {
            guard let equals = part.firstIndex(of: "=") else {
                if keptWords.contains(part) { kept.append(part) }
                continue
            }
            let key = String(part[..<equals])
            let value = String(part[part.index(after: equals)...])
            // A method is dotted words (`session.history`), which `isPlain` turns down as a host.
            let allowed = key == "method" ? isDotted(value, firstWordIn: keptMethods) : isPlain(value)
            guard keptFields.contains(key), allowed else { continue }
            kept.append(key + "=" + value)
        }
        return kept.joined(separator: " ")
    }

    /// `connect.socket`, `session.history`: up to three lowercase words between dots, the first one
    /// of `known`. A host name such as `hermes.example.com` looks the same but for its first word.
    static func isDotted(_ text: String, firstWordIn known: Set<String>) -> Bool {
        let words = text.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...3).contains(words.count), text.count <= 48, known.contains(String(words[0])) else { return false }
        return words.allSatisfy { word in
            !word.isEmpty && word.allSatisfy { $0 == "_" || ($0.isASCII && $0.isLowercase) }
        }
    }

    /// A number, a flag or one of the app's words: letters, digits, `.`, `-` and `_`, short, and
    /// not an address.
    static func isPlain(_ value: String) -> Bool {
        guard (1...32).contains(value.count),
            value.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || "._-".contains($0)) })
        else { return false }
        let pieces = value.split(separator: ".", omittingEmptySubsequences: false)
        guard pieces.count > 1 else { return true }
        // With dots, only a version or a decimal: words with dots may be a host, and four numbers
        // with dots are an IPv4 address.
        return pieces.count < 4 && pieces.allSatisfy { !$0.isEmpty && $0.allSatisfy(\.isNumber) }
    }

    /// Where the gateway is, without saying where: what kind of address, and how the app reaches it.
    /// A public address shows as `hermes.example.com`.
    public static func address(_ gateway: GatewayAddress) -> String {
        let scheme = gateway.baseURL.scheme?.lowercased() == "https" ? "https" : "http"
        let host =
            gateway.baseURL.host(percentEncoded: false)?
            .trimmingCharacters(in: CharacterSet(charactersIn: "[]")).lowercased() ?? ""
        if gateway.isTailnet { return String(localized: "a Tailscale address, over \(scheme)") }
        if host == "localhost" || host == "::1" || host.hasPrefix("127.") {
            return String(localized: "this device, over \(scheme)")
        }
        if GatewayAddress.isPrivate(host: host) { return String(localized: "a local network address, over \(scheme)") }
        return String(localized: "hermes.example.com (a public address, not the real one), over \(scheme)")
    }
}
