import Foundation

/// What a problem report carries besides the user's own words: the app, the device, the gateway in
/// general terms, the connection and the last few minutes of `Trace`, with everything private left
/// out (`ReportRedaction`). The form shows all of it before anything goes, and nothing goes until
/// the user sends it themselves: there's no upload, only Share, Save, Copy and a GitHub issue.
public struct ProblemReport: Equatable, Sendable {
    /// One part of what's included, as the form shows it and the text lists it.
    public struct Section: Equatable, Sendable, Identifiable {
        public let title: String
        public let lines: [String]
        /// The `Trace` events, which the text puts in a code block.
        var isEvents = false
        public var id: String { title }
    }

    public var appVersion: String
    public var build: String
    /// "macOS 26.1 (Build 25B78)".
    public var system: String
    /// The model identifier, such as `Mac15,6` or `iPhone17,1`: a kind of device, not this one.
    public var device: String
    /// What the gateway is, in general terms; `nil` when not signed in.
    public var gateway: [String]?
    public var connection: String
    /// The error the report was opened from.
    public var errorCode: ErrorCode?
    /// `Trace` lines already redacted, each with how long before the report it came.
    public var events: [String]
    /// How far back `events` go.
    public var minutes: Int

    /// Where the repository takes issues. A link the app already shows (Help, About).
    public static let issuesURL = URL(string: "https://github.com/usual-labs/usual-bot/issues/new")!
    /// Browsers and GitHub turn away longer links.
    static let issueURLLimit = 7000

    /// Everything included, in the order the text has it.
    public var sections: [Section] {
        var sections: [Section] = []
        if let errorCode { sections.append(Section(title: String(localized: "Error"), lines: [errorCode.rawValue])) }
        sections.append(
            Section(
                title: String(localized: "App"),
                lines: [String(localized: "Usual Bot \(appVersion) (\(build))"), system, device]))
        if let gateway { sections.append(Section(title: String(localized: "Gateway"), lines: gateway)) }
        sections.append(Section(title: String(localized: "Connection"), lines: [connection]))
        sections.append(
            Section(
                title: String(localized: "Last \(minutes) minutes of events"),
                lines: events.isEmpty ? [String(localized: "None")] : events, isEvents: !events.isEmpty))
        return sections
    }

    /// The whole report as plain text, Markdown enough for a GitHub issue: the user's words, then
    /// every section. `leavingOut` drops that many of the oldest events, to fit a link.
    public func text(whatHappened: String, leavingOut dropped: Int = 0) -> String {
        let words = whatHappened.trimmingCharacters(in: .whitespacesAndNewlines)
        var parts = [
            "## " + String(localized: "What happened"), words.isEmpty ? String(localized: "(Not written)") : words,
        ]
        for section in sections {
            parts.append("")
            parts.append("## " + section.title)
            if section.isEvents {
                let kept = Array(events.dropFirst(dropped))
                if dropped > 0 {
                    parts.append(String(localized: "(\(dropped) earlier events left out to fit a link.)"))
                }
                parts.append("```\n" + kept.joined(separator: "\n") + "\n```")
            } else {
                parts.append(section.lines.joined(separator: "\n"))
            }
        }
        return parts.joined(separator: "\n")
    }

    /// A new GitHub issue, for the user to read and submit in the browser.
    public struct Issue: Equatable, Sendable {
        public let url: URL
        /// The report is in the link. When it isn't, the issue asks for it to be pasted: the
        /// user's own words alone were too long for a link, so the caller copies the report.
        public let carriesReport: Bool
    }

    /// The report as a new GitHub issue, dropping the oldest events, then all of them, to fit a
    /// link; a screenshot can't go in one. Too long even so, an issue that asks for it pasted.
    public func issue(whatHappened: String) -> Issue {
        let title =
            errorCode.map { String(localized: "Problem report: \($0.rawValue)") }
            ?? String(localized: "Problem report")
        var drops = Array(stride(from: 0, to: events.count, by: 10))
        drops.append(events.count)
        for dropped in drops {
            if let url = Self.issueURL(title: title, body: text(whatHappened: whatHappened, leavingOut: dropped)) {
                return Issue(url: url, carriesReport: true)
            }
        }
        let paste = String(
            localized:
                "The report was too long for a link. Usual Bot copied it: paste it here, and read it before you submit."
        )
        return Issue(url: Self.issueURL(title: title, body: paste) ?? Self.issuesURL, carriesReport: false)
    }

    /// The new-issue link with `title` and `body`, or `nil` when it's longer than `issueURLLimit`.
    static func issueURL(title: String, body: String) -> URL? {
        // Encoded by hand: `queryItems` leaves `+` as is, which GitHub reads as a space.
        let query = "title=\(encoded(title))&body=\(encoded(body))"
        guard let url = URL(string: issuesURL.absoluteString + "?" + query),
            url.absoluteString.count <= issueURLLimit
        else { return nil }
        return url
    }

    /// RFC 3986's unreserved characters; everything else is percent-encoded.
    private static let unreserved = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")

    private static func encoded(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: unreserved) ?? ""
    }

    /// The lines a report keeps from `lines`, newest last, each led by how long before `now` it came.
    static func events(_ lines: [Trace.Line], now: Date) -> [String] {
        lines.compactMap { line in
            guard let text = ReportRedaction.traceLine(line.text) else { return nil }
            let seconds = max(0, Int(now.timeIntervalSince(line.at).rounded()))
            return String(format: "-%02d:%02d ", seconds / 60, seconds % 60) + text
        }
    }
}

// MARK: - This device

extension ProblemReport {
    /// The app's version and build, from its bundle.
    static var appVersion: (version: String, build: String) {
        let info = Bundle.main.infoDictionary ?? [:]
        return (info["CFBundleShortVersionString"] as? String ?? "?", info["CFBundleVersion"] as? String ?? "?")
    }

    static var system: String {
        #if os(macOS)
            let name = "macOS"
        #else
            let name = "iOS"
        #endif
        return name + " "
            + ProcessInfo.processInfo.operatingSystemVersionString
            .replacingOccurrences(of: "Version ", with: "")
    }

    /// `hw.model` on a Mac (`Mac15,6`); the machine name on iPhone (`iPhone17,1`), or the
    /// Simulator's.
    static var device: String {
        #if os(macOS)
            var size = 0
            sysctlbyname("hw.model", nil, &size, nil, 0)
            guard size > 0 else { return "Mac" }
            var bytes = [CChar](repeating: 0, count: size)
            sysctlbyname("hw.model", &bytes, &size, nil, 0)
            return String(decoding: bytes.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self)
        #else
            if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
                return simulated + " (Simulator)"
            }
            var system = utsname()
            uname(&system)
            return withUnsafeBytes(of: &system.machine) { raw in
                String(decoding: raw.prefix { $0 != 0 }, as: UTF8.self)
            }
        #endif
    }
}
