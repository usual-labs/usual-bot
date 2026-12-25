import Foundation
import HermesKit

/// One row of the Mac sidebar's "Needs you" list: something worth doing on the gateway, counted
/// on the button, or something to set up, which isn't.
enum NeedsYouItem: Hashable, Identifiable {
    case worthDoing(WorthDoing)
    /// No Bot browses signed in as you (the Plugins sheet's Bot's Browser row says Off).
    case browser

    var id: String {
        switch self {
        case .worthDoing(let row): row.id
        case .browser: "browser"
        }
    }

    /// The quiet Usual Bot plugin update sits with Set Up: below the separator, uncounted.
    var isSetUp: Bool {
        switch self {
        case .browser: true
        case .worthDoing(.usualPluginUpdate): true
        default: false
        }
    }
}

/// What needs you, and the message each row puts in the main Bot's box. A press drafts: the app
/// runs nothing and sends nothing ("I don't want to run any command from the app, but I want the
/// agent to run those commands", the developer, December 2026).
@MainActor
enum NeedsYou {
    /// `worthDoingNow` in its order, so the count is the rows shown, then the quiet plugin update,
    /// then what to set up. Empty while offline, as `worthDoing` is.
    /// Email and calendar aren't offered: the app can't tell whether the main Bot has them without
    /// asking the gateway (its connector list covers only Nous Portal apps).
    static func items(in model: AppModel) -> [NeedsYouItem] {
        let worth = model.worthDoingNow.map(NeedsYouItem.worthDoing)
        guard model.isSignedIn, model.link.isOnline else { return worth }
        let update = model.worthDoing.compactMap { row -> NeedsYouItem? in
            if case .usualPluginUpdate = row { return .worthDoing(row) }
            return nil
        }
        return worth + update + (browserIsOff(in: model) ? [.browser] : [])
    }

    /// The yellow count on the button: what's worth doing and not already under way.
    static func count(in model: AppModel) -> Int { model.worthDoingCount }

    /// The Plugins sheet's Bot's Browser `.off`: one Bot has said it has the plugin, and none
    /// browses signed in as you. Read from what Bots already said, without asking again.
    static func browserIsOff(in model: AppModel) -> Bool {
        let browsers = model.contacts.filter { $0.kind == .agent }.map { model.browser(for: $0) }
        return browserIsOff(hasPlugin: browsers.map(\.hasPlugin), isOn: browsers.map(\.isAvailable))
    }

    /// `hasPlugin`: each Bot's answer, `nil` until it gives one. `isOn`: it browses as you.
    static func browserIsOff(hasPlugin: [Bool?], isOn: [Bool]) -> Bool {
        hasPlugin.contains(true) && !isOn.contains(true)
    }

    /// Puts the item's message in the main Bot's box and opens its chat, or, with no main Bot in
    /// the sidebar, opens Ask Hermes's sheet on it. `false` for a row with no message.
    @discardableResult
    static func draft(_ item: NeedsYouItem, in model: AppModel) -> Bool {
        guard let message = message(item, in: model) else { return false }
        if !model.draftForMainBot(message) { model.askHermes(prepared: message) }
        return true
    }

    // MARK: - Words

    /// The Mac list's one-line title, and Settings › Gateway's first line.
    static func title(_ row: WorthDoing, bot: (String) -> String, pluginUpdates: Int = 0) -> String {
        switch row {
        case .pluginMissing(let profiles):
            if profiles.isEmpty || profiles.contains("default") {
                return String(localized: "No Usual Bot plugin")
            }
            if profiles.count == 1 { return String(localized: "No plugin in \(bot(profiles[0]))") }
            return String(localized: "No plugin in \(profiles.count) Bots")
        case .pluginBroken(let profiles):
            if profiles.count == 1 { return String(localized: "Plugin broken in \(bot(profiles[0]))") }
            return String(localized: "Plugin broken in \(profiles.count) Bots")
        case .usualPluginUpdate(let version):
            return String(localized: "Usual Bot plugin \(version)")
        case .pluginRestart(let away):
            return away
                ? String(localized: "Notifications think you're away")
                : String(localized: "Restart to finish")
        case .hermesUpdate(let version, _):
            return version.map { String(localized: "Hermes \($0) is out") }
                ?? String(localized: "A Hermes update is out")
        case .pluginUpdates:
            return pluginUpdates > 0
                ? String(AttributedString(localized: "^[\(pluginUpdates) plugin update](inflect: true)").characters)
                : String(localized: "A plugin needs a look")
        case .configProblems(let count):
            return String(AttributedString(localized: "^[\(count) config problem](inflect: true)").characters)
        case .thisMacOnly:
            return String(localized: "iPhone can't connect")
        }
    }

    /// The Bots a missing or broken row names, joined as `and` does: "Atlas and Ops".
    static func names(_ profiles: [String], bot: (String) -> String) -> String {
        and(profiles.map(bot))
    }

    /// VoiceOver: the title, then those names.
    static func accessibilityTitle(_ row: WorthDoing, bot: (String) -> String) -> String {
        let title = title(row, bot: bot)
        switch row {
        case .pluginMissing(let profiles), .pluginBroken(let profiles):
            let names = names(profiles, bot: bot)
            return names.isEmpty ? title : String(localized: "\(title): \(names)")
        default:
            return title
        }
    }

    // MARK: - Messages

    /// Every row's message: what to do, then, for an update or install, `restartByYou`, as a Bot
    /// can't restart the Hermes it runs on. Set Up rows end with `AskHermes.care(secretTool:)` as Ask
    /// Hermes's own do. `nil` for iPhone can't connect, which links to the guide instead, and for a
    /// restart owed, which the app does.
    static func message(_ item: NeedsYouItem, in model: AppModel) -> String? {
        let mainBot = BotProfile(name: model.botName(profile: "default"), profile: "default")
        switch item {
        case .worthDoing(.hermesUpdate(let version, _)):
            let update =
                version.map { String(localized: "Update Hermes to the newest version, \($0).") }
                ?? String(localized: "Update Hermes to the newest version.")
            return [
                update,
                String(
                    localized: "Before you restart it, tell me what will stop and for how long, and wait for my OK."),
                String(localized: "After the restart, check which version is running and tell me."),
            ].joined(separator: " ")
        case .worthDoing(.pluginMissing(let profiles)):
            return pluginMissing(profiles, bot: { model.botName(profile: $0) })
        case .worthDoing(.pluginBroken):
            return [
                String(
                    localized:
                        "The Usual Bot plugin is installed on the main Bot (Hermes profile `default`) but doesn't work: its settings page answers with an error. Find out why and fix it. It's the \(PluginRequests.folder) folder of \(PluginRequests.repository) on GitHub."
                ),
                BotRestart.askForIt,
            ].joined(separator: " ")
        case .worthDoing(.usualPluginUpdate):
            return [
                String(
                    localized:
                        "Update the Usual Bot plugin to its newest version on the main Bot (Hermes profile `default`), which the other Bots share. It's the \(PluginRequests.folder) folder of \(PluginRequests.repository) on GitHub."
                ),
                BotRestart.askForIt,
            ].joined(separator: " ")
        case .worthDoing(.pluginUpdates):
            return pluginUpdates(model.checkup.plugins.rows, bot: { model.botName(profile: $0) })
        case .worthDoing(.configProblems):
            let bots = model.checkup.config.bots.map {
                BotProfile(name: model.botName(profile: $0.profile), profile: $0.profile)
            }
            return [
                String(localized: "Hermes ignores parts of the config of \(list(bots))."),
                String(
                    localized: "List each problem and how you'd fix it, and wait for my OK before you change anything."),
            ].joined(separator: " ")
        case .worthDoing(.thisMacOnly), .worthDoing(.pluginRestart):
            // A guide, and a restart the app does itself: a Bot can't restart the Hermes it runs on.
            return nil
        case .browser:
            return AskHermes.message(PluginRequests.browser(on: [mainBot], off: []), secretTool: model.hasSecretTool)
        }
    }

    /// Today's install message when the main Bot lacks it; otherwise the copy on the main Bot,
    /// and the Bots that don't have it.
    static func pluginMissing(_ profiles: [String], bot: (String) -> String) -> String {
        let folder = PluginRequests.folder
        let repo = PluginRequests.repository
        if profiles.contains("default") {
            return [
                String(
                    localized:
                        "Install the Usual Bot plugin on the main Bot (Hermes profile `default`), which the other Bots share. It's the \(folder) folder of \(repo) on GitHub."
                ),
                BotRestart.askForIt,
            ].joined(separator: " ")
        }
        let others = profiles.map { BotProfile(name: bot($0), profile: $0) }
        let named = list(others)
        let lack =
            others.count == 1
            ? String(localized: "which doesn't have it") : String(localized: "which don't have it")
        return [
            String(
                localized:
                    "Install the Usual Bot plugin on the main Bot (Hermes profile `default`), which the other Bots share, and on \(named), \(lack). It's the \(folder) folder of \(repo) on GitHub."
            ),
            BotRestart.askForIt,
        ].joined(separator: " ")
    }

    /// Each plugin with an update, by Bot, and any Hermes won't update until it's fixed, with its
    /// reason.
    static func pluginUpdates(_ rows: [PluginUpdateRow], bot: (String) -> String) -> String {
        func each(_ rows: [PluginUpdateRow]) -> String {
            and(rows.map { String(localized: "\($0.check.name) in \(bot($0.profile))") })
        }
        let updates = rows.filter { !$0.needsFixing }
        let fixes = rows.filter(\.needsFixing)
        var parts: [String] = []
        if !updates.isEmpty { parts.append(String(localized: "Update these plugins: \(each(updates)).")) }
        for row in fixes {
            parts.append(
                String(
                    localized:
                        "Hermes won't update \(row.check.name) in \(bot(row.profile)) until it's fixed: \(reason(row)). Fix it first."
                ))
        }
        parts.append(BotRestart.askForIt)
        return parts.joined(separator: " ")
    }

    /// Hermes's reason, without its own full stop.
    private static func reason(_ row: PluginUpdateRow) -> String {
        var reason = (row.check.needsFixing ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        while reason.hasSuffix(".") { reason.removeLast() }
        return reason
    }

    /// "Hermes (Hermes profile `default`)".
    static func named(_ bot: BotProfile) -> String {
        String(localized: "\(bot.name) (Hermes profile `\(bot.profile)`)")
    }

    static func list(_ bots: [BotProfile]) -> String { and(bots.map(named)) }

    /// "A", "A and B", "A, B and C".
    static func and(_ items: [String]) -> String {
        guard let last = items.last else { return "" }
        guard items.count > 1 else { return last }
        return String(localized: "\(items.dropLast().joined(separator: ", ")) and \(last)")
    }
}
