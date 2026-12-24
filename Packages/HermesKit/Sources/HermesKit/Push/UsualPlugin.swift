import Foundation

/// The `usual-bot` plugin (`Integrations/usual-bot`): push, a Bot's browser, and telling a Bot in
/// the app's chats that it's talking through Usual Bot. Before 0.6.0 it was two plugins,
/// `usual-push` and `usual-browser`, and a gateway that hasn't updated still answers under their
/// names.
public enum UsualPlugin {
    public static let name = "usual-bot"
    /// The version this build was made with. An older one is offered as an update.
    public static let version = "0.22.0"

    static let path = "/api/plugins/usual-bot"
    static let oldPushPath = "/api/plugins/usual-push"
    static let oldBrowserPath = "/api/plugins/usual-browser"
    static let replaced = ["usual-push", "usual-browser"]
    /// The first plugin that wakes the phone for a Bot's phone tools, and takes a device's `phone`
    /// flag per Bot. An older one may refuse the key.
    static let phoneWakeVersion = "0.20.0"

    /// What `plugins.manage` installs: this repository's folder, from its default branch. Hermes
    /// pins `ref` only to a full commit, and a build doesn't know its own.
    static let source = "usual-labs/usual-bot#Integrations/usual-bot"

    /// Whether `installed` is older than this build's plugin. A plugin that doesn't say is.
    public static func isOlder(_ installed: String?) -> Bool { isOlder(installed, than: version) }

    /// Whether `installed` is older than `version`. A plugin that doesn't say is.
    static func isOlder(_ installed: String?, than version: String) -> Bool {
        guard let installed else { return true }
        func parts(_ version: String) -> [Int] { version.split(separator: ".").map { Int($0) ?? 0 } }
        let mine = parts(version)
        let theirs = parts(installed)
        for index in 0..<max(mine.count, theirs.count) {
            let (a, b) = (index < theirs.count ? theirs[index] : 0, index < mine.count ? mine[index] : 0)
            if a != b { return a < b }
        }
        return false
    }

    /// What the plugin's link route did with each profile's `plugins/usual-bot`, by profile name.
    /// Nil when the route didn't answer: a plugin from before it, or one Hermes hasn't loaded yet.
    typealias Linker = @Sendable () async -> [String: String]?

    /// What a profile's slot holds after linking: a link to the main Bot's copy.
    static let linkedResults: Set<String> = ["linked", "kept", "relinked", "replaced"]
    /// Something else by that name, which the route leaves alone and so does the app.
    static let foreignResult = "foreign"

    /// What an install did. `restart`: the gateway has to restart before the plugin runs. `copies`:
    /// the link route didn't answer, so the other Bots each got a copy of their own.
    struct Installed: Equatable {
        var restart = false
        var copies = false
    }

    /// How long to wait before each new try of a toggle Hermes refused while it set the Bot up.
    static let toggleWaits: [Duration] = [.milliseconds(500), .seconds(1), .seconds(2)]

    /// Installs the plugin into the main Bot (`default`), or replaces its copy there, asks the plugin
    /// to link every other Bot to that copy, and turns it on in each. A Bot the link route didn't
    /// link gets its own copy, as before the route existed. Then takes out the two plugins it
    /// replaces. `force` is the user's yes to Hermes's install scan, which calls this plugin
    /// "caution" for reading Chrome's version and naming sudo prompts. Stops at the first Bot that
    /// fails; the ones before it keep theirs. Hermes loads the plugin into a running gateway itself,
    /// and says a restart is needed when none answered.
    @discardableResult
    static func install(
        profiles: [String], on channel: JSONRPCChannel, waits: [Duration] = toggleWaits, link: Linker
    ) async throws -> Installed {
        var installed = Installed(restart: try await copy(into: "default", on: channel))
        await removeReplaced(from: "default", on: channel)
        let others = profiles.filter { $0 != "default" }
        guard !others.isEmpty else { return installed }
        // Hermes won't install over a link, so a linked Bot is only turned on: updating the main
        // Bot's copy updated it.
        let answer = await link()
        installed.copies = answer == nil
        let linked = answer ?? [:]
        for profile in others {
            let restart = try await give(profile, linked: linked[profile], on: channel, waits: waits)
            installed.restart = restart || installed.restart
            await removeReplaced(from: profile, on: channel)
        }
        return installed
    }

    /// Gives a Bot made or brought over in the app the plugin: a link to the main Bot's copy, or a
    /// copy of its own when the link route didn't link it.
    @discardableResult
    static func install(
        into profile: String, on channel: JSONRPCChannel, waits: [Duration] = toggleWaits, link: Linker
    ) async throws -> Bool {
        let linked = await link() ?? [:]
        return try await give(profile, linked: linked[profile], on: channel, waits: waits)
    }

    /// Turns the plugin on in a Bot the route linked, leaves a Bot with a foreign plugin by this
    /// name alone, and copies it into any other.
    private static func give(
        _ profile: String, linked: String?, on channel: JSONRPCChannel, waits: [Duration]
    ) async throws -> Bool {
        if linked == foreignResult { return false }
        if let linked, linkedResults.contains(linked) {
            return try await turnOn(in: profile, on: channel, waits: waits)
        }
        do {
            return try await copy(into: profile, on: channel)
        } catch GatewayError.rpc(_, let message) where message.contains("is a link to") {
            // Linked by the script, or by the route on an earlier Update; the main Bot's copy is it.
            return try await turnOn(in: profile, on: channel, waits: waits)
        }
    }

    private static func copy(into profile: String, on channel: JSONRPCChannel) async throws -> Bool {
        let result = try await channel.call(
            "plugins.manage",
            params: [
                "action": "install", "identifier": .string(source), "force": true, "enable": true,
                "profile": .string(profile),
            ], timeout: .seconds(180))
        return result["restart_required"]?.boolValue == true
    }

    /// A toggle Hermes refused because it was still setting the Bot up, after every try.
    struct ToggleFailed: LocalizedError, Equatable {
        /// The Bot's profile, or its name once `renamed`.
        let bot: String
        let message: String

        func renamed(_ name: String) -> ToggleFailed { ToggleFailed(bot: name, message: message) }

        var errorDescription: String? {
            String(localized: "Couldn't turn the plugin on for \(bot): Hermes was still setting it up. Try again.")
        }
    }

    /// Hermes refuses a new or imported Bot's toggle while it sets the profile up ("Plugin
    /// configuration changed since this selection was read; retry"): that one is tried again.
    static func isStillSettingUp(_ message: String) -> Bool {
        let words = message.lowercased()
        return words.contains("configuration changed") || words.contains("changed since")
    }

    private static func turnOn(in profile: String, on channel: JSONRPCChannel, waits: [Duration]) async throws
        -> Bool
    {
        var waits = waits[...]
        while true {
            do {
                let result = try await channel.call(
                    "plugins.manage",
                    params: ["action": "toggle", "name": .string(name), "enable": true, "profile": .string(profile)])
                return result["restart_required"]?.boolValue == true
            } catch GatewayError.rpc(_, let message) where isStillSettingUp(message) {
                guard let wait = waits.popFirst() else { throw ToggleFailed(bot: profile, message: message) }
                // sleep-ok: Hermes is still writing the profile's config; a moment later it's done.
                try await Task.sleep(for: wait)
            }
        }
    }

    private static func removeReplaced(from profile: String, on channel: JSONRPCChannel) async {
        for old in replaced {
            // Most profiles never had one or the other: "not found" is fine.
            _ = try? await channel.call(
                "plugins.manage", params: ["action": "remove", "name": .string(old), "profile": .string(profile)])
        }
    }

    /// Asks the main Bot's plugin to link every other Bot to its copy (`POST /links`). Nil when it
    /// can't: an older plugin (404), a Webapp serving another profile (403), or no copy there (409).
    static func linkProfiles(on auth: AuthSession) async -> [String: String]? {
        struct Row: Decodable, Sendable {
            let name: String
            let result: String
        }
        struct Answer: Decodable, Sendable { let profiles: [Row] }
        guard let answer = try? await auth.json(Answer.self, path: "\(path)/links", method: "POST") else {
            return nil
        }
        return Dictionary(answer.profiles.map { ($0.name, $0.result) }, uniquingKeysWith: { _, last in last })
    }

    /// Tells the plugin the app opened this chat, so its Bot hears it's talking through Usual Bot.
    static func noteChat(_ sessionID: String, on auth: AuthSession) async {
        struct Done: Decodable, Sendable {}
        let id = sessionID.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? sessionID
        // An older plugin has no such route; its chats just don't hear about the app.
        _ = try? await auth.json(Done.self, path: "\(path)/chats/\(id)", method: "PUT")
    }
}
