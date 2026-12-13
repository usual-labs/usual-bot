import Foundation
import Observation

/// A part of a Bot's `config.yaml` Hermes ignores, as it warns at launch: Hermes 1.0's
/// `GET /api/config/issues`, such as a custom provider with no URL or a timezone it doesn't know.
public struct ConfigIssue: Decodable, Hashable, Sendable {
    /// `error` or `warning`.
    public let severity: String
    public let message: String
    /// What to change, in Hermes's words. May be empty.
    public let hint: String

    public var isError: Bool { severity == "error" }

    public init(severity: String = "warning", message: String, hint: String = "") {
        self.severity = severity
        self.message = message
        self.hint = hint
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        severity = try c.decodeIfPresent(String.self, forKey: .severity) ?? "warning"
        message = try c.decode(String.self, forKey: .message)
        hint = try c.decodeIfPresent(String.self, forKey: .hint) ?? ""
    }

    enum CodingKeys: String, CodingKey { case severity, message, hint }

    /// The route's answer, `{issues: [...]}`.
    struct Answer: Decodable, Sendable { let issues: [ConfigIssue] }
}

/// One Bot's config problems.
public struct BotConfigIssues: Identifiable, Hashable, Sendable {
    /// The Hermes profile, `default` for the main Bot.
    public let profile: String
    public let issues: [ConfigIssue]

    public var id: String { profile }
}

/// Every Bot's config problems, for Settings › Gateway, the main Bot's first. Hidden when Hermes
/// has no `/api/config/issues`.
@MainActor
@Observable
public final class ConfigProblems {
    /// Only Bots with problems.
    public private(set) var bots: [BotConfigIssues] = []

    private let auth: @MainActor () -> AuthSession?
    var isDemo = false

    init(auth: @escaping @MainActor () -> AuthSession?) {
        self.auth = auth
    }

    public var count: Int { bots.reduce(0) { $0 + $1.issues.count } }

    /// Reads every Bot's. A Hermes without the route fails the first (404, or a page that isn't
    /// JSON), and nothing shows; a Bot that fails after that is left out.
    func refresh(profiles: [String]) async {
        if isDemo { return }
        guard let auth = auth() else { return }
        var found: [BotConfigIssues] = []
        for (index, profile) in profiles.enumerated() {
            do {
                let answer = try await auth.json(
                    ConfigIssue.Answer.self, path: Self.path(profile), timeout: 20)
                if !answer.issues.isEmpty { found.append(BotConfigIssues(profile: profile, issues: answer.issues)) }
            } catch {
                if index == 0 { break }
            }
            if Task.isCancelled { return }
        }
        guard self.auth() === auth else { return }
        bots = found
    }

    func reset() { bots = [] }

    static func path(_ profile: String) -> String {
        let name = profile.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? profile
        return "/api/config/issues?profile=\(name)"
    }

    /// What Ask Hermes to Fix opens with: the problem as Hermes put it, and whose it is. The user
    /// reads it, and can change it, before it goes.
    public static func fixRequest(_ issue: ConfigIssue, bot: String, profile: String) -> String {
        var parts = [
            String(
                localized:
                    "Hermes ignores part of \(bot)'s config.yaml (Hermes profile `\(profile)`). It says: \(issue.message)"
            )
        ]
        if let hint = issue.hint.nonBlank { parts.append(String(localized: "Its hint: \(hint)")) }
        parts.append(
            String(
                localized:
                    "Fix it, then check that Hermes no longer reports it. Tell me what you changed. If it needs a restart, do it last: this chat drops for a moment."
            ))
        return parts.joined(separator: "\n\n")
    }

    #if DEBUG
        /// One problem in the demo's Ops. Nothing is contacted.
        func showDemo() {
            isDemo = true
            bots = [
                BotConfigIssues(
                    profile: "ops",
                    issues: [
                        ConfigIssue(
                            severity: "warning", message: "custom_providers[0] 'homelab' has no base_url",
                            hint: "Add base_url, or remove the entry.")
                    ])
            ]
        }
    #endif
}
