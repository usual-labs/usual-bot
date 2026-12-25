import Foundation
import Synchronization
import Testing

@testable import HermesKit

/// After the plugin goes in, its row asks for a restart until Hermes has had one, whatever Hermes
/// said; and failing presence reports say notifications think you're away.
@MainActor
@Suite("Plugin restart")
struct PluginRestartTests {
    private static let registration = PushRelay.Registration(
        id: "dev1", secret: "s", sendKey: "send-key", sealKey: Data(repeating: 7, count: 32), token: "ab",
        environment: "sandbox")
    private static var models: [AppModel] = []

    /// What the gateway answers, changed as a test goes.
    private final class Gateway: Sendable {
        let settings = Mutex(#"{"version":"0.22.0","devices":[{"id":"dev1","relay":"https://relay.example.com"}]}"#)
        let presence = Mutex(200)
        let restart = Mutex(200)
        let restarts = Mutex(0)
        /// What `/settings` answers once a restart was asked for: `nil` when Hermes doesn't restart.
        let settingsAfterRestart = Mutex<String?>(nil)
        /// `/api/status` fails this many times after a restart was asked for: the gateway going quiet.
        let quietPolls = Mutex(0)
        /// How long `active-work` takes to answer that two replies are running.
        let activeWorkDelay = Mutex(Duration.zero)
        /// `/api/status` answers this many times that the gateway isn't running: a separate dashboard
        /// answering while the gateway restarts.
        let gatewayDownPolls = Mutex(0)
    }

    private func makeModel(_ gateway: Gateway) async throws -> AppModel {
        let store = MemoryTokenStore()
        let tokens = TokenSet(
            accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
            userID: "u1")
        try store.save(tokens, for: testGateway)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let model = AppModel(
            tokenStore: store,
            http: ScriptedHTTP { request in
                let path = request.url?.path() ?? ""
                if path.hasSuffix("/settings") { return (200, gateway.settings.withLock { $0 }) }
                if path.hasSuffix("/presence") {
                    let status = gateway.presence.withLock { $0 }
                    return (status, status == 409 ? #"{"detail":"Restart Hermes to finish the update."}"# : "{}")
                }
                if path == "/api/gateway/restart" {
                    gateway.restarts.withLock { $0 += 1 }
                    let status = gateway.restart.withLock { $0 }
                    if status == 200, let after = gateway.settingsAfterRestart.withLock({ $0 }) {
                        gateway.settings.withLock { $0 = after }
                    }
                    return (status, "{}")
                }
                if path == "/api/status", gateway.quietPolls.withLock({ $0 }) > 0 {
                    gateway.quietPolls.withLock { $0 -= 1 }
                    return (502, "{}")
                }
                if path == "/api/status", gateway.gatewayDownPolls.withLock({ $0 }) > 0 {
                    gateway.gatewayDownPolls.withLock { $0 -= 1 }
                    return (200, #"{"gateway_running":false}"#)
                }
                if path == "/api/hermes/update/active-work" {
                    // sleep-ok: a slow Hermes, for the confirm's limit on waiting.
                    try? await Task.sleep(for: gateway.activeWorkDelay.withLock { $0 })
                    return (200, #"{"count":2}"#)
                }
                if path.contains("/devices/") { return (200, #"{"id":"dev1","muted":[]}"#) }
                return (200, "{}")
            }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.relay = PushRelay(relay: URL(string: "https://relay.example.com")!, registration: Self.registration)
        model.setForeground(false)
        await model.restore()
        model.checkup.pollInterval = .zero
        Self.models.append(model)
        return model
    }

    private func settings(owed: Bool? = nil, process: String? = nil) -> String {
        var fields = [#""version":"0.22.0""#, #""devices":[{"id":"dev1","relay":"https://relay.example.com"}]"#]
        if let owed { fields.append(#""restart_owed":\#(owed)"#) }
        if let process { fields.append(#""process":"\#(process)""#) }
        return "{\(fields.joined(separator: ","))}"
    }

    @Test func anInstallIsOwedARestartUntilAnotherProcessAnswers() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: false, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()
        model.push.installed(fresh: false)
        #expect(model.push.restartOwed)
        #expect(model.pluginRestartOwed)

        // Hermes said no restart was needed, and reloaded the plugin: the same process.
        await model.push.refresh()
        #expect(model.push.restartOwed)

        gateway.settings.withLock { $0 = settings(owed: false, process: "p2") }
        await model.push.refresh()
        #expect(!model.push.restartOwed)
        #expect(!model.pluginRestartOwed)
    }

    /// Before Hermes 1.0.3 an updated plugin's routes wait for a restart, so the first answer that
    /// names a process comes from after one.
    @Test func aRouteFromBeforeTheProcessTokenClearsWhenOneAnswersWithIt() async throws {
        let gateway = Gateway()
        let model = try await makeModel(gateway)
        await model.push.refresh()
        model.push.installed(fresh: true)
        #expect(model.push.restartOwed)
        await model.push.refresh()
        #expect(model.push.restartOwed)
        gateway.settings.withLock { $0 = settings(owed: false, process: "p1") }
        await model.push.refresh()
        #expect(!model.push.restartOwed)
    }

    @Test func thePluginSaysARestartIsOwedAfterAnUpdateMadeAnotherWay() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: true, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()
        #expect(model.push.restartOwed)
        #expect(model.pluginRestartOwed)
    }

    @Test func restartingFromTheRowClearsItAndANoRouteHermesKeepsIt() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: false, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()

        gateway.restart.withLock { $0 = 404 }
        model.push.installed(fresh: false)
        #expect(!(await model.checkup.restartToFinish()))
        #expect(!model.checkup.canRestart)
        #expect(model.push.restartOwed)

        gateway.restart.withLock { $0 = 200 }
        gateway.settingsAfterRestart.withLock { $0 = settings(owed: false, process: "p2") }
        #expect(await model.checkup.restartToFinish())
        #expect(!model.push.restartOwed)
        #expect(model.checkup.restartProblem == nil)
        #expect(gateway.restarts.withLock { $0 } == 2)
    }

    /// Hermes answered the restart and its status, but the same process answers `/settings`: it
    /// folded the request into one from moments before, refused it, or can't bounce itself.
    @Test func aRestartCountsOnlyWhenAnotherProcessAnswers() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: true, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()
        model.push.installed(fresh: false)

        #expect(!(await model.checkup.restartToFinish()))
        #expect(model.push.restartOwed)
        #expect(model.pluginRestartOwed)
        #expect(model.checkup.restartProblem?.hasPrefix("Hermes didn't restart.") == true)
        #expect(await model.restartForChat() != .restarted)
    }

    /// The Restart pressed again within seconds of one that worked: Hermes folds it into the last.
    @Test func aSecondRestartMomentsAfterTheFirstIsNotOne() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: false, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()
        model.push.installed(fresh: false)
        gateway.settingsAfterRestart.withLock { $0 = settings(owed: false, process: "p2") }
        #expect(await model.checkup.restartToFinish())

        model.push.installed(fresh: false)
        gateway.settingsAfterRestart.withLock { $0 = nil }
        #expect(!(await model.checkup.restartToFinish()))
        #expect(model.push.restartOwed)
    }

    /// A gateway that hasn't answered by the time limit (a container whose main process it was):
    /// it hasn't come back, and the row stays.
    @Test func aGatewayThatDoesntComeBackInTimeSaysSo() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: false, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()
        model.push.installed(fresh: false)
        model.checkup.restartWaitLimit = .zero
        #expect(!(await model.checkup.restartToFinish()))
        #expect(model.push.restartOwed)
        #expect(model.checkup.restartProblem == GatewayCheckup.RestartProblem.notBack.errorDescription)
        // A new process answering later still clears it.
        gateway.settings.withLock { $0 = settings(owed: false, process: "p2") }
        await model.push.refresh()
        #expect(!model.push.restartOwed)
    }

    /// A separate dashboard serves the plugin and isn't restarted with the gateway: Hermes restarted,
    /// so `/restart` and other plugins' Restart say so, but the plugin's row stays.
    @Test func aSeparateDashboardsGatewayRestartIsARestartButNotThePlugins() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: false, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()
        model.push.installed(fresh: false)
        gateway.gatewayDownPolls.withLock { $0 = 2 }
        #expect(await model.checkup.restartToFinish())
        #expect(model.push.restartOwed)
    }

    /// A second `/restart`, or one while Settings' Restart runs, waits for that one.
    /// A Mac alert keeps the words it opened with, so the confirm waits for the count, but not long.
    @Test func theConfirmWaitsForTheCountAtMostALittle() async throws {
        let gateway = Gateway()
        let model = try await makeModel(gateway)
        // Within the limit: the count. A long one, as a busy test run can take a second to answer.
        await model.checkup.readRunningForRestart(within: .seconds(60))
        #expect(model.checkup.runningAtRestart == 2)
        gateway.activeWorkDelay.withLock { $0 = .seconds(30) }
        let started = ContinuousClock.now
        await model.checkup.readRunningForRestart(within: .milliseconds(50))
        #expect(model.checkup.runningAtRestart == nil)
        #expect(started.duration(to: .now) < .seconds(5))
    }

    @Test func aRestartWhileOneRunsIsAlreadyRestarting() async throws {
        let gateway = Gateway()
        gateway.settings.withLock { $0 = settings(owed: false, process: "p1") }
        let model = try await makeModel(gateway)
        await model.push.refresh()
        gateway.quietPolls.withLock { $0 = .max }
        let first = Task { await model.checkup.restartToFinish() }
        try await waitUntilOnMain { model.checkup.isRestarting }
        #expect(await model.restartForChat() == .alreadyRestarting)
        first.cancel()
        _ = await first.value
        #expect(gateway.restarts.withLock { $0 } == 1)
    }

    /// A plugin from before 0.22.0 names no process: only the gateway going quiet and coming back
    /// is a restart.
    @Test func withAnOlderPluginARestartIsTheGatewayGoingQuiet() async throws {
        let gateway = Gateway()
        let model = try await makeModel(gateway)
        await model.push.refresh()
        model.push.installed(fresh: false)
        #expect(!(await model.checkup.restartToFinish()))
        #expect(model.push.restartOwed)

        gateway.quietPolls.withLock { $0 = 2 }
        #expect(await model.checkup.restartToFinish())
        #expect(!model.push.restartOwed)
    }

    @Test func refusedReportsSayNotificationsThinkYoureAwayUntilOneGoesThrough() async throws {
        let gateway = Gateway()
        let model = try await makeModel(gateway)
        let push = model.push
        await push.refresh()
        push.isWindowFocused = true

        gateway.presence.withLock { $0 = 409 }
        await push.report(visible: "forge", names: [:])
        #expect(push.reportsFailing)
        #expect(model.pluginRestartOwed)

        gateway.presence.withLock { $0 = 200 }
        await push.report(visible: "forge", names: [:])
        #expect(!push.reportsFailing)
        #expect(!model.pluginRestartOwed)
    }

    @Test func onlyARunOfGatewayErrorsCounts() async throws {
        let gateway = Gateway()
        let model = try await makeModel(gateway)
        let push = model.push
        await push.refresh()
        push.isWindowFocused = true
        gateway.presence.withLock { $0 = 500 }
        for _ in 1..<PushSettings.failuresToSay { await push.report(visible: "forge", names: [:]) }
        #expect(!push.reportsFailing)
        await push.report(visible: "forge", names: [:])
        #expect(push.reportsFailing)
        // A proxy's 502s say nothing about an update: the row says reports fail, not that one waits.
        #expect(!push.reportsRefused)
        #expect(!model.pluginRestartOwed)
        #expect(model.pluginReportsFailing)
    }

    @Test func theDemosInstallAsksForARestartAndItsRestartEndsIt() async throws {
        let model = AppModel.demo()
        model.checkup.pollInterval = .zero
        await model.checkup.installThePlugin()
        // Settings › Gateway's list and the Mac sidebar's Needs You (`worthDoingNow`).
        #expect(model.worthDoing.first == .pluginRestart(notificationsAway: false))
        #expect(model.worthDoingNow.first == .pluginRestart(notificationsAway: false))
        await model.checkup.restartToFinish()
        // The row stays to say how the install went (`pluginProgress`).
        #expect(model.worthDoing.first == .pluginMissing(profiles: []))
    }

    @Test func theDemosFirstInstallSaysInstalled() async throws {
        // The demo's gateway has no plugin yet (`GatewayCheckup.showDemo`).
        let model = AppModel.demo()
        #expect(model.needsPlugin)
        _ = try await model.installPlugin()
        #expect(model.push.installedFresh)
    }

    /// The demo's chats are built apart from `makeThread`, and `/restart` in them still restarts.
    @Test func theDemosChatsRunRestart() async throws {
        let model = AppModel.demo()
        model.checkup.pollInterval = .zero
        let thread = try #require(model.threads["finch"])
        thread.sendFromBox("/restart")
        // The demo has a reply running: the first asks, the second restarts.
        try await waitUntilOnMain { thread.state.items.count == 2 }
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.state.items.last?.content == .notice("Hermes restarted.") }
    }
}

@MainActor
struct RestartCommandTests {
    private final class Calls {
        var restarts = 0
        var running: Int? = 0
        var outcome = HermesRestarter.Outcome.restarted
    }

    private func openThread(_ calls: Calls) async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { thread.isAttached }
        thread.restarter = HermesRestarter(
            runningWork: { calls.running },
            restart: {
                calls.restarts += 1
                return calls.outcome
            })
        return (thread, gateway)
    }

    @Test func theMenuOffersRestartThoughHermesListsItOnlyForMessagingApps() {
        let catalog: JSONValue = [
            "pairs": [["/help", "Show help"]],
            "commands": ["/help": ["desktop": .null], "/restart": ["desktop": "messaging", "slash_exec": false]],
        ]
        #expect(ChatThread.commands(in: catalog).map(\.name) == ["/help", "/restart"])
        #expect(ChatThread.commands(in: ["pairs": [["/help", "Show help"]]]).map(\.name) == ["/help"])
    }

    /// A chat still opening, offline, or the demo's: no session, and `/restart` restarts all the same.
    @Test func restartInAChatWithNoSessionYetStillRestarts() async throws {
        let calls = Calls()
        let thread = ChatThread(contactID: "hermes", channel: { nil })
        thread.restarter = HermesRestarter(
            runningWork: { calls.running },
            restart: {
                calls.restarts += 1
                return calls.outcome
            })
        #expect(!thread.canSend)
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { calls.restarts == 1 }
        #expect(thread.state.items.last?.content == .notice("Hermes restarted."))
    }

    @Test func restartWithNothingRunningRestartsAndSendsNothingToTheBot() async throws {
        let calls = Calls()
        let (thread, gateway) = try await openThread(calls)
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.state.items.count == 3 }
        #expect(calls.restarts == 1)
        #expect(gateway.socket.sent.count == 1)
        #expect(
            thread.state.items.map(\.content) == [
                .notice("You asked Hermes to restart."),
                .notice("Restarting Hermes. Your chats reconnect when it's back."),
                .notice("Hermes restarted."),
            ])
    }

    @Test func runningRepliesAskForRestartAgainFirst() async throws {
        let calls = Calls()
        calls.running = 2
        let (thread, _) = try await openThread(calls)
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.state.items.count == 2 }
        #expect(calls.restarts == 0)
        #expect(
            thread.state.items.last?.content
                == .notice("2 replies still running, which a restart stops. Send /restart again to restart anyway."))
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { calls.restarts == 1 }
    }

    @Test func theWarningLastsTwoMinutes() async throws {
        let calls = Calls()
        calls.running = 1
        var clock = Date(timeIntervalSinceReferenceDate: 0)
        let (thread, _) = try await openThread(calls)
        thread.now = { clock }
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.restartArmedAt != nil }
        clock += ChatThread.restartArmedFor + 1
        thread.sendFromBox("/restart")
        // Too late to count as the answer: it warns again, and nothing restarted.
        try await waitUntilOnMain { thread.state.items.count == 4 }
        #expect(calls.restarts == 0)
        #expect(thread.restartArmedAt == clock)
        clock += ChatThread.restartArmedFor - 1
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { calls.restarts == 1 }
    }

    @Test func anotherMessageEndsTheWarning() async throws {
        let calls = Calls()
        calls.running = 1
        let (thread, gateway) = try await openThread(calls)
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.restartArmedAt != nil }
        thread.sendFromBox("hello")
        try await waitUntilOnMain { gateway.socket.sent.count == 2 }
        #expect(thread.restartArmedAt == nil)
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.restartArmedAt != nil }
        #expect(calls.restarts == 0)
    }

    @Test func restartIsntYourMessageNorTheChatsPreview() async throws {
        let calls = Calls()
        let (thread, _) = try await openThread(calls)
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { calls.restarts == 1 }
        #expect(!thread.state.items.contains { if case .user = $0.content { true } else { false } })
        #expect(SidebarSummary(thread.state, forABot: true).line?.text != "/restart")
    }

    /// Shared text, a Shortcut, push-to-talk, a call, the quick panel and a Bot's widget page all
    /// send through `send`: `/restart` from them goes to Hermes like any command, and restarts nothing.
    @Test func onlyTheMessageBoxRestartsAndOnlyForTheCommandAlone() async throws {
        let calls = Calls()
        let (thread, gateway) = try await openThread(calls)
        thread.send("/restart")
        try await waitUntilOnMain { gateway.socket.sent.count == 2 }
        thread.sendFromBox("/restart please")
        try await waitUntilOnMain { gateway.socket.sent.count == 3 }
        thread.sendFromBox("/Restart")
        try await waitUntilOnMain { gateway.socket.sent.count == 4 }
        #expect(calls.restarts == 0)
        #expect(!ChatThread.isRestart("/restart now"))
        #expect(ChatThread.isRestart(" /restart \n"))
    }

    @Test func aSecondRestartWhileOneRunsSaysSo() async throws {
        let calls = Calls()
        let (thread, _) = try await openThread(calls)
        thread.restarter?.isRestarting = { true }
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.state.items.count == 2 }
        #expect(calls.restarts == 0)
        #expect(thread.state.items.last?.content == .notice("Already restarting."))
    }

    @Test func aHermesWithNoRestartRouteSaysWhereToRestartIt() async throws {
        let calls = Calls()
        calls.outcome = .cantFromHere
        let (thread, _) = try await openThread(calls)
        thread.sendFromBox("/restart")
        try await waitUntilOnMain { thread.state.items.count == 3 }
        #expect(
            thread.state.items.last?.content
                == .notice("Usual Bot can't restart this Hermes. Restart it where it runs."))
    }
}
