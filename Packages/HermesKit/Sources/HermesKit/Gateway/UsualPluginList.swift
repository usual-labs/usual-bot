import Foundation

/// Whether the Usual Bot plugin is in each Bot, from Hermes 1.0's `plugins.manage` `list`. A
/// read only: this never installs, toggles or links. Discovery follows links, so a dangling
/// link gives no row. Nothing in the answer says whether a plugin loaded.
enum UsualPluginList {
    /// How `list` found the plugin in one profile.
    enum Presence: Equatable {
        /// A row whose `name` or `key` is `usual-bot`, and `status` is `"enabled"`.
        case enabled
        /// The row is there, but it isn't on: counted and worded as missing.
        case off
        /// No row: not installed, a dangling link, or a slot holding something else.
        case missing
    }

    /// The `usual-bot` row in a `list` answer, or `missing` when there is none. Throws when the
    /// answer has no `plugins`: a Hermes without `list` may answer something else.
    static func presence(in result: JSONValue) throws -> Presence {
        guard case .array(let plugins) = result["plugins"] else { throw GatewayError.invalidResponse }
        for plugin in plugins {
            let name = plugin["name"]?.stringValue
            let key = plugin["key"]?.stringValue
            guard name == UsualPlugin.name || key == UsualPlugin.name else { continue }
            return plugin["status"]?.stringValue == "enabled" ? .enabled : .off
        }
        return .missing
    }
}

extension GatewayCheckup {
    /// Asks every Bot, one at a time, whether it has the Usual Bot plugin on. A Hermes whose
    /// `list` fails on the main Bot isn't asked about the rest: the row then falls back to the
    /// main Bot's `/settings`. A later Bot that fails is left out, as a plugin check's is.
    func refreshUsualPlugin() async {
        if isDemo { return }
        guard let channel = channel() else { return }
        let names = await profiles()
        guard !names.isEmpty else { return }
        var missing: [String] = []
        var mainEnabled = false
        for (index, profile) in names.enumerated() {
            do {
                // Local disk plus a cached catalog: Hermes says the listing must stay fast.
                let result = try await channel.call(
                    "plugins.manage", params: ["action": "list", "profile": .string(profile)],
                    timeout: .seconds(15))
                let presence = try UsualPluginList.presence(in: result)
                if index == 0 { mainEnabled = presence == .enabled }
                if presence != UsualPluginList.Presence.enabled { missing.append(profile) }
            } catch {
                if index == 0 {
                    usualPluginListed = false
                    usualPluginMissing = []
                    usualPluginMainEnabled = false
                    usualPluginReadAt = .now
                    return
                }
            }
            if Task.isCancelled { return }
        }
        guard self.channel() === channel else { return }
        usualPluginListed = true
        usualPluginMissing = missing
        usualPluginMainEnabled = mainEnabled
        usualPluginReadAt = .now
    }
}
