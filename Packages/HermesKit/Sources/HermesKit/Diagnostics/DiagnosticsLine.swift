import CryptoKit
import Foundation

/// A `Trace` line as the diagnostics file keeps it: one JSON object, with when it happened, the
/// time since launch, the session and the line's own fields.
///
/// `Trace`'s callers already put in only numbers, method names, random IDs and tags. This is the
/// second guard, for the file that leaves the device: what doesn't look like one of those is left
/// out rather than escaped. A value can't hold a space, a slash, a quote, an `@` or a `:`, or have
/// three or more parts between dots, so no sentence, path, email, URL, dotted host name, IPv4 or
/// IPv6 address fits. One plain word still does, a host name without dots included: only
/// `Trace`'s rule for its callers keeps names out of those.
///
/// A chat's `Trace.tag` is the same on every device, and anyone who guesses a Bot's name can work
/// it out. In the file it's hashed again with a key kept on this device (`tagFields`), so tags
/// still match within one device's recording but can't be worked out from the export.
enum DiagnosticsLine {
    /// Fields that hold a `Trace.tag`.
    static let tagFields: Set<String> = ["chat", "from", "device"]

    /// What becomes of `tagFields`: the file's are salted, or left out without a key.
    enum Tags {
        case asLogged
        case salted(SymmetricKey)
        case leftOut
    }

    /// Words a `Span` or an event ends with on their own (`ok`), kept as `"r"`.
    static let keptWords: Set<String> = [
        "ok", "error", "none", "changed", "unchanged", "conflict", "open", "close",
    ]

    /// Fields whose value is a list of event or method names (`rpc,chat.open`): dotted lowercase
    /// words, which elsewhere would look like a host.
    static let namedFields: Set<String> = ["method", "last", "sheet", "ages"]

    /// The JSON object for `text` (`name key=value …`), or `nil` when its name isn't one of the
    /// app's own (`chat.open`).
    static func json(
        _ text: String, at date: Date, sinceLaunch ms: Int, session: String, tags: Tags = .asLogged
    ) -> String? {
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
            var value = String(part[part.index(after: equals)...])
            if tagFields.contains(key) {
                switch tags {
                case .asLogged: break
                case .salted(let salt): value = isTag(value) ? salted(value, with: salt) : ""
                case .leftOut: value = ""
                }
            }
            guard isKey(key), keys.insert(key).inserted, let encoded = encode(value, key: key)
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

    /// Eight lowercase hex digits, as `Trace.tag` makes.
    static func isTag(_ value: String) -> Bool {
        value.count == 8 && value.allSatisfy { $0.isHexDigit && !$0.isUppercase }
    }

    /// `tag` hashed with this device's key: eight hex digits again.
    static func salted(_ tag: String, with salt: SymmetricKey) -> String {
        HMAC<SHA256>.authenticationCode(for: Data(tag.utf8), using: salt)
            .prefix(4).map { String(format: "%02x", $0) }.joined()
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
    static func encode(_ value: String, key: String) -> String? {
        guard (1...1024).contains(value.count) else { return nil }
        if value == "true" || value == "false" { return value }
        if isNumber(value) { return value }
        let pieces = value.split(separator: ",", omittingEmptySubsequences: false)
        guard pieces.allSatisfy({ isPlain($0, key: key) }) else { return nil }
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

    /// The one filter for a word in a value: at most 40 letters, digits, `_`, `-`, `%` and dots,
    /// and no token (a run of 20 or more letters and digits that mixes both, as hex and base64
    /// do). A dot only in a decimal (`27.5`), or in `namedFields` a name (`chat.open`); two or more
    /// only in a gateway method (`session.events.since`) whose first word is one of
    /// `ReportRedaction.keptMethods`. So no host (`hermes.example.com`), address in parts
    /// (`10.0.1`, `10.0.0.1`) or IPv6 address (`fe80::1`) gets in.
    static func isPlain(_ piece: Substring, key: String) -> Bool {
        guard (1...40).contains(piece.count),
            piece.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || "._-%".contains($0)) }),
            !hasToken(piece)
        else { return false }
        let dotted = piece.split(separator: ".", omittingEmptySubsequences: false)
        switch dotted.count {
        case 1: return true
        case 2:
            return dotted.allSatisfy { !$0.isEmpty && $0.allSatisfy(\.isNumber) }
                || (namedFields.contains(key) && isName(String(piece)))
        default:
            return key == "method" && isName(String(piece))
                && ReportRedaction.keptMethods.contains(String(dotted[0]))
        }
    }

    /// A run of 20 or more letters and digits with both in it: a key, a hash or an ID.
    private static func hasToken(_ piece: Substring) -> Bool {
        var run = 0
        var letters = false
        var digits = false
        for character in piece {
            if character.isLetter || character.isNumber {
                run += 1
                letters = letters || character.isLetter
                digits = digits || character.isNumber
                if run >= 20, letters, digits { return true }
            } else {
                run = 0
                letters = false
                digits = false
            }
        }
        return false
    }

    private static let format = Date.ISO8601FormatStyle(includingFractionalSeconds: true, timeZone: .gmt)

    static func timestamp(_ date: Date) -> String { date.formatted(format) }
}
