import Foundation
import Observation

/// One Bot's Always-allow rules: `command_allowlist` in its profile's `config.yaml`, where Hermes
/// saves an “Always allow” answer. Read and changed through the gateway's `/api/config` route, the
/// one the official app's settings use. Removing a rule takes it out of the file, and Hermes stops
/// honouring it on its next check (`_sync_permanent_from_disk`); nothing here ever adds one.
@MainActor
@Observable
public final class AlwaysAllowList {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    /// A rule as Hermes keeps it, with what it covers in words.
    public struct Rule: Identifiable, Equatable, Sendable {
        public var id: String { pattern }
        /// Command text, a shell-style glob (`podman *`) or one of Hermes's rule names
        /// (`recursive delete`), as the approval card showed it.
        public let pattern: String

        public var isGlob: Bool { pattern.contains { "*?[".contains($0) } }

        /// What it lets the Bot run without asking.
        public var covers: String {
            isGlob
                ? String(localized: "Any command that matches this runs without asking.")
                : String(localized: "This command, or anything Hermes flags by this name, runs without asking.")
        }
    }

    /// The Hermes profile the rules belong to.
    public let profile: String
    public private(set) var rules: [Rule] = []
    public private(set) var phase: Phase = .loading
    /// The last removal that didn't go through, in words.
    public private(set) var problem: String?
    /// The list is one string, as an older Hermes `config set` saved it. Hermes still reads it as
    /// YAML and honours it; the app can't, so it shows none and changes nothing.
    public private(set) var isOldFormat = false

    let auth: @MainActor () -> AuthSession?
    /// The demo keeps its rules in memory.
    var isDemo = false
    private var refreshing = false

    init(profile: String, auth: @escaping @MainActor () -> AuthSession?) {
        self.profile = profile
        self.auth = auth
    }

    /// Reloads the rules. Keeps showing the old ones if the reload fails.
    public func refresh() async {
        if isDemo { return }
        guard !refreshing, let auth = auth() else { return }
        refreshing = true
        defer { refreshing = false }
        do {
            let patterns = try await read(auth)
            let loaded = (patterns ?? []).map(Rule.init(pattern:))
            if loaded != rules { rules = loaded }
            if isOldFormat != (patterns == nil) { isOldFormat = patterns == nil }
            if phase != .ready { phase = .ready }
        } catch {
            if phase != .ready { phase = .failed(AppModel.describe(error)) }
        }
    }

    /// Takes one rule out, so the Bot asks again before running what it covered. The list is read
    /// again first and sent back with only this rule gone, so it narrows what that read held: a
    /// rule saved before it stays. Hermes takes only the whole list (no single-entry unset, no
    /// revision to send back), so a change made elsewhere between the read and the write is lost:
    /// a rule removed there comes back, one added there goes. Returns whether it went.
    public func remove(_ rule: Rule) async -> Bool {
        problem = nil
        if isDemo {
            rules.removeAll { $0 == rule }
            return true
        }
        guard let auth = auth() else { return false }
        do {
            guard let current = try await read(auth) else {
                isOldFormat = true
                rules = []
                // The page already says the rules are in an older form, and where to change them.
                problem = nil
                return false
            }
            // Already gone, by hand or from another app.
            guard let remaining = Self.removing(rule.pattern, from: current) else {
                rules = current.map(Rule.init(pattern:))
                return true
            }
            struct Update: Encodable, Sendable {
                /// `command_allowlist`: the gateway's encoder writes snake case.
                struct Config: Encodable, Sendable {
                    let commandAllowlist: [String]
                }
                let config: Config
                let profile: String
            }
            struct Reply: Decodable, Sendable {}
            _ = try await auth.json(
                Reply.self, path: path, method: "PUT",
                body: Update(config: .init(commandAllowlist: remaining), profile: profile))
            rules = remaining.map(Rule.init(pattern:))
            return true
        } catch {
            problem = String(localized: "Couldn't remove “\(rule.pattern)”: \(AppModel.describe(error))")
            return false
        }
    }

    /// `current` without `pattern`, or `nil` when it isn't there. Never anything `current` lacks:
    /// a removal can only narrow what the Bot may do.
    nonisolated static func removing(_ pattern: String, from current: [String]) -> [String]? {
        guard current.contains(pattern) else { return nil }
        return current.filter { $0 != pattern }
    }

    /// The rules in the profile's own file, without Hermes's defaults filled in; `nil` for the old
    /// one-string form (`isOldFormat`).
    private func read(_ auth: AuthSession) async throws -> [String]? {
        let config = try await auth.json(JSONValue.self, path: "\(path)&include_defaults=false")
        return Self.patterns(in: config)
    }

    /// `nil` when the list is one string, which Hermes parses as YAML and still honours
    /// (`_read_permanent_allowlist`). Anything else that isn't a list of strings Hermes ignores, so
    /// it reads as none.
    nonisolated static func patterns(in config: JSONValue) -> [String]? {
        switch config["command_allowlist"] {
        case .string: return nil
        case .array(let entries):
            let patterns = entries.compactMap(\.stringValue)
            return patterns.count == entries.count ? patterns : []
        default: return []
        }
    }

    private var path: String { "/api/config?profile=\(MCPServerList.escape(profile))" }

    #if DEBUG
        func showDemo(_ patterns: [String]) {
            isDemo = true
            rules = patterns.map(Rule.init(pattern:))
            phase = .ready
        }
    #endif
}
