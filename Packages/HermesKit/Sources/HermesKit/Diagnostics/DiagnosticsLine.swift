import Foundation

/// A `Trace` line as the diagnostics file keeps it: one JSON object, with when it happened, the
/// time since launch, the session and the line's own fields.
///
/// `Trace`'s callers already put in only numbers, method names, random IDs and tags. This is the
/// second guard, for the file that leaves the device: what doesn't look like one of those is left
/// out rather than escaped. A value can't hold a space, a slash, a quote, an `@`, a host name or
/// an IPv4 address, so no sentence, path, address or email fits, whatever a caller passes.
enum DiagnosticsLine {
    /// Words a `Span` or an event ends with on their own (`ok`), kept as `"r"`.
    static let keptWords: Set<String> = [
        "ok", "error", "none", "changed", "unchanged", "conflict", "open", "close",
    ]

    /// Fields whose value is a list of event or method names (`rpc,chat.open`): dotted lowercase
    /// words, which elsewhere would look like a host.
    static let namedFields: Set<String> = ["method", "last", "sheet"]

    /// The JSON object for `text` (`name key=value …`), or `nil` when its name isn't one of the
    /// app's own (`chat.open`).
    static func json(_ text: String, at date: Date, sinceLaunch ms: Int, session: String) -> String? {
        let parts = text.split(separator: " ", omittingEmptySubsequences: true)
        guard let name = parts.first.map(String.init), isName(name) else { return nil }
        var out = "{\"t\":\"\(timestamp(date))\",\"up\":\(ms),\"s\":\"\(session)\",\"e\":\"\(name)\""
        var keys: Set<String> = ["t", "up", "s", "e", "r", "dropped"]
        var words: [String] = []
        var dropped = 0
        for part in parts.dropFirst() {
            guard let equals = part.firstIndex(of: "=") else {
                if keptWords.contains(String(part)) { words.append(String(part)) } else { dropped += 1 }
                continue
            }
            let key = String(part[..<equals])
            let value = String(part[part.index(after: equals)...])
            guard isKey(key), keys.insert(key).inserted, let encoded = encode(value, named: namedFields.contains(key))
            else {
                dropped += 1
                continue
            }
            out += ",\"\(key)\":\(encoded)"
        }
        if !words.isEmpty { out += ",\"r\":\"\(words.joined(separator: ","))\"" }
        if dropped > 0 { out += ",\"dropped\":\(dropped)" }
        return out + "}"
    }

    /// `chat.open`, `perf.frames_late`: up to four lowercase words between dots.
    static func isName(_ text: String) -> Bool {
        guard (1...48).contains(text.count) else { return false }
        let words = text.split(separator: ".", omittingEmptySubsequences: false)
        return (1...4).contains(words.count) && words.allSatisfy(isWord)
    }

    private static func isWord(_ word: Substring) -> Bool {
        guard let first = word.first, first.isASCII, first.isLowercase else { return false }
        return word.allSatisfy { $0 == "_" || ($0.isASCII && ($0.isLowercase || $0.isNumber)) }
    }

    private static func isKey(_ key: String) -> Bool {
        (1...32).contains(key.count) && isWord(Substring(key))
    }

    /// A number or flag as itself, anything else allowed as a string; `nil` to leave it out.
    static func encode(_ value: String, named: Bool) -> String? {
        guard (1...1024).contains(value.count) else { return nil }
        if value == "true" || value == "false" { return value }
        if isNumber(value) { return value }
        let pieces = value.split(separator: ",", omittingEmptySubsequences: false)
        guard pieces.allSatisfy({ isPlain($0) || (named && isName(String($0))) }) else { return nil }
        return "\"\(value)\""
    }

    /// An integer or a decimal JSON can read as is: no leading zeros, no `+`.
    static func isNumber(_ value: String) -> Bool {
        var digits = Substring(value)
        if digits.first == "-" { digits = digits.dropFirst() }
        let halves = digits.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...2).contains(halves.count), halves.allSatisfy({ !$0.isEmpty && $0.allSatisfy(\.isASCII) }),
            halves.allSatisfy({ $0.allSatisfy(\.isNumber) })
        else { return false }
        return halves[0] == "0" || halves[0].first != "0"
    }

    /// Letters, digits, `_`, `-` and `:`, or a version or decimal with dots: not a host (`a.b.c`)
    /// and not an IPv4 address (four numbers).
    static func isPlain(_ piece: Substring) -> Bool {
        guard (1...64).contains(piece.count),
            piece.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || "._-:%".contains($0)) })
        else { return false }
        let dotted = piece.split(separator: ".", omittingEmptySubsequences: false)
        guard dotted.count > 1 else { return true }
        return dotted.count < 4 && dotted.allSatisfy { !$0.isEmpty && $0.allSatisfy(\.isNumber) }
    }

    private static let format = Date.ISO8601FormatStyle(includingFractionalSeconds: true, timeZone: .gmt)

    static func timestamp(_ date: Date) -> String { date.formatted(format) }
}
