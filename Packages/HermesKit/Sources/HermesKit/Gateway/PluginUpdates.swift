import Foundation
import Observation

/// One installed plugin's read-only update check: a row of Hermes 1.0's `plugins.manage` `check`
/// (`check_results`). `current` and `latest` are versions, or git commits for a plugin installed
/// from a repository.
public struct PluginCheck: Decodable, Hashable, Sendable {
    public let name: String
    /// How it was installed: `git`, `catalog`, `manual`, `pip` and so on.
    public let kind: String
    public let current: String?
    public let latest: String?
    /// `nil` when Hermes couldn't tell.
    public let updateAvailable: Bool?
    /// Why Hermes won't update it until someone looks, such as an update address that changed.
    public let needsFixing: String?
    public let minHermes: String?
    public let reason: String

    enum CodingKeys: String, CodingKey {
        case name, current, latest, updateAvailable, needsFixing, minHermes, reason
        case kind = "class"
    }

    public init(
        name: String, kind: String = "git", current: String? = nil, latest: String? = nil,
        updateAvailable: Bool? = nil, needsFixing: String? = nil, minHermes: String? = nil, reason: String = ""
    ) {
        self.name = name
        self.kind = kind
        self.current = current
        self.latest = latest
        self.updateAvailable = updateAvailable
        self.needsFixing = needsFixing
        self.minHermes = minHermes
        self.reason = reason
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? ""
        current = try c.decodeIfPresent(String.self, forKey: .current)
        latest = try c.decodeIfPresent(String.self, forKey: .latest)
        updateAvailable = try c.decodeIfPresent(Bool.self, forKey: .updateAvailable)
        needsFixing = try c.decodeIfPresent(String.self, forKey: .needsFixing)?.nonBlank
        minHermes = try c.decodeIfPresent(String.self, forKey: .minHermes)?.nonBlank
        reason = try c.decodeIfPresent(String.self, forKey: .reason) ?? ""
    }

    /// The rows of a `check` answer. Throws when the answer has no `check_results`: a Hermes
    /// without the action may answer something else.
    static func rows(_ result: JSONValue) throws -> [PluginCheck] {
        guard let rows = result["check_results"] else { throw GatewayError.invalidResponse }
        return try rows.decode([PluginCheck].self)
    }

    /// "1.2.0", or a commit's first seven characters.
    public static func short(_ version: String?) -> String? {
        guard let version = version?.nonBlank else { return nil }
        let isCommit = version.count == 40 && version.allSatisfy(\.isHexDigit)
        return isCommit ? String(version.prefix(7)) : version
    }
}

/// What updating one plugin has got to.
public enum PluginUpdateProgress: Equatable, Sendable {
    case updating
    /// Updated; `restart` when Hermes says it needs one before the new code runs.
    case done(restart: Bool)
    /// Nothing changed: the update asks for more access, or Hermes's scan flagged it, and someone
    /// should look first.
    case needsReview(String)
    case failed(String)

    public var isRunning: Bool { self == .updating }
}

/// A plugin with an update, or one Hermes won't update until it's fixed, in one Bot.
public struct PluginUpdateRow: Identifiable, Hashable, Sendable {
    /// The Hermes profile it's installed in.
    public let profile: String
    public let check: PluginCheck

    public var id: String { "\(profile)/\(check.name)" }
    public var needsFixing: Bool { check.needsFixing != nil }
}

/// Other plugins' updates, for Settings › Gateway: Hermes 1.0's read-only `plugins.manage check` in
/// every Bot, and each update the user says yes to. The Usual Bot plugin has its own row
/// (the Usual Bot plugin's own Worth Doing row), so it isn't listed here. Hidden when Hermes has no `check`.
@MainActor
@Observable
public final class PluginUpdates {
    /// Plugins with an update or something to fix, the main Bot's first.
    public private(set) var rows: [PluginUpdateRow] = []
    public private(set) var progress: [PluginUpdateRow.ID: PluginUpdateProgress] = [:]
    /// Update All is going through the list.
    public private(set) var isUpdatingAll = false

    private let channel: @MainActor () -> JSONRPCChannel?
    var isDemo = false

    init(channel: @escaping @MainActor () -> JSONRPCChannel?) {
        self.channel = channel
    }

    /// Rows with an update that hasn't run yet.
    public var waiting: [PluginUpdateRow] {
        rows.filter { !$0.needsFixing && progress[$0.id] == nil }
    }

    /// An update that finished wants Hermes restarted before its new code runs.
    public var needsRestart: Bool { progress.values.contains(.done(restart: true)) }

    /// Plugins not to list: the app's own, and the two it replaced, which updating it removes.
    static let ownPlugins = Set([UsualPlugin.name] + UsualPlugin.replaced)

    /// What's worth listing from one Bot's `check`, in Hermes's order.
    static func offered(_ checks: [PluginCheck], in profile: String) -> [PluginUpdateRow] {
        checks.filter { !ownPlugins.contains($0.name) && ($0.updateAvailable == true || $0.needsFixing != nil) }
            .map { PluginUpdateRow(profile: profile, check: $0) }
    }

    /// Checks every Bot. A Hermes without `check` answers the first with an error, and the list
    /// stays empty; a Bot that fails after that is left out.
    func refresh(profiles: [String]) async {
        if isDemo { return }
        guard let channel = channel() else { return }
        var found: [PluginUpdateRow] = []
        for (index, profile) in profiles.enumerated() {
            do {
                // Hermes asks each plugin's source, so this can take a while.
                let result = try await channel.call(
                    "plugins.manage", params: ["action": "check", "profile": .string(profile)],
                    timeout: .seconds(120))
                found += Self.offered(try PluginCheck.rows(result), in: profile)
            } catch {
                if index == 0 { break }
            }
            if Task.isCancelled { return }
        }
        guard self.channel() === channel else { return }
        rows = found
        // What ran keeps its outcome; anything else checked again starts fresh.
        progress = progress.filter { id, _ in found.contains { $0.id == id } }
    }

    /// Hermes restarted, so updated plugins' new code runs.
    func restarted() {
        for (id, step) in progress where step == .done(restart: true) { progress[id] = .done(restart: false) }
    }

    func reset() {
        rows = []
        progress = [:]
        isUpdatingAll = false
    }

    /// Updates one plugin with Hermes's own updater (`plugins.manage update`). An update that asks
    /// for more access, or that Hermes's scan flags, changes nothing and says so.
    public func update(_ row: PluginUpdateRow) async {
        guard progress[row.id]?.isRunning != true, !row.needsFixing else { return }
        progress[row.id] = .updating
        if isDemo {
            // sleep-ok: the demo's update takes a moment, so its progress shows.
            try? await Task.sleep(for: .seconds(2))
            progress[row.id] = .done(restart: false)
            return
        }
        guard let channel = channel() else {
            progress[row.id] = .failed(GatewayError.disconnected.localizedDescription)
            return
        }
        do {
            let result = try await channel.call(
                "plugins.manage",
                params: ["action": "update", "name": .string(row.check.name), "profile": .string(row.profile)],
                timeout: .seconds(300))
            progress[row.id] = Self.outcome(result)
        } catch {
            progress[row.id] = .failed(AppModel.describe(error))
        }
    }

    /// Updates each listed plugin in turn, the way each one's Update does. Not Hermes's
    /// `update_all`: that would update the Usual Bot plugin too, and can't say how each is getting on.
    public func updateAll() async {
        guard !isUpdatingAll else { return }
        isUpdatingAll = true
        defer { isUpdatingAll = false }
        for row in waiting {
            if Task.isCancelled { return }
            await update(row)
        }
    }

    /// What an `update` answer means.
    static func outcome(_ result: JSONValue) -> PluginUpdateProgress {
        if result["consent_required"]?.boolValue == true {
            return .needsReview(String(localized: "This update asks for more access. Nothing changed."))
        }
        if result["scan_blocked"]?.boolValue == true {
            return .needsReview(String(localized: "Hermes's safety scan flagged this update. Nothing changed."))
        }
        if result["ok"]?.boolValue == false {
            return .failed(result["error"]?.stringValue?.nonBlank ?? String(localized: "Hermes didn't update it."))
        }
        return .done(restart: result["restart_required"]?.boolValue == true)
    }

    /// What Ask Hermes opens with for a plugin Hermes won't update, or whose update needs a look:
    /// Hermes's own words, and whose plugin it is.
    public static func fixRequest(_ row: PluginUpdateRow, bot: String, problem: String? = nil) -> String {
        let reason = row.check.needsFixing ?? problem ?? row.check.reason
        var parts = [
            String(
                localized:
                    "Hermes won't update the \(row.check.name) plugin in \(bot) (Hermes profile `\(row.profile)`).")
        ]
        if let reason = reason.nonBlank { parts.append(String(localized: "It says: \(reason)")) }
        parts.append(
            String(
                localized:
                    "Find out what's wrong and whether the update is safe. Tell me what you found, and ask me before you update it."
            ))
        parts.append(BotRestart.askForIt)
        return parts.joined(separator: "\n\n")
    }

    #if DEBUG
        /// One plugin with an update in the demo's Forge. Nothing is contacted.
        func showDemo() {
            isDemo = true
            rows = [
                PluginUpdateRow(
                    profile: "forge",
                    check: PluginCheck(name: "github-review", current: "1.4.0", latest: "1.5.2", updateAvailable: true))
            ]
        }
    #endif
}
