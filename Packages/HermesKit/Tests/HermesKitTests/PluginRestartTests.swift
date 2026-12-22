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
                    return (gateway.restart.withLock { $0 }, "{}")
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
        #expect(await model.checkup.restartToFinish())
        #expect(!model.push.restartOwed)
        #expect(gateway.restarts.withLock { $0 } == 2)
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
    }

    @Test func theDemosInstallAsksForARestartAndItsRestartEndsIt() async throws {
        let model = AppModel.demo()
        model.checkup.pollInterval = .zero
        await model.checkup.installThePlugin()
        // Settings › Gateway's list and the Mac sidebar's Needs You (`worthDoingNow`).
        #expect(model.worthDoing.first == .pluginRestart(notificationsAway: false))
        #expect(model.worthDoingNow.first == .pluginRestart(notificationsAway: false))
        await model.checkup.restartToFinish()
        #expect(model.worthDoing.first == .notifications(isUpdate: false))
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

    @Test func restartWithNothingRunningRestartsAndSendsNothingToTheBot() async throws {
        let calls = Calls()
        let (thread, gateway) = try await openThread(calls)
        thread.send("/restart")
        try await waitUntilOnMain { thread.state.items.count == 3 }
        #expect(calls.restarts == 1)
        #expect(gateway.socket.sent.count == 1)
        #expect(
            thread.state.items.map(\.content) == [
                .user("/restart"), .notice("Restarting Hermes. Your chats reconnect when it's back."),
                .notice("Hermes restarted."),
            ])
    }

    @Test func runningRepliesAskForRestartAgainFirst() async throws {
        let calls = Calls()
        calls.running = 2
        let (thread, _) = try await openThread(calls)
        thread.send("/restart")
        try await waitUntilOnMain { thread.state.items.count == 2 }
        #expect(calls.restarts == 0)
        #expect(
            thread.state.items.last?.content
                == .notice("2 replies still running, which a restart stops. Send /restart again to restart anyway."))
        thread.send("/restart")
        try await waitUntilOnMain { calls.restarts == 1 }
    }

    @Test func aHermesWithNoRestartRouteSaysWhereToRestartIt() async throws {
        let calls = Calls()
        calls.outcome = .cantFromHere
        let (thread, _) = try await openThread(calls)
        thread.send("/restart")
        try await waitUntilOnMain { thread.state.items.count == 3 }
        #expect(
            thread.state.items.last?.content
                == .notice("Usual Bot can't restart this Hermes. Restart it where it runs."))
    }
}
