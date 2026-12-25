import Foundation

/// Something missing on the gateway, with one thing to do about it: Settings › Gateway's "Worth
/// doing" and "You're in". Other features add their own cases.
public enum WorthDoing: Hashable, Sendable, Identifiable {
    /// One or more Bots lack the Usual Bot plugin, or have it off. If the main Bot is among them,
    /// the row is about the main Bot.
    case pluginMissing(profiles: [String])
    /// The plugin is present and on in the main Bot, but `/settings` answers HTTP 5xx or 404.
    /// Broken in another Bot isn't detectable without a change to the plugin.
    case pluginBroken(profiles: [String])
    /// The main Bot's copy is older than this build's, and nothing is missing, broken or owed.
    /// Quiet: never counted, never amber.
    case usualPluginUpdate(version: String)
    /// The plugin was installed or updated, and finishes when Hermes restarts (`pluginRestartOwed`),
    /// or this device's presence reports to it keep failing, so every push goes out as if you were
    /// away (`notificationsAway`). A restart is what's offered for both; only the first is said to
    /// finish an update.
    case pluginRestart(notificationsAway: Bool)
    /// A newer Hermes, which Hermes can install itself.
    case hermesUpdate(version: String?, current: String?)
    /// Parts of the Bots' config Hermes ignores (Hermes 1.0), listed by Bot behind the row.
    case configProblems(count: Int)
    /// Other plugins with an update, or that Hermes won't update until fixed (Hermes 1.0).
    case pluginUpdates(count: Int)
    /// The gateway answers only this Mac (a loopback address), so an iPhone can't connect.
    case thisMacOnly

    public var id: String {
        switch self {
        case .pluginMissing: "plugin-missing"
        case .pluginBroken: "plugin-broken"
        case .usualPluginUpdate: "usual-plugin-update"
        case .pluginRestart: "plugin-restart"
        case .hermesUpdate: "hermes-update"
        case .configProblems: "config-problems"
        case .pluginUpdates: "plugin-updates"
        case .thisMacOnly: "this-mac-only"
        }
    }
}

extension AppModel {
    /// What's missing on the gateway in use, most useful first. Empty while offline: nothing can be
    /// checked then. A row stays while its job runs or just finished, so its outcome shows.
    /// At most one plugin row: restart owed, then broken, then missing, then an update.
    public var worthDoing: [WorthDoing] {
        guard isSignedIn, link.isOnline else { return [] }
        var rows: [WorthDoing] = []
        if pluginRestartOwed || pluginReportsFailing {
            // The plugin's own row, saying what's left: a restart, whatever its version reads as.
            rows.append(.pluginRestart(notificationsAway: push.reportsFailing))
        } else if pluginBroken {
            rows.append(.pluginBroken(profiles: ["default"]))
        } else if !pluginMissingProfiles.isEmpty || checkup.pluginProgress != nil {
            rows.append(.pluginMissing(profiles: pluginMissingProfiles))
        } else if pluginNeedsUpdate {
            rows.append(.usualPluginUpdate(version: UsualPlugin.version))
        }
        if let update = checkup.update, update.isOffered || checkup.updateProgress != nil {
            rows.append(.hermesUpdate(version: update.sourceVersion, current: update.currentVersion))
        } else if checkup.updateProgress != nil {
            rows.append(.hermesUpdate(version: nil, current: nil))
        }
        if checkup.config.count > 0 { rows.append(.configProblems(count: checkup.config.count)) }
        // Stays while its updates run or just ran, so how they went shows.
        if !checkup.plugins.rows.isEmpty { rows.append(.pluginUpdates(count: checkup.plugins.rows.count)) }
        #if os(macOS)
            if activeGateway?.address.isLoopback == true { rows.append(.thisMacOnly) }
        #endif
        return rows
    }

    /// How many rows still want something done, for the mark on Settings › Gateway.
    public var worthDoingCount: Int { worthDoingNow.count }

    /// The rows that still want something done: not one whose job is running, or that just ran.
    /// The Mac sidebar's Needs You lists these, so its count is the rows it shows. An update of
    /// the Usual Bot plugin is never counted.
    public var worthDoingNow: [WorthDoing] {
        worthDoing.filter { row in
            switch row {
            case .pluginMissing, .pluginBroken:
                (!pluginMissingProfiles.isEmpty || pluginBroken) && checkup.pluginProgress?.isRunning != true
            case .usualPluginUpdate: false
            case .pluginRestart: !checkup.isRestarting
            case .hermesUpdate: checkup.update?.isOffered == true && checkup.updateProgress == nil
            case .configProblems: true
            case .pluginUpdates: checkup.plugins.rows.contains { checkup.plugins.progress[$0.id] == nil }
            case .thisMacOnly: true
            }
        }
    }

    /// How other devices reach the gateway in use, for the top of Settings › Gateway. Until a
    /// real check from another device exists, the address is all the Mac can tell.
    public var gatewayReach: GatewayReach? { activeGateway.map { GatewayReach($0.address) } }

    /// The plugin's update waits for Hermes to restart: the app installed it, the plugin says so, or
    /// it refused a report for older code (409). Not while its install runs or just failed, which its
    /// row shows instead.
    public var pluginRestartOwed: Bool {
        (push.restartOwed || push.reportsRefused) && !pluginBusy
    }

    /// This device's reports to the plugin keep failing, with or without an update waiting.
    public var pluginReportsFailing: Bool { push.reportsFailing && !pluginBusy }

    private var pluginBusy: Bool {
        switch checkup.pluginProgress {
        case .installing?, .restarting?, .failed?: true
        default: false
        }
    }

    /// Bots that lack the Usual Bot plugin or have it off. An older Hermes whose `list` fails on
    /// the main Bot falls back to today's main-only signal (`push.phase`).
    var pluginMissingProfiles: [String] {
        if checkup.isDemo { return checkup.demoPluginMissing }
        if checkup.usualPluginListed { return checkup.usualPluginMissing }
        return push.phase == .notInstalled ? ["default"] : []
    }

    /// The plugin is on in the main Bot, but `/settings` doesn't run: HTTP 5xx, or 404 while
    /// `list` says it's on. A restart owed wins, because a just-installed plugin isn't loaded yet.
    /// A load failure in another Bot isn't detectable without a change to the plugin.
    var pluginBroken: Bool {
        if checkup.isDemo { return checkup.demoPluginBroken }
        guard checkup.usualPluginListed, checkup.usualPluginMainEnabled, !pluginRestartOwed else { return false }
        return push.settingsAnsweredServerError || push.phase == .notInstalled
    }

    /// The main Bot's copy is older than this build's, and the plugin isn't missing or broken.
    var pluginNeedsUpdate: Bool {
        if checkup.isDemo { return checkup.demoPluginUpdate }
        if checkup.usualPluginListed { return checkup.usualPluginMainEnabled && push.needsUpdate }
        return push.needsUpdate
    }

    /// The usual-bot plugin is missing or older than this build's.
    var needsPlugin: Bool {
        if checkup.isDemo { return !checkup.demoPluginMissing.isEmpty || checkup.demoPluginUpdate }
        return !pluginMissingProfiles.isEmpty || push.needsUpdate
    }

    /// A Bot's name from its Hermes profile, for the checkup's lists: "Main Bot" for `default` when
    /// the roster hasn't got it, and the profile itself for one it doesn't know.
    public func botName(profile: String) -> String {
        let bot = (contacts + hiddenBots).first { $0.kind == .agent && ($0.details?.profile ?? $0.id) == profile }
        return bot?.name ?? (profile == "default" ? String(localized: "Main Bot") : profile)
    }

    /// Every Bot's profile for the checkup, the main Bot's first: a Hermes without plugin checks or
    /// config issues fails that one, and the rest aren't asked. Hermes's own list, so Bots the
    /// roster hasn't loaded yet are there; the roster's when that fails.
    func checkupProfiles() async -> [String] {
        var names: [String] = []
        if let channel, let list = try? await channel.call("profiles.list", params: ["include_sessions": false]),
            case .array(let rows) = list["profiles"]
        {
            names = rows.compactMap { $0["name"]?.stringValue }
        }
        if names.isEmpty {
            names = (contacts + hiddenBots).filter { $0.kind == .agent }.map { $0.details?.profile ?? $0.id }
        }
        var seen: Set<String> = ["default"]
        return ["default"] + names.filter { seen.insert($0).inserted }
    }

    /// Opens Ask Hermes on fixing one config problem. Nothing goes until the user sends it.
    public func askToFix(_ issue: ConfigIssue, profile: String) {
        askHermes(ConfigProblems.fixRequest(issue, bot: botName(profile: profile), profile: profile))
    }

    /// Opens Ask Hermes on a plugin Hermes won't update, with Hermes's reason, or `problem`: what
    /// its update said.
    public func askToFix(_ row: PluginUpdateRow, problem: String? = nil) {
        askHermes(PluginUpdates.fixRequest(row, bot: botName(profile: row.profile), problem: problem))
    }

    /// After a gateway is added: what the Welcome's choice leads to (`startAfterSignIn`), with
    /// "You're in" only on the gateway's first sign-in on this device.
    func offerYoureIn(_ gateway: SavedGateway) {
        let key = "youreInShown"
        var shown = Set(defaults.stringArray(forKey: key) ?? [])
        let address = gateway.address.baseURL.absoluteString
        let firstTime = !shown.contains(address)
        if firstTime {
            shown.insert(address)
            defaults.set(Array(shown), forKey: key)
        }
        startAfterSignIn(gateway, firstTime: firstTime)
    }

    /// How they said they're starting decides what follows sign-in: moving opens Bring Over, new
    /// their first Bot, and otherwise "You're in".
    func startAfterSignIn(_ gateway: SavedGateway, firstTime: Bool) {
        let path = firstRunPath
        firstRunPath = nil
        switch path {
        case .moving: requestedBringOver = true
        case .new: requestedFirstBot = true
        case .hermes, nil: if firstTime { youreIn = gateway.id }
        }
    }

    /// After a restart the app reconnects by itself; this reads what the restart changed.
    func gatewayCameBack() async {
        await push.refresh()
        await loadGatewayDetails()
    }

    #if DEBUG
        /// `--demo-youre-in`: the demo opens on "You're in" for its main gateway.
        public func showDemoYoureIn() {
            youreIn = activeGateway?.id
        }

        /// `--demo-update` offers a made-up newer build; `--demo-updated` shows the tip after an
        /// update. Neither asks anything.
        public func showDemoUpdate(newer: Bool, updated: Bool) {
            update = AppUpdate.demo(newer: newer, updated: updated)
        }

        /// `--demo-needs-none`, `--demo-needs-one` and `--demo-needs-several`: how much the Mac
        /// sidebar's Needs You lists, on either demo gateway.
        public func showDemoNeeds(_ needs: GatewayCheckup.DemoNeeds) {
            checkup.demoNeeds = needs
            checkup.showDemo()
            applyDemoPluginMissing()
        }

        /// The demo's missing Bots are this gateway's, so names are the ones on screen.
        func applyDemoPluginMissing() {
            guard checkup.isDemo, checkup.demoNeeds == .several else { return }
            let others = (contacts + hiddenBots).filter { $0.kind == .agent }.map { $0.details?.profile ?? $0.id }
            checkup.showDemoPlugin(.missing, others: others)
        }

        /// Coming to the front, or opening Needs You: read the plugin again, at most once a minute.
        /// A reconnect already reads, and stamps the same clock.
        public func refreshPluginHealthIfDue() async {
            guard !checkup.isDemo, isSignedIn, link.isOnline else { return }
            if let at = checkup.usualPluginReadAt, Date.now.timeIntervalSince(at) < 60 { return }
            await push.refresh()
            await checkup.refreshUsualPlugin()
        }

        /// `--demo-plugin=…`: one plugin state for stills, on either demo gateway.
        public func showDemoPlugin(_ state: GatewayCheckup.DemoPlugin) {
            let others = (contacts + hiddenBots).filter { $0.kind == .agent }.map { $0.details?.profile ?? $0.id }
            checkup.showDemoPlugin(state, others: others)
            if state == .update { push.setDemoPluginVersion("0.1.0") }
            if state == .restart { push.installed(fresh: false) }
        }

        /// `--demo-home`: the demo opens on its Home gateway, whose main Bot is Hermes.
        public func showDemoHome() {
            switchTo("demo-home")
        }
    #endif
}
