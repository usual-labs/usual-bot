import Foundation
import Synchronization
import Testing

@testable import HermesKit

struct UsualPluginTests {
    private func channel(_ gateway: ScriptedGateway) async -> JSONRPCChannel {
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        return channel
    }

    /// Checks the next two requests take out `usual-push` and `usual-browser` from `profile`.
    private func expectReplacedRemoved(from profile: String, at index: Int, on gateway: ScriptedGateway)
        async throws
    {
        let push = try await gateway.answer(
            index, method: "plugins.manage", error: (5026, "plugin 'usual-push' not found"))
        #expect(push == ["action": "remove", "name": "usual-push", "profile": .string(profile)])
        let browser = try await gateway.answer(index + 1, method: "plugins.manage", result: ["ok": true])
        #expect(browser == ["action": "remove", "name": "usual-browser", "profile": .string(profile)])
    }

    private func expectInstall(_ params: JSONValue, into profile: String) {
        #expect(params["action"] == "install")
        #expect(params["identifier"] == "usual-labs/usual-bot#Integrations/usual-bot")
        #expect(params["profile"] == .string(profile))
        // The user said yes to Hermes's "caution" scan before this ran.
        #expect(params["force"] == true)
        #expect(params["enable"] == true)
    }

    @Test func installingCopiesIntoTheMainBotAndTurnsItOnInTheBotsLinkedToIt() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let asked = Mutex(0)
        async let restart = UsualPlugin.install(profiles: ["default", "ops", "lab", "odd"], on: channel) {
            asked.withLock { $0 += 1 }
            return ["ops": "replaced", "lab": "kept", "odd": "foreign"]
        }

        expectInstall(
            try await gateway.answer(0, method: "plugins.manage", result: ["ok": true, "plugin_name": "usual-bot"]),
            into: "default")
        try await expectReplacedRemoved(from: "default", at: 1, on: gateway)
        let ops = try await gateway.answer(3, method: "plugins.manage", result: ["ok": true, "restart_required": true])
        #expect(ops == ["action": "toggle", "name": "usual-bot", "enable": true, "profile": "ops"])
        try await expectReplacedRemoved(from: "ops", at: 4, on: gateway)
        let lab = try await gateway.answer(6, method: "plugins.manage", result: ["ok": true])
        #expect(lab == ["action": "toggle", "name": "usual-bot", "enable": true, "profile": "lab"])
        try await expectReplacedRemoved(from: "lab", at: 7, on: gateway)
        // A folder by that name that isn't ours stays as it was: no copy over it, nor turning it on.
        try await expectReplacedRemoved(from: "odd", at: 9, on: gateway)

        #expect(try await restart.restart)
        #expect(asked.withLock { $0 } == 1)
        #expect(gateway.socket.sent.count == 11)
    }

    @Test func withoutTheLinkRouteEachBotGetsItsOwnCopy() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        async let restart = UsualPlugin.install(profiles: ["default", "ops"], on: channel) { nil }

        var index = 0
        for profile in ["default", "ops"] {
            let install = try await gateway.answer(
                index, method: "plugins.manage",
                result: ["ok": true, "plugin_name": "usual-bot", "restart_required": .bool(profile == "ops")])
            expectInstall(install, into: profile)
            try await expectReplacedRemoved(from: profile, at: index + 1, on: gateway)
            index += 3
        }
        #expect(try await restart.restart)
    }

    @Test func aBotTheRouteSkippedGetsACopyAndOneAlreadyLinkedIsTurnedOn() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        async let restart = UsualPlugin.install(profiles: ["default", "ops", "lab"], on: channel) {
            ["ops": "failed"]
        }

        _ = try await gateway.answer(0, method: "plugins.manage", result: ["ok": true])
        try await expectReplacedRemoved(from: "default", at: 1, on: gateway)
        expectInstall(try await gateway.answer(3, method: "plugins.manage", result: ["ok": true]), into: "ops")
        try await expectReplacedRemoved(from: "ops", at: 4, on: gateway)
        // Linked earlier, by the script: Hermes won't install over a link.
        let refused = try await gateway.answer(
            6, method: "plugins.manage",
            error: (5026, "Plugin 'usual-bot' is already installed outside the catalog: x is a link to y."))
        expectInstall(refused, into: "lab")
        let lab = try await gateway.answer(7, method: "plugins.manage", result: ["ok": true])
        #expect(lab == ["action": "toggle", "name": "usual-bot", "enable": true, "profile": "lab"])
        try await expectReplacedRemoved(from: "lab", at: 8, on: gateway)
        #expect(try await restart.restart == false)
    }

    @Test func aNewBotIsLinkedAndTurnedOnOrGetsACopy() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        async let linked = UsualPlugin.install(into: "new", on: channel) { ["new": "linked"] }
        let toggle = try await gateway.answer(0, method: "plugins.manage", result: ["ok": true])
        #expect(toggle == ["action": "toggle", "name": "usual-bot", "enable": true, "profile": "new"])
        #expect(try await linked == false)

        async let copied = UsualPlugin.install(into: "other", on: channel) { nil }
        expectInstall(try await gateway.answer(1, method: "plugins.manage", result: ["ok": true]), into: "other")
        #expect(try await copied == false)
        #expect(gateway.socket.sent.count == 2)
    }

    @Test func aRefusedInstallStopsAndSaysWhy() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let asked = Mutex(false)
        let install = Task {
            try await UsualPlugin.install(profiles: ["default", "ops"], on: channel) {
                asked.withLock { $0 = true }
                return nil
            }
        }

        _ = try await gateway.answer(0, method: "plugins.manage", error: (5026, "Security scan blocked plugin install"))
        await #expect(throws: GatewayError.self) { try await install.value }
        // Nothing more once it threw: not the old plugins' removal, the links, nor the next Bot.
        #expect(gateway.socket.sent.count == 1)
        #expect(!asked.withLock { $0 })
    }

    private static let stillSettingUp = "Plugin configuration changed since this selection was read; retry"

    /// Hermes refuses a new Bot's toggle while it's still setting the profile up: tried again.
    @Test func aToggleRefusedWhileHermesSetsTheBotUpIsTriedAgain() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        async let turnedOn = UsualPlugin.install(into: "new", on: channel, waits: [.zero, .zero, .zero]) {
            ["new": "linked"]
        }
        for index in 0..<2 {
            _ = try await gateway.answer(index, method: "plugins.manage", error: (5026, Self.stillSettingUp))
        }
        let toggle = try await gateway.answer(2, method: "plugins.manage", result: ["ok": true])
        #expect(toggle == ["action": "toggle", "name": "usual-bot", "enable": true, "profile": "new"])
        #expect(try await turnedOn == false)
        #expect(gateway.socket.sent.count == 3)
    }

    @Test func aToggleThatKeepsFailingNamesTheBot() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let install = Task {
            try await UsualPlugin.install(
                profiles: ["default", "ops", "lab"], on: channel, waits: [.zero, .zero, .zero]
            ) {
                ["ops": "linked", "lab": "linked"]
            }
        }
        _ = try await gateway.answer(0, method: "plugins.manage", result: ["ok": true])
        try await expectReplacedRemoved(from: "default", at: 1, on: gateway)
        for index in 3..<7 {
            _ = try await gateway.answer(index, method: "plugins.manage", error: (5026, Self.stillSettingUp))
        }
        do {
            _ = try await install.value
            Issue.record("installed")
        } catch let error as UsualPlugin.ToggleFailed {
            #expect(error.bot == "ops")
            #expect(error.renamed("Ops").localizedDescription.contains("Ops"))
        }
        // Three more tries, then it stops at that Bot, as for any other failure.
        #expect(gateway.socket.sent.count == 7)
    }

    @Test func anotherToggleErrorIsntTriedAgain() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let install = Task {
            try await UsualPlugin.install(into: "new", on: channel, waits: [.zero, .zero, .zero]) { ["new": "linked"] }
        }
        _ = try await gateway.answer(0, method: "plugins.manage", error: (5026, "plugin not found"))
        await #expect(throws: GatewayError.self) { try await install.value }
        #expect(gateway.socket.sent.count == 1)
    }

    @Test func installingSaysWhenBotsGotCopiesInsteadOfLinks() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        // Each Bot's calls go one after another, its removals included: answered in that order.
        async let copies = UsualPlugin.install(profiles: ["default", "ops"], on: channel) { nil }
        for (index, profile) in [(0, "default"), (3, "ops")] {
            let install = try await gateway.answer(index, method: "plugins.manage", result: ["ok": true])
            expectInstall(install, into: profile)
            try await expectReplacedRemoved(from: profile, at: index + 1, on: gateway)
        }
        #expect(try await copies.copies)

        async let links = UsualPlugin.install(profiles: ["default", "ops"], on: channel) { ["ops": "linked"] }
        expectInstall(try await gateway.answer(6, method: "plugins.manage", result: ["ok": true]), into: "default")
        try await expectReplacedRemoved(from: "default", at: 7, on: gateway)
        let ops = try await gateway.answer(9, method: "plugins.manage", result: ["ok": true])
        #expect(ops == ["action": "toggle", "name": "usual-bot", "enable": true, "profile": "ops"])
        try await expectReplacedRemoved(from: "ops", at: 10, on: gateway)
        #expect(try await links.copies == false)
        #expect(gateway.socket.sent.count == 12)
    }

    @Test func aChatTellsThePluginItsStoredSessionWhenItOpens() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        async let opened = BotChat.open(profile: "shiv", knownID: "stored-9", on: channel)
        _ = try await gateway.answer(
            0, method: "session.resume", result: ["session_id": "live-1", "session_key": "stored-9", "running": false])
        #expect(try await opened.storedID == "stored-9")

        async let canonical = BotChat.open(profile: "shiv", knownID: "stored-9", on: channel)
        _ = try await gateway.answer(
            1, method: "session.resume",
            result: ["session_id": "stored-9", "stored_session_id": "stored-9", "running": false])
        #expect(try await canonical.storedID == "stored-9")
    }

    @MainActor
    @Test func openingAChatHandsItsStoredSessionToThePlugin() async throws {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", channel: { channel })
        var noted: [String] = []
        thread.chatOpened = { noted.append($0) }
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(
            0, method: "session.resume",
            result: ["session_id": "live-1", "session_key": "stored-1", "running": false, "messages": .array([])])
        try await waitUntilOnMain { thread.isAttached }
        #expect(noted == ["stored-1"])
    }
}
