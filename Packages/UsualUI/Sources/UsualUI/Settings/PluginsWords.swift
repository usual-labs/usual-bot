import Foundation
import HermesKit

/// A Bot as the Plugins sheet asks about it: its name, and the Hermes profile it runs as.
struct BotProfile: Equatable, Sendable {
    let name: String
    let profile: String
}

/// Each Plugins row's status, summed up across Bots.
enum PluginSummary {
    enum Browser: Equatable {
        /// No Bot has answered yet.
        case checking
        case needsPlugin
        case off
        /// Who browses signed in as you: "Juno, CMO", or "3 of 9 Bots".
        case on(String)
    }

    enum Computer: Equatable {
        case checking
        /// No Bot's Hermes can run a desktop.
        case unsupported
        case notInstalled
        /// Ready for every Bot (`nil`), or for these.
        case ready(String?)
        /// In use by these Bots now.
        case on(String)
    }

    /// One or two Bots by name, more as a count, and `everyone` when that's all of them: "8 of 8
    /// Bots" reads as a sum to check.
    static func who(_ names: [String], of total: Int, everyone: String) -> String {
        if names.count <= 2 { return names.joined(separator: ", ") }
        return names.count == total ? everyone : String(localized: "\(names.count) of \(total) Bots")
    }

    /// `plugin` is whether Hermes has the plugin, `nil` until a Bot says.
    static func browser(plugin: Bool?, on names: [String], of total: Int) -> Browser {
        switch plugin {
        case nil: .checking
        case false?: .needsPlugin
        case true?: names.isEmpty ? .off : .on(who(names, of: total, everyone: String(localized: "All Bots")))
        }
    }

    /// Every Bot's `display.status`, `nil` where it hasn't answered.
    static func computer(_ bots: [(name: String, status: DisplayStatus?)]) -> Computer {
        let known = bots.compactMap { bot in bot.status.map { (name: bot.name, status: $0) } }
        guard !known.isEmpty else { return bots.isEmpty ? .unsupported : .checking }
        let installed = known.filter { $0.status.supported && $0.status.installed }
        let running = installed.filter { $0.status.running }
        if !running.isEmpty {
            return .on(who(running.map { $0.name }, of: bots.count, everyone: String(localized: "all Bots")))
        }
        if !installed.isEmpty {
            return installed.count == bots.count
                ? .ready(nil) : .ready(who(installed.map { $0.name }, of: bots.count, everyone: ""))
        }
        return known.contains { $0.status.supported } ? .notInstalled : .unsupported
    }
}

/// What the Plugins sheet asks the main Bot through Ask Hermes. Each gives the goal and the facts a
/// Bot can't guess, and leaves the steps to it: the app hands out no commands. Ask Hermes adds the
/// line about plans, approval and keys (`AskHermes.care(secretTool:)`).
enum PluginRequests {
    static let repository = "usual-labs/usual-bot"
    static let folder = "Integrations/usual-bot"

    /// After Hermes's own installer failed with `error`.
    static func installPlugin(error: String?) -> String {
        var parts = [
            String(
                localized:
                    "Install the Usual Bot plugin into every Bot on this Hermes, then check that it loaded in each one. It's the \(folder) folder of \(repository) on GitHub."
            )
        ]
        if let error = error?.trimmingCharacters(in: .whitespacesAndNewlines), !error.isEmpty {
            parts.append(String(localized: "Hermes's installer said: \(error)"))
        }
        parts.append(String(localized: "If Hermes needs a restart, do it last: this chat drops for a moment."))
        parts.append(sandbox)
        return parts.joined(separator: "\n\n")
    }

    /// Turns browsing with my real profile on for `on` and off for `off`.
    static func browser(on: [BotProfile], off: [BotProfile]) -> String {
        var goal: [String] = []
        if !on.isEmpty {
            goal.append(
                String(
                    localized:
                        "Set up Usual Bot's browser view for \(list(on)): they should browse with my real browser profile, signed in as me, with no window."
                ))
        }
        if !off.isEmpty {
            goal.append(String(localized: "Turn browsing with my real profile off for \(list(off))."))
        }
        let facts = String(
            localized:
                "Each Hermes profile has its own setting, browser.use_real_profile. The browser must run headless. Restart Hermes last: this chat drops for a moment."
        )
        let work = String(
            localized:
                "Work out what this Hermes needs, do it, then check it works. Ask me first if it needs me, such as closing my browser. Tell me what you changed."
        )
        return (goal + [facts, work, sandbox]).joined(separator: "\n\n")
    }

    static let computer = [
        String(
            localized:
                "Set up a Bot's computer on this Hermes: install what Hermes needs to give my Bots a Linux desktop, then check that Hermes says it's installed."
        ),
        String(localized: "Work out what's needed, do it, and tell me what you changed."),
        sandbox,
    ].joined(separator: "\n\n")

    private static let sandbox = String(
        localized: "If your terminal runs in a sandbox that can't reach this Hermes, stop and tell me so.")

    /// "Atlas (Hermes profile `atlas`) and Forge (Hermes profile `forge`)".
    private static func list(_ bots: [BotProfile]) -> String {
        let named = bots.map { String(localized: "\($0.name) (Hermes profile `\($0.profile)`)") }
        guard let last = named.last else { return "" }
        guard named.count > 1 else { return last }
        return String(localized: "\(named.dropLast().joined(separator: ", ")) and \(last)")
    }
}
