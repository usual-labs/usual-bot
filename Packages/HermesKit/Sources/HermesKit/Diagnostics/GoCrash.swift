import Foundation

/// What a crash report keeps from the Go runtime's own crash message: built-in Tailscale's node
/// is Go, and a Go panic or fatal error aborts the app with its reason written only to the
/// standard error, which goes nowhere on iPhone. `CrashReports` sends that to a file in Crash
/// Reports, and the next launch reduces it to this and deletes it.
///
/// The dump around it can hold tailnet and device names, `100.x` addresses, endpoints, keys and
/// sign-in URLs, so nothing is copied as is: the message keeps only plain words, the stack only
/// function names and file base names.
struct GoCrash: Codable, Equatable, Sendable {
    /// `panic` or `fatal error`.
    var kind: String
    /// The first line of the message, plain words only (`plainWords`).
    var message: String
    /// The crashing goroutine, innermost first: `package.Function (file.go:line)`.
    var goroutine: [String]

    static let maxFrames = 40
    static let maxWords = 40
    static let removed = "[removed]"

    /// The last panic or fatal error in `text`, or `nil` when it holds none.
    static func reduce(_ text: String) -> GoCrash? {
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        // Go writes these at the start of a line; a re-panic's own line is indented under it.
        let kinds = ["panic", "fatal error"]
        guard
            let start = lines.lastIndex(where: { line in kinds.contains { line.hasPrefix($0 + ": ") } }),
            let kind = kinds.first(where: { lines[start].hasPrefix($0 + ": ") })
        else { return nil }
        let message = plainWords(String(lines[start].dropFirst(kind.count + 2)))
        return GoCrash(kind: kind, message: message, goroutine: frames(lines[(start + 1)...]))
    }

    /// Keeps each word made only of ASCII letters, at most 24 of them, with the punctuation around
    /// it (`ipnlocal:`, `(recovered)`); every other token, and each run of them, becomes
    /// `[removed]`. Names with a digit, dot, dash, `@`, `/` or `:` inside go: hosts, addresses,
    /// URLs, keys, paths. A name that is a plain word gets through, as any word would.
    static func plainWords(_ text: String) -> String {
        var kept: [String] = []
        for token in text.split(whereSeparator: \.isWhitespace).prefix(maxWords) {
            let core = token.trimmingCharacters(in: CharacterSet(charactersIn: "[](){}<>:;,.!?'\"`"))
            let plain = (1...24).contains(core.count) && core.allSatisfy { $0.isASCII && $0.isLetter }
            if plain {
                kept.append(String(token))
            } else if kept.last != removed {
                kept.append(removed)
            }
        }
        return kept.joined(separator: " ")
    }

    /// The frames of the first goroutine after the message: Go prints the crashing one first.
    private static func frames(_ lines: ArraySlice<String>) -> [String] {
        guard let header = lines.firstIndex(where: { $0.hasPrefix("goroutine ") && $0.hasSuffix(":") })
        else { return [] }
        var frames: [String] = []
        var function: String?
        for line in lines[(header + 1)...] {
            if line.isEmpty || frames.count == maxFrames { break }
            if line.hasPrefix("\t") {
                guard let name = function else { continue }
                frames.append("\(name) (\(fileAndLine(line)))")
                function = nil
            } else {
                function = functionName(line)
            }
        }
        return frames
    }

    /// `pkg.(*T).Method(0x1, {0x2})` → `pkg.(*T).Method`; `created by pkg.F in goroutine 7` →
    /// `created by pkg.F`. These are compiled names, not data, but a line that isn't one shouldn't
    /// pass: anything but code-name characters, or an IPv4 address, makes it `[removed]`.
    static func functionName(_ line: String) -> String? {
        if line.hasPrefix("...") { return nil }
        var name = line
        var prefix = ""
        if name.hasPrefix("created by ") {
            prefix = "created by "
            name = String(name.dropFirst(prefix.count))
            if let range = name.range(of: " in goroutine ") { name = String(name[..<range.lowerBound]) }
        } else if name.hasSuffix(")") {
            // The argument list: the parenthesis that opens the last one.
            var depth = 0
            for index in name.indices.reversed() {
                if name[index] == ")" { depth += 1 }
                if name[index] == "(" {
                    depth -= 1
                    if depth == 0 {
                        name = String(name[..<index])
                        break
                    }
                }
            }
        }
        let code =
            !name.isEmpty && name.unicodeScalars.allSatisfy(functionCharacters.contains)
            && name.range(of: #"\d+\.\d+\.\d+\.\d+"#, options: .regularExpression) == nil
        return prefix + (code ? name : removed)
    }

    /// `\t/Users/someone/go/pkg/mod/tailscale.com@v1.104.1/ipn/ipnlocal/local.go:1326 +0x1a4` →
    /// `local.go:1326`. Anything else is `?`.
    static func fileAndLine(_ line: String) -> String {
        let location = line.trimmingCharacters(in: .whitespaces).split(separator: " ").first.map(String.init) ?? ""
        let base = location.split(separator: "/").last.map(String.init) ?? ""
        let parts = base.split(separator: ":")
        guard parts.count == 2, !parts[1].isEmpty, parts[1].allSatisfy(\.isASCII), parts[1].allSatisfy(\.isNumber),
            parts[0].unicodeScalars.allSatisfy(fileCharacters.contains),
            [".go", ".s", ".c"].contains(where: { parts[0].hasSuffix($0) })
        else { return "?" }
        return base
    }

    private static let nameCharacters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-"
    private static let functionCharacters = CharacterSet(charactersIn: nameCharacters + "/*()[]")
    private static let fileCharacters = CharacterSet(charactersIn: nameCharacters)

    /// The report's field.
    var reportValue: [String: Any] { ["kind": kind, "message": message, "goroutine": goroutine] }
}
