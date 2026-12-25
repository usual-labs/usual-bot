import Foundation
import Testing

@testable import HermesKit

/// Per-Bot `plugins.manage` `list`: whether the Usual Bot plugin is there and on. A read only.
@MainActor
struct UsualPluginListTests {
    private func channel(_ gateway: ScriptedGateway) async -> JSONRPCChannel {
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        return channel
    }

    private func checkup(_ channel: JSONRPCChannel, profiles: [String]) -> GatewayCheckup {
        GatewayCheckup(
            auth: { nil }, channel: { channel }, profiles: { profiles },
            installPlugin: { false }, gatewayCameBack: {})
    }

    private static func list(_ plugins: [JSONValue]) -> JSONValue {
        ["plugins": .array(plugins), "user_count": 1, "bundled_count": 0]
    }

    private static let on: JSONValue = [
        "name": "usual-bot", "key": "usual-bot", "version": "0.22.0", "status": "enabled",
    ]
    private static let off: JSONValue = [
        "name": "usual-bot", "key": "usual-bot", "version": "0.22.0", "status": "not enabled",
    ]

    @Test func listAnswersGiveTheMissingProfilesInOrder() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let checkup = checkup(channel, profiles: ["default", "atlas", "ops"])
        let run = Task { await checkup.refreshUsualPlugin() }

        let main = try await gateway.answer(0, method: "plugins.manage", result: Self.list([Self.on]))
        #expect(main == ["action": "list", "profile": "default"])
        let atlas = try await gateway.answer(1, method: "plugins.manage", result: Self.list([]))
        #expect(atlas == ["action": "list", "profile": "atlas"])
        let ops = try await gateway.answer(2, method: "plugins.manage", result: Self.list([Self.off]))
        #expect(ops == ["action": "list", "profile": "ops"])
        await run.value
        #expect(checkup.usualPluginListed)
        #expect(checkup.usualPluginMainEnabled)
        #expect(checkup.usualPluginMissing == ["atlas", "ops"])
        let actions = gateway.socket.sent.compactMap { $0["params"]?["action"]?.stringValue }
        #expect(actions == ["list", "list", "list"])
        #expect(!actions.contains("install") && !actions.contains("toggle") && !actions.contains("remove"))
        #expect(!gateway.socket.sent.contains { $0["method"]?.stringValue?.contains("links") == true })
    }

    @Test func aMainBotListErrorFallsBackAndAsksNoOneElse() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let checkup = checkup(channel, profiles: ["default", "atlas"])
        let run = Task { await checkup.refreshUsualPlugin() }

        _ = try await gateway.answer(0, method: "plugins.manage", error: (4017, "unknown plugins action: list"))
        await run.value
        #expect(!checkup.usualPluginListed)
        #expect(checkup.usualPluginMissing.isEmpty)
        #expect(gateway.socket.sent.count == 1)
    }

    @Test func aLaterBotThatFailsIsLeftOut() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let checkup = checkup(channel, profiles: ["default", "atlas", "ops"])
        let run = Task { await checkup.refreshUsualPlugin() }

        _ = try await gateway.answer(0, method: "plugins.manage", result: Self.list([Self.on]))
        _ = try await gateway.answer(1, method: "plugins.manage", error: (5000, "no"))
        _ = try await gateway.answer(2, method: "plugins.manage", result: Self.list([]))
        await run.value
        #expect(checkup.usualPluginMissing == ["ops"])
    }

    @Test func aKeyNamedUsualBotCountsAsTheRow() throws {
        #expect(
            try UsualPluginList.presence(in: Self.list([["name": "other", "key": "usual-bot", "status": "enabled"]]))
                == .enabled)
        #expect(try UsualPluginList.presence(in: Self.list([])) == .missing)
        #expect(
            try UsualPluginList.presence(in: Self.list([["name": "usual-bot", "status": "disabled"]])) == .off)
    }

    @Test func resetForgetsTheList() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let checkup = checkup(channel, profiles: ["default"])
        let run = Task { await checkup.refreshUsualPlugin() }
        _ = try await gateway.answer(0, method: "plugins.manage", result: Self.list([Self.on]))
        await run.value
        checkup.reset()
        #expect(!checkup.usualPluginListed)
        #expect(checkup.usualPluginMissing.isEmpty)
        #expect(!checkup.usualPluginMainEnabled)
    }
}
