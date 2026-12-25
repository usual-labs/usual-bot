import Foundation
import Observation

/// Settings › Gateway's checkup: the main Bot's model, whether a newer Hermes is out, and the two
/// jobs the app does itself, installing the usual-bot plugin and updating Hermes. On Hermes 1.0,
/// also other plugins' updates and the parts of each Bot's config Hermes ignores. A route the
/// gateway doesn't have (an older Hermes answers 404) hides its row rather than failing.
@MainActor
@Observable
public final class GatewayCheckup {
    /// What installing or updating the plugin has got to.
    public enum PluginProgress: Equatable, Sendable {
        case installing
        /// Hermes asked for a restart before the plugin runs, and the app restarted it.
        case restarting
        /// Installed, but this Hermes can't be restarted from here.
        case needsRestart
        case done
        case failed(String)

        public var isRunning: Bool { self == .installing || self == .restarting }
    }

    /// Whether the checkup has read the gateway since it connected.
    public private(set) var hasChecked = false
    /// `nil` until read, or when this Hermes doesn't say.
    public private(set) var mainModel: MainModelInfo?
    /// `nil` until read, or when this Hermes has no update check.
    public private(set) var update: HermesUpdateCheck?
    public private(set) var updateProgress: HermesUpdateProgress?
    public private(set) var pluginProgress: PluginProgress?
    /// Restarting Hermes from a Restart button or `/restart`, so every place shows it.
    public private(set) var isRestarting = false
    /// Why the last restart didn't happen, in Hermes's words.
    public private(set) var restartProblem: String?
    /// False once this Hermes answered that it has no restart route: it's restarted where it runs.
    public private(set) var canRestart = true
    /// Replies and routines running when a Restart was pressed, for its confirm: the restart stops
    /// them. `nil` when Hermes doesn't say.
    public private(set) var runningAtRestart: Int?
    /// Other plugins' updates, on a Hermes with `plugins.manage check`.
    public let plugins: PluginUpdates
    /// The parts of each Bot's config Hermes ignores, on a Hermes with `/api/config/issues`.
    public let config: ConfigProblems
    /// Profiles whose Usual Bot plugin is missing or off, the main Bot first. Empty until
    /// `list` has answered, and when that call failed on the main Bot (`usualPluginListed`).
    public internal(set) var usualPluginMissing: [String] = []
    /// The main Bot's `plugins.manage` `list` answered: other Bots were asked too.
    public internal(set) var usualPluginListed = false
    /// The main Bot's `list` row is `"enabled"`. Broken is only read when this is true.
    public internal(set) var usualPluginMainEnabled = false

    private let auth: @MainActor () -> AuthSession?
    let channel: @MainActor () -> JSONRPCChannel?
    /// Installs or updates the plugin in every Bot (`AppModel.installPlugin()`); true when Hermes
    /// needs a restart before it runs.
    private let installPlugin: @MainActor () async throws -> Bool
    /// Reads the plugin, version and the rest again once the gateway is back from a restart.
    private let gatewayCameBack: @MainActor () async -> Void
    /// The plugin's process before a restart, to tell afterwards whether one happened.
    private let pluginProcess: @MainActor () -> String?
    /// After a restart and the reads that follow it: whether another Hermes answers, so what waited
    /// for a restart is done (`PushSettings.restartSeen`).
    private let restartSeen: @MainActor (_ before: String?, _ wentQuiet: Bool) -> Bool
    /// Every Bot's Hermes profile, the main Bot's first.
    let profiles: @MainActor () async -> [String]
    /// Between reads while waiting on Hermes. Tests make it short.
    var pollInterval: Duration = .seconds(2)
    /// How long a restart may take, from asking to Hermes answering again, before the app says it
    /// hasn't come back. Tests make it short.
    var restartWaitLimit: Duration = .seconds(120)
    private var updateTask: Task<Void, Never>?
    /// Plugin updates and config problems, read after the rest: a plugin check asks each source.
    private var slowTask: Task<Void, Never>?
    private var slowReadAt: Date?
    private var actionID: String?
    var isDemo = false
    /// The demo's Bots that lack the Usual Bot plugin, or have it off. Default: Atlas and Ops.
    private(set) var demoPluginMissing: [String] = []
    /// `--demo-plugin=broken`: the main Bot's plugin is on, and its settings page answers 5xx.
    private(set) var demoPluginBroken = false
    /// `--demo-plugin=update`: the main Bot's copy is older than this build's.
    private(set) var demoPluginUpdate = false
    /// Last `list` read, so coming to the front or opening Needs You reads at most once a minute.
    var usualPluginReadAt: Date?
    /// How much the demo's checkup finds: `--demo-needs-none`, `--demo-needs-one` (Hermes 0.23.7
    /// alone) or `--demo-needs-several` (everything, as without a switch).
    @ObservationIgnored var demoNeeds = DemoNeeds.several

    init(
        auth: @escaping @MainActor () -> AuthSession?, channel: @escaping @MainActor () -> JSONRPCChannel?,
        profiles: @escaping @MainActor () async -> [String],
        installPlugin: @escaping @MainActor () async throws -> Bool,
        gatewayCameBack: @escaping @MainActor () async -> Void,
        pluginProcess: @escaping @MainActor () -> String? = { nil },
        restartSeen: @escaping @MainActor (_ before: String?, _ wentQuiet: Bool) -> Bool = { _, _ in true }
    ) {
        self.auth = auth
        self.channel = channel
        self.profiles = profiles
        self.installPlugin = installPlugin
        self.gatewayCameBack = gatewayCameBack
        self.pluginProcess = pluginProcess
        self.restartSeen = restartSeen
        plugins = PluginUpdates(channel: channel)
        config = ConfigProblems(auth: auth)
    }

    /// Reads the model and the update check. Parts the gateway doesn't answer stay hidden.
    /// `fresh` skips Hermes's day-long cache of its upstream look, as after an update.
    public func refresh(fresh: Bool = false) async {
        if isDemo {
            hasChecked = true
            return
        }
        guard let auth = auth() else { return }
        let model = try? await auth.json(MainModelInfo.self, path: "/api/model/info?profile=default", timeout: 15)
        let check = try? await auth.json(
            HermesUpdateCheck.self, path: "/api/hermes/update/check\(fresh ? "?force=true" : "")", timeout: 30)
        // Another gateway since: what this read is about isn't on screen.
        guard self.auth() === auth else { return }
        mainModel = model
        if updateProgress?.isRunning != true { update = check }
        hasChecked = true
        // Every reconnect, so a fix or a restart reads again. Not the hourly slow part.
        await refreshUsualPlugin()
        // Another gateway since: what this read is about isn't on screen.
        guard self.auth() === auth else { return }
        refreshSlowParts()
    }

    /// Plugin updates and config problems, without holding up the rest. At most hourly unless
    /// `force`d, since every reconnect refreshes the checkup. Not while plugins update: their rows
    /// would go from under them.
    public func refreshSlowParts(force: Bool = false) {
        guard !isDemo, !plugins.isUpdatingAll, !plugins.progress.values.contains(where: \.isRunning) else { return }
        if !force, let slowReadAt, Date.now.timeIntervalSince(slowReadAt) < 3600 { return }
        slowReadAt = .now
        slowTask?.cancel()
        slowTask = Task { [weak self] in
            guard let self else { return }
            let profiles = await self.profiles()
            guard !profiles.isEmpty, !Task.isCancelled else { return }
            await self.config.refresh(profiles: profiles)
            await self.plugins.refresh(profiles: profiles)
        }
    }

    /// Forgets what was read, for another gateway.
    func reset() {
        updateTask?.cancel()
        updateTask = nil
        slowTask?.cancel()
        slowTask = nil
        slowReadAt = nil
        plugins.reset()
        config.reset()
        usualPluginMissing = []
        usualPluginListed = false
        usualPluginMainEnabled = false
        usualPluginReadAt = nil
        hasChecked = false
        mainModel = nil
        update = nil
        updateProgress = nil
        pluginProgress = nil
        restartProblem = nil
        canRestart = true
    }

    // MARK: - The plugin

    /// Installs (or updates) the plugin with Hermes's installer, restarts the gateway when Hermes
    /// says it must, and waits for it to come back. When Hermes says it needn't, the plugin's row
    /// still asks for a restart (`PushSettings.restartOwed`).
    public func installThePlugin() async {
        guard pluginProgress?.isRunning != true else { return }
        pluginProgress = .installing
        if isDemo { return await demoInstall() }
        do {
            let needsRestart = try await installPlugin()
            guard needsRestart else {
                pluginProgress = .done
                return
            }
            pluginProgress = .restarting
            do {
                pluginProgress = try await restartAndWait() ? .done : .needsRestart
            } catch is RestartProblem {
                // The row asks for the restart still (`PushSettings.restartOwed`).
                pluginProgress = .done
            }
        } catch {
            pluginProgress = .failed(AppModel.describe(error))
        }
    }

    /// `POST /api/gateway/restart`. False when this Hermes has no such route.
    private func restartGateway() async throws -> Bool {
        struct Reply: Decodable, Sendable {}
        guard let auth = auth() else { throw GatewayError.disconnected }
        do {
            _ = try await auth.json(Reply.self, path: "/api/gateway/restart", method: "POST", timeout: 30)
            return true
        } catch GatewayError.http(status: 404, _), GatewayError.http(status: 405, _) {
            canRestart = false
            return false
        }
    }

    /// Restarts Hermes, as after an install that asks for it, and waits for it to come back. False
    /// when this Hermes can't be restarted from here: it has no restart route. Throws a
    /// `RestartProblem` when it didn't restart or hasn't come back.
    public func restartHermes() async throws -> Bool {
        if isDemo {
            // sleep-ok: the demo's restart takes a moment, so its progress shows.
            try? await Task.sleep(for: pollInterval)
            plugins.restarted()
            _ = restartSeen(nil, true)
            return true
        }
        return try await restartAndWait()
    }

    /// `restartHermes` on a real gateway. Hermes answers the request whatever then happens: it
    /// folds one into a restart from the last 10 seconds, the process it starts can refuse, and a
    /// container whose main process the gateway was may not come back.
    private func restartAndWait() async throws -> Bool {
        let deadline = ContinuousClock.now + restartWaitLimit
        let before = pluginProcess()
        guard try await restartGateway() else { return false }
        let back = await waitForGateway(until: deadline)
        if back == .notBack { throw RestartProblem.notBack }
        await gatewayCameBack()
        // The plugin's own row goes only when its process changed. A separate dashboard (the
        // Docker image's, Hermes Cloud's) serves the plugin and isn't restarted with the gateway,
        // so the gateway going down and coming back is what says Hermes restarted.
        let pluginSeen = restartSeen(before, back == .cameBack)
        guard back == .cameBack || pluginSeen else { throw RestartProblem.sameHermes }
        plugins.restarted()
        return true
    }

    /// Hermes said yes to a restart and then didn't, or isn't back.
    public enum RestartProblem: LocalizedError, Equatable {
        /// The same Hermes answered throughout.
        case sameHermes
        /// Nothing answered within `restartWaitLimit`.
        case notBack

        public var errorDescription: String? {
            switch self {
            case .sameHermes:
                String(localized: "Hermes didn't restart. Try again in a minute, or restart it where it runs.")
            case .notBack:
                String(localized: "Hermes hasn't come back yet. If it doesn't soon, check it where it runs.")
            }
        }
    }

    /// A Restart button's or `/restart`'s restart: `restartHermes`, with how it went kept here for
    /// every place that offers it. True when Hermes restarted; false at once while one runs.
    @discardableResult
    public func restartToFinish() async -> Bool {
        guard !isRestarting else { return false }
        isRestarting = true
        restartProblem = nil
        defer { isRestarting = false }
        do {
            return try await restartHermes()
        } catch {
            restartProblem = Self.describeRestart(error)
            return false
        }
    }

    /// Why `restartHermes` threw, for wherever its restart is offered.
    public static func describeRestart(_ error: any Error) -> String {
        (error as? RestartProblem)?.errorDescription
            ?? String(localized: "Hermes didn't restart. \(AppModel.describe(error))")
    }

    enum GatewayBack { case cameBack, answeredThroughout, notBack }

    /// Polls the public `/api/status` until the gateway goes down and answers again (`cameBack`),
    /// answers eight times running without going down (`answeredThroughout`: a restart quicker
    /// than a poll, or none), or `deadline` passes (`notBack`). Down is no answer, or a separate
    /// dashboard answering that its gateway isn't running.
    private func waitForGateway(until deadline: ContinuousClock.Instant) async -> GatewayBack {
        guard let auth = auth() else { return .notBack }
        // `gateway_running`, by the transport's snake-case keys.
        struct Status: Decodable, Sendable { let gatewayRunning: Bool? }
        var wentDown = false
        var answered = 0
        while ContinuousClock.now < deadline {
            try? await Task.sleep(for: pollInterval)
            if Task.isCancelled { return .notBack }
            let left = Double(ContinuousClock.now.duration(to: deadline).components.seconds)
            let status = try? await auth.json(Status.self, path: "/api/status", timeout: max(1, min(5, left)))
            guard let status, status.gatewayRunning != false else {
                wentDown = true
                answered = 0
                continue
            }
            if wentDown { return .cameBack }
            answered += 1
            if answered >= 8 { return .answeredThroughout }
        }
        return wentDown || answered == 0 ? .notBack : .answeredThroughout
    }

    /// Reads `runningAtRestart` before a Restart's confirm shows, for at most `limit`: a Mac alert
    /// keeps the words it opened with, so the count can't fill in later. Past the limit, nil (the
    /// confirm's plain words).
    public func readRunningForRestart(within limit: Duration = .seconds(1)) async {
        runningAtRestart = nil
        runningAtRestart = await withTaskGroup(of: Int?.self) { group in
            group.addTask { await self.runningWork() }
            group.addTask {
                try? await Task.sleep(for: limit)
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    // MARK: - Updating Hermes

    /// How many replies and routines an update would wait for, to say so before it starts.
    public func runningWork() async -> Int? {
        if isDemo { return 1 }
        guard let auth = auth() else { return nil }
        return try? await auth.json(UpdateActiveWork.self, path: "/api/hermes/update/active-work", timeout: 15).count
    }

    /// Starts `hermes update` on the gateway and follows it to the end. The gateway restarts on the
    /// way, and the app reconnects as it does after any drop.
    public func startUpdate() {
        guard updateProgress?.isRunning != true else { return }
        updateProgress = .starting
        updateTask = Task { [weak self] in await self?.runUpdate() }
    }

    /// Asks Hermes to stop the update. It refuses once it has started changing files.
    public func cancelUpdate() async {
        guard updateProgress?.canCancel == true else { return }
        if isDemo {
            updateTask?.cancel()
            updateProgress = .cancelled
            return
        }
        struct Body: Encodable, Sendable { let actionId: String? }
        struct Reply: Decodable, Sendable {}
        guard let auth = auth() else { return }
        do {
            _ = try await auth.json(
                Reply.self, path: "/api/hermes/update/cancel", method: "POST", body: Body(actionId: actionID),
                timeout: 30)
            updateTask?.cancel()
            updateProgress = .cancelled
        } catch GatewayError.http(status: 409, _) {
            // Too late: the update goes on, and this keeps following it.
        } catch {
            // The poll goes on; Cancel stays for another try.
        }
    }

    /// Clears a finished, cancelled or failed update's line.
    public func dismissUpdateProgress() {
        guard updateProgress?.isRunning != true else { return }
        updateProgress = nil
    }

    private func runUpdate() async {
        if isDemo { return await demoUpdate() }
        guard let auth = auth() else {
            updateProgress = .failed(GatewayError.disconnected.localizedDescription)
            return
        }
        let started: UpdateStarted
        do {
            started = try await auth.json(UpdateStarted.self, path: "/api/hermes/update", method: "POST", timeout: 60)
        } catch {
            updateProgress = .failed(AppModel.describe(error))
            return
        }
        guard started.ok, let id = started.actionId else {
            updateProgress = .failed(
                started.message?.nonBlank ?? String(localized: "Hermes didn't start the update."))
            return
        }
        actionID = id
        // About 40 minutes: Hermes may wait 30 for running work before it changes anything.
        for _ in 0..<1200 {
            try? await Task.sleep(for: pollInterval)
            if Task.isCancelled { return }
            let progress = await poll(auth, actionID: id)
            updateProgress = progress
            if !progress.isRunning { return await finished(progress) }
        }
        updateProgress = .failed(String(localized: "Hermes didn't say whether it finished. Check again later."))
    }

    private func poll(_ auth: AuthSession, actionID: String) async -> HermesUpdateProgress {
        do {
            let receipt = try await auth.json(UpdateReceiptReply.self, path: "/api/hermes/update/receipt", timeout: 10)
            let work = try? await auth.json(UpdateActiveWork.self, path: "/api/hermes/update/active-work", timeout: 10)
            return .read(receipt: receipt.summary, actionID: actionID, waitingOn: work?.count)
        } catch GatewayError.http(status: 404, _) {
            // No receipt yet: the run hasn't written one.
            return .starting
        } catch {
            return .restarting
        }
    }

    private func finished(_ progress: HermesUpdateProgress) async {
        guard case .done = progress else { return }
        await gatewayCameBack()
        await refresh(fresh: true)
    }

    // MARK: - Demo

    public enum DemoNeeds: String, Sendable {
        case none, one, several
    }

    #if DEBUG
        /// The demo's gateway: an older Hermes with 0.23.7 out. Nothing is contacted.
        func showDemo() {
            isDemo = true
            hasChecked = true
            demoPluginMissing = []
            demoPluginBroken = false
            demoPluginUpdate = false
            mainModel = MainModelInfo(model: "Hermes 4", provider: "nous")
            update = HermesUpdateCheck(
                currentVersion: "0.23.6", sourceVersion: "0.23.7", updateAvailable: true, canApply: true)
            plugins.showDemo()
            config.showDemo()
            switch demoNeeds {
            case .several: break
            case .one, .none:
                demoPluginMissing = []
                plugins.reset()
                config.reset()
                if demoNeeds == .none { update = nil }
            }
            // USUALBOT_DEMO_PLUGIN_UPDATE=1: an older copy, and nothing missing, so the quiet
            // update row shows as it did when Needs You offered Update.
            if ProcessInfo.processInfo.environment["USUALBOT_DEMO_PLUGIN_UPDATE"] == "1" {
                demoPluginMissing = []
                demoPluginUpdate = true
            }
        }

        /// `--demo-plugin=missing|missing-one|missing-five|main|broken|restart|update|healthy`.
        /// Atlas and Ops when this gateway has them; otherwise the first other Bots, in roster order.
        static func demoMissing(others: [String], count: Int) -> [String] {
            let rest = others.filter { $0 != "default" }
            if count == 2, rest.contains("atlas"), rest.contains("ops") { return ["atlas", "ops"] }
            if count == 1, rest.contains("ops") { return ["ops"] }
            return Array(rest.prefix(count))
        }

        func showDemoPlugin(_ state: DemoPlugin, others: [String]) {
            demoPluginMissing = []
            demoPluginBroken = false
            demoPluginUpdate = false
            switch state {
            case .missing:
                demoPluginMissing = Self.demoMissing(others: others, count: 2)
            case .missingOne:
                demoPluginMissing = Self.demoMissing(others: others, count: 1)
            case .missingFive:
                demoPluginMissing = Self.demoMissing(others: others, count: 5)
            case .main:
                demoPluginMissing = ["default"]
            case .broken:
                demoPluginBroken = true
            case .restart, .healthy:
                break
            case .update:
                demoPluginUpdate = true
            }
        }
    #endif

    public enum DemoPlugin: String, Sendable {
        case missing, missingOne = "missing-one", missingFive = "missing-five"
        case main, broken, restart, update, healthy
    }

    /// As on Hermes 1.0.3 and later: installed without a restart, which the row then asks for.
    private func demoInstall() async {
        // sleep-ok: the demo's installer takes a moment, so its progress shows.
        try? await Task.sleep(for: pollInterval)
        _ = try? await installPlugin()
        demoPluginMissing = []
        demoPluginBroken = false
        demoPluginUpdate = false
        pluginProgress = .done
    }

    private func demoUpdate() async {
        let steps: [HermesUpdateProgress] = [.waiting(count: 1), .updating, .restarting]
        for step in steps {
            // sleep-ok: the demo's update moves along so each step shows.
            try? await Task.sleep(for: pollInterval)
            if Task.isCancelled { return }
            updateProgress = step
        }
        // sleep-ok: the last step, the restart, takes a moment too.
        try? await Task.sleep(for: pollInterval)
        if Task.isCancelled { return }
        updateProgress = .done(version: "0.23.7")
        update = HermesUpdateCheck(currentVersion: "0.23.7", updateAvailable: false, canApply: true)
    }
}
