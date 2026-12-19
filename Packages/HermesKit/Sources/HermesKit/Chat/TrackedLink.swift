import Foundation

/// A GitHub pull request or Linear issue a reply links to, which the gateway can look up with the
/// Bot's own GitHub or Linear access (Hermes 1.0's `GET /api/git/github-pr` and
/// `GET /api/linear/issue`). The shapes are the ones Hermes's own desktop app recognises
/// (`apps/desktop/src/lib/github-pr-links.ts`, `linear-issue-links.ts`), so the gateway never
/// answers 400 to one this accepts.
public enum TrackedLink: Hashable, Sendable {
    /// `https://github.com/<owner>/<repo>/pull/<n>[/files…][#…]`
    case pullRequest(owner: String, repo: String, number: Int)
    /// `https://linear.app/<workspace>/issue/<TEAM-123>[/<slug>][#…]`, workspace lowercased and
    /// identifier uppercased.
    case linearIssue(workspace: String, identifier: String)

    public init?(url: URL) {
        guard let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
            let host = url.host()?.lowercased(), url.user == nil, url.password == nil, url.port == nil
        else { return nil }
        // `pathComponents` keeps a trailing slash as its own "/" component.
        let parts = url.pathComponents.filter { $0 != "/" }
        switch host {
        case "github.com", "www.github.com":
            guard parts.count >= 4, parts[2] == "pull", Self.isOwner(parts[0]), Self.isRepo(parts[1]),
                let number = Self.number(parts[3])
            else { return nil }
            self = .pullRequest(owner: parts[0], repo: parts[1], number: number)
        case "linear.app", "www.linear.app":
            guard (3...4).contains(parts.count), parts[1] == "issue", Self.isWorkspace(parts[0]),
                Self.isIdentifier(parts[2])
            else { return nil }
            self = .linearIssue(workspace: parts[0].lowercased(), identifier: parts[2].uppercased())
        default:
            return nil
        }
    }

    /// What the chip says: "PR #123" or "ENG-42".
    public var label: String {
        switch self {
        case .pullRequest(_, _, let number): "PR #\(number)"
        case .linearIssue(_, let identifier): identifier
        }
    }

    /// The same pull request or issue whatever case its address was written in.
    var key: String {
        switch self {
        case .pullRequest(let owner, let repo, let number): "gh:\(owner.lowercased())/\(repo.lowercased())#\(number)"
        case .linearIssue(let workspace, let identifier): "linear:\(workspace)/\(identifier)"
        }
    }

    /// The gateway route that looks it up, as `profile` sees it.
    func path(profile: String) -> String {
        func escaped(_ text: String) -> String {
            text.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? text
        }
        return switch self {
        case .pullRequest(let owner, let repo, let number):
            "/api/git/github-pr?owner=\(escaped(owner))&repo=\(escaped(repo))&number=\(number)"
                + "&profile=\(escaped(profile))"
        case .linearIssue(let workspace, let identifier):
            "/api/linear/issue?workspace=\(escaped(workspace))&identifier=\(escaped(identifier))"
                + "&profile=\(escaped(profile))"
        }
    }

    // GitHub's own rules: 1–39 letters, digits and single inner hyphens.
    private static func isOwner(_ text: String) -> Bool {
        let chars = Array(text)
        guard (1...39).contains(chars.count), chars.first != "-", chars.last != "-", !text.contains("--") else {
            return false
        }
        return chars.allSatisfy { ($0.isASCII && ($0.isLetter || $0.isNumber)) || $0 == "-" }
    }

    private static func isRepo(_ text: String) -> Bool {
        (1...100).contains(text.count) && text != "." && text != ".."
            && text.allSatisfy { ($0.isASCII && ($0.isLetter || $0.isNumber)) || "._-".contains($0) }
    }

    /// 1 to 2³¹−1, without a leading zero.
    private static func number(_ text: String) -> Int? {
        guard (1...10).contains(text.count), text.first != "0", text.allSatisfy({ $0.isASCII && $0.isNumber }),
            let number = Int(text), number <= Int(Int32.max)
        else { return nil }
        return number
    }

    private static func isWorkspace(_ text: String) -> Bool {
        guard let first = text.first, first.isASCII, first.isLetter || first.isNumber, text.count <= 64 else {
            return false
        }
        return text.allSatisfy { ($0.isASCII && ($0.isLetter || $0.isNumber)) || $0 == "_" || $0 == "-" }
    }

    /// A team key (a letter, then up to 9 letters or digits), a hyphen, and a number.
    private static func isIdentifier(_ text: String) -> Bool {
        let halves = text.split(separator: "-", omittingEmptySubsequences: false)
        guard halves.count == 2, let first = halves[0].first, first.isASCII, first.isLetter,
            halves[0].count <= 10, halves[0].allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber) }),
            (1...10).contains(halves[1].count), halves[1].first != "0",
            halves[1].allSatisfy({ $0.isASCII && $0.isNumber })
        else { return false }
        return true
    }
}

/// What the gateway says a linked pull request or issue is now.
public struct TrackedLinkStatus: Equatable, Sendable {
    public enum State: String, Sendable {
        // A pull request's.
        case open, draft, merged, closed
        // A Linear issue's kind of state; its team names the state itself (`name`).
        case triage, backlog, unstarted, started, completed, canceled
    }

    public var state: State
    /// What to call the state: Linear's own name for it ("In Review"), or the pull request's state.
    public var name: String
    public var title: String

    public init(state: State, name: String, title: String) {
        self.state = state
        self.name = name
        self.title = title
    }

    /// The gateway's answer for `link`, or nil for one that doesn't say a known state.
    init?(_ json: JSONValue, for link: TrackedLink) {
        let title = json["title"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        switch link {
        case .pullRequest:
            guard let raw = json["state"]?.stringValue, let state = State(rawValue: raw),
                [.open, .draft, .merged, .closed].contains(state)
            else { return nil }
            self.init(state: state, name: Self.name(of: state), title: title)
        case .linearIssue:
            // The gateway sends `unstarted` for a kind it doesn't know.
            let raw = json["stateType"]?.stringValue ?? "unstarted"
            guard let state = State(rawValue: raw), ![.open, .draft, .merged, .closed].contains(state) else {
                return nil
            }
            let name = json["stateName"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            self.init(state: state, name: name.isEmpty ? Self.name(of: state) : name, title: title)
        }
    }

    private static func name(of state: State) -> String {
        switch state {
        case .open: String(localized: "Open")
        case .draft: String(localized: "Draft")
        case .merged: String(localized: "Merged")
        case .closed: String(localized: "Closed")
        case .triage: String(localized: "Triage")
        case .backlog: String(localized: "Backlog")
        case .unstarted: String(localized: "To do")
        case .started: String(localized: "In progress")
        case .completed: String(localized: "Done")
        case .canceled: String(localized: "Cancelled")
        }
    }
}
