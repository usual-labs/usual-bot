import Foundation

extension AppModel {
    /// Installs the `usual-bot` plugin into the main Bot, or updates it there, with Hermes's own
    /// installer (`plugins.manage`), and links every other Bot, hidden ones included, to that copy
    /// (`UsualPlugin.install`). Then asks the gateway again what it has. True when the gateway has
    /// to restart before the plugin runs.
    public func installPlugin() async throws -> Bool {
        // Not installed, rather than older: the demo's gateway says so through `needsPlugin`.
        let fresh = needsPlugin && !push.needsUpdate
        if isDemo {
            push.installed(fresh: fresh, copies: false)
            return false
        }
        guard let channel else { throw GatewayError.disconnected }
        let list = try await channel.call("profiles.list", params: ["include_sessions": false])
        guard case .array(let rows) = list["profiles"] else { throw GatewayError.invalidResponse }
        let installed: UsualPlugin.Installed
        do {
            installed = try await UsualPlugin.install(
                profiles: rows.compactMap { $0["name"]?.stringValue }, on: channel, link: linker())
        } catch let failed as UsualPlugin.ToggleFailed {
            throw failed.renamed(botName(profile: failed.bot))
        }
        await refreshPlugin()
        // Hermes's "no restart needed" isn't trusted: its live reload left the plugin half old once.
        push.installed(fresh: fresh, copies: installed.copies)
        return installed.restart
    }

    /// A Bot made here gets the plugin when the gateway's other Bots have this build's, as
    /// `install-usual-bot.sh` gives it to every profile: a link to the main Bot's copy, or its own
    /// copy when the plugin there can't link it. With an older one there, Settings › Plugins offers
    /// Update, which covers this Bot too.
    func installPlugin(into profile: String, on channel: JSONRPCChannel) async {
        guard push.phase == .ready, !push.needsUpdate else { return }
        try? await UsualPlugin.install(into: profile, on: channel, link: linker())
    }

    /// The main Bot's plugin's link route, through this gateway's sign-in; none without one.
    private func linker() -> UsualPlugin.Linker {
        let auth = auth
        return {
            guard let auth else { return nil }
            return await UsualPlugin.linkProfiles(on: auth)
        }
    }

    private func refreshPlugin() async {
        await push.refresh()
        for bot in contacts where bot.kind == .agent { await browser(for: bot).refresh() }
    }

    /// What a chat's `/restart` runs (`ChatThread.runRestart`).
    func wireRestart(of thread: ChatThread) {
        thread.restarter = HermesRestarter(
            runningWork: { [weak self] in await self?.checkup.runningWork() },
            restart: { [weak self] in
                await self?.restartForChat() ?? .failed(GatewayError.disconnected.localizedDescription)
            },
            isRestarting: { [weak self] in self?.checkup.isRestarting ?? false })
    }

    /// `/restart` in a chat: Settings' restart, said as the chat says it.
    func restartForChat() async -> HermesRestarter.Outcome {
        // A second `/restart`, or one while Settings' Restart runs: that restart's outcome shows.
        if checkup.isRestarting { return .alreadyRestarting }
        if await checkup.restartToFinish() { return .restarted }
        if !checkup.canRestart { return .cantFromHere }
        return .failed(checkup.restartProblem ?? String(localized: "Hermes didn't restart."))
    }
}
