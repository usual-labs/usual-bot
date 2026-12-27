import Foundation

/// What a crash report keeps from the Go runtime's own crash message: built-in Tailscale's node
/// is Go, and a Go panic or fatal error aborts the app with its reason written only to the
/// standard error, which goes nowhere on iPhone. `CrashReports` sends that to a file in Crash
/// Reports, and the next launch reduces it to this and deletes it.
///
/// The dump around it can hold tailnet and device names, `100.x` addresses, endpoints, keys and
/// sign-in URLs, so nothing is copied from it as text: the message is kept only as one of
/// `knownMessages`, written here, and the stack only as function names and file base names.
struct GoCrash: Codable, Equatable, Sendable {
    /// `panic` or `fatal error`.
    var kind: String
    /// The listed message the crash line starts with, or `nil` when it starts with none.
    var message: String?
    /// The crashing goroutine, innermost first: `package.Function (file.go:line)`.
    var goroutine: [String]

    static let maxFrames = 40

    /// Messages of the Go runtime and of Tailscale that say what went wrong and quote nothing.
    /// Kept only as written here: anything the dump has after one (an index, a type, a name) goes.
    /// Longest first, so the closest wins.
    static let knownMessages = [
        "ipnlocal: watchdog timeout",
        "ipnlocal: doneDeadlockCheck called without matching CheckDeadlocks",
        "concurrent map writes",
        "concurrent map read and map write",
        "concurrent map iteration and map write",
        "all goroutines are asleep - deadlock!",
        "runtime: out of memory",
        "out of memory",
        "stack overflow",
        "unexpected signal during runtime execution",
        "unexpected fault address",
        "fault",
        "close of closed channel",
        "close of nil channel",
        "send on closed channel",
        "sync: unlock of unlocked mutex",
        "sync: RUnlock of unlocked RWMutex",
        "sync: Unlock of unlocked RWMutex",
        "sync: negative WaitGroup counter",
        "assignment to entry in nil map",
        "runtime error: invalid memory address or nil pointer dereference",
        "runtime error: index out of range",
        "runtime error: slice bounds out of range",
        "runtime error: integer divide by zero",
        "runtime error: makeslice: len out of range",
        "runtime error: hash of unhashable type",
        "interface conversion",
    ].sorted { $0.count > $1.count }

    /// The last panic or fatal error in `text`, or `nil` when it holds none.
    static func reduce(_ text: String) -> GoCrash? {
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        // Go writes these at the start of a line; a re-panic's own line is indented under it.
        let kinds = ["panic", "fatal error"]
        guard
            let start = lines.lastIndex(where: { line in kinds.contains { line.hasPrefix($0 + ": ") } }),
            let kind = kinds.first(where: { lines[start].hasPrefix($0 + ": ") })
        else { return nil }
        let message = known(String(lines[start].dropFirst(kind.count + 2)))
        return GoCrash(kind: kind, message: message, goroutine: frames(lines[(start + 1)...]))
    }

    /// The listed message `text` starts with, ending there or before a character that isn't a
    /// letter (`index out of range [5]` is `index out of range`; `faultless` isn't `fault`).
    static func known(_ text: String) -> String? {
        knownMessages.first { message in
            guard text.hasPrefix(message) else { return false }
            let next = text.dropFirst(message.count).first
            return next.map { !$0.isLetter } ?? true
        }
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
                if let name = function, let file = fileAndLine(line) { frames.append("\(name) (\(file))") }
                function = nil
            } else {
                function = functionName(line)
            }
        }
        return frames
    }

    /// A function line as Go prints it, without its arguments: `pkg/path.(*T).Method(0x1, {0x2})`
    /// → `pkg/path.(*T).Method`, `created by pkg/path.F in goroutine 7` → `created by pkg/path.F`.
    /// Any other line, such as a stray host name, is `nil`, and its frame is left out.
    static func functionName(_ line: String) -> String? {
        if line.hasPrefix("created by ") {
            let rest = line.dropFirst("created by ".count)
            guard let range = rest.range(of: " in goroutine "),
                !rest[range.upperBound...].isEmpty, rest[range.upperBound...].allSatisfy(\.isASCII),
                rest[range.upperBound...].allSatisfy(\.isNumber)
            else { return nil }
            return codeName(String(rest[..<range.lowerBound])).map { "created by " + $0 }
        }
        // The argument list: Go prints values as `0x…`, `{…}`, `...` and `?`, nothing else.
        guard line.hasSuffix(")"), let open = argumentsStart(line) else { return nil }
        let arguments = line[line.index(after: open)..<line.index(before: line.endIndex)]
        guard arguments.unicodeScalars.allSatisfy(argumentCharacters.contains) else { return nil }
        return codeName(String(line[..<open]))
    }

    /// The parenthesis that opens the last one.
    private static func argumentsStart(_ line: String) -> String.Index? {
        var depth = 0
        for index in line.indices.reversed() {
            if line[index] == ")" { depth += 1 }
            if line[index] == "(" {
                depth -= 1
                if depth == 0 { return index }
            }
        }
        return nil
    }

    /// A package path, then `.` and the function: code-name characters only, no IPv4 address.
    private static func codeName(_ name: String) -> String? {
        let last = name.split(separator: "/").last ?? ""
        guard last.contains("."), !last.hasPrefix("."), !last.hasSuffix("."),
            name.unicodeScalars.allSatisfy(functionCharacters.contains),
            name.range(of: #"\d+\.\d+\.\d+\.\d+"#, options: .regularExpression) == nil
        else { return nil }
        return name
    }

    /// `\t/Users/someone/go/pkg/mod/tailscale.com@v1.104.1/ipn/ipnlocal/local.go:1326 +0x1a4` →
    /// `local.go:1326`. Anything else is `nil`, and its frame is left out.
    static func fileAndLine(_ line: String) -> String? {
        let location = line.trimmingCharacters(in: .whitespaces).split(separator: " ").first.map(String.init) ?? ""
        let base = location.split(separator: "/").last.map(String.init) ?? ""
        let parts = base.split(separator: ":")
        guard parts.count == 2, !parts[1].isEmpty, parts[1].allSatisfy(\.isASCII), parts[1].allSatisfy(\.isNumber),
            parts[0].unicodeScalars.allSatisfy(fileCharacters.contains),
            [".go", ".s", ".c"].contains(where: { parts[0].hasSuffix($0) })
        else { return nil }
        return base
    }

    private static let nameCharacters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-"
    private static let functionCharacters = CharacterSet(charactersIn: nameCharacters + "/*()[]")
    private static let fileCharacters = CharacterSet(charactersIn: nameCharacters)
    private static let argumentCharacters = CharacterSet(charactersIn: "0123456789abcdefx{}., ?")

    /// The report's field.
    var reportValue: [String: Any] {
        var value: [String: Any] = ["kind": kind, "goroutine": goroutine]
        if let message { value["message"] = message }
        return value
    }
}
