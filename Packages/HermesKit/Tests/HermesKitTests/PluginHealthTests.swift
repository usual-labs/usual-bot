import Foundation
import Synchronization
import Testing

@testable import HermesKit

/// The real plugin-health read, not the demo: `plugins.manage` `list` plus `/settings`.
@MainActor
struct PluginHealthTests {
    private static var models: [AppModel] = []

    private final class Answers: Sendable {
        let settingsStatus = Mutex(200)
        let settingsBody = Mutex(#"{"version":"0.22.0","devices":[]}"#)
        let lists = Mutex<[String: JSONValue]>([:])
        let listErrors = Mutex<Set<String>>([])
        let listUnsupported = Mutex(false)
    }

    nonisolated private static let on: JSONValue = [
        "name": "usual-bot", "key": "usual-bot", "version": "0.22.0", "status": "enabled",
    ]

    nonisolated private static func list(_ plugins: [JSONValue]) -> JSONValue {
        ["plugins": .array(plugins), "user_count": 1, "bundled_count": 0]
    }

    private func makeModel(_ answers: Answers, gateway: ScriptedGateway) async throws -> AppModel {
        let store = MemoryTokenStore()
        try store.save(
            TokenSet(
                accessToken: "a0", refreshToken: "r0", expiresAt: .now.addingTimeInterval(3600), provider: "nous",
                userID: "u1"), for: testGateway)
        let defaults = UserDefaults(suiteName: UUID().uuidString)!
        defaults.set(testGateway.baseURL.absoluteString, forKey: "gatewayAddress")
        let model = AppModel(
            tokenStore: store,
            http: ScriptedHTTP { request in
                if request.url?.lastPathComponent == "settings" {
                    return (answers.settingsStatus.withLock { $0 }, answers.settingsBody.withLock { $0 })
                }
                return (200, "{}")
            }, defaults: defaults,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        model.setForeground(false)
        await model.restore()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        model.channel = channel
        model.link = .online(.canonical)
        model.contacts = [
            Contact(id: "default", name: "Hermes", details: AgentDetails(profile: "default")),
            Contact(id: "atlas", name: "Atlas", details: AgentDetails(profile: "atlas")),
            Contact(id: "ops-east", name: "Ops East", details: AgentDetails(profile: "ops-east")),
        ]
        Self.models.append(model)
        return model
    }

    /// Answers `profiles.list` and each `plugins.manage` `list` until cancelled.
    private func serve(_ gateway: ScriptedGateway, _ answers: Answers) -> Task<Void, Never> {
        Task.detached {
            var seen = 0
            while !Task.isCancelled {
                let sent = gateway.socket.sent
                for frame in sent[seen...] where frame["method"] != nil {
                    let method = frame["method"]?.stringValue
                    let reply: JSONValue
                    if method == "profiles.list" {
                        reply = [
                            "jsonrpc": "2.0", "id": frame["id"] ?? .null,
                            "result": [
                                "profiles": [
                                    ["name": "default"], ["name": "atlas"], ["name": "ops-east"],
                                ]
                            ],
                        ]
                    } else if method == "plugins.manage" {
                        let profile = frame["params"]?["profile"]?.stringValue ?? ""
                        if answers.listUnsupported.withLock({ $0 }) {
                            reply = [
                                "jsonrpc": "2.0", "id": frame["id"] ?? .null,
                                "error": ["code": 4017, "message": "unknown plugins action: list"],
                            ]
                        } else if answers.listErrors.withLock({ $0.contains(profile) }) {
                            reply = [
                                "jsonrpc": "2.0", "id": frame["id"] ?? .null,
                                "error": ["code": 5000, "message": "no"],
                            ]
                        } else {
                            let result =
                                answers.lists.withLock { $0[profile] }
                                ?? PluginHealthTests.list([PluginHealthTests.on])
                            reply = ["jsonrpc": "2.0", "id": frame["id"] ?? .null, "result": result]
                        }
                    } else {
                        reply = ["jsonrpc": "2.0", "id": frame["id"] ?? .null, "result": [:]]
                    }
                    gateway.socket.deliver(String(decoding: try! JSONEncoder().encode(reply), as: UTF8.self))
                }
                seen = sent.count
                // sleep-ok: the fake socket has no signal for a new frame
                try? await Task.sleep(for: .milliseconds(5))
            }
        }
    }

    private func read(_ model: AppModel) async {
        await model.push.refresh()
        await model.checkup.refresh()
    }

    @Test func listedMainOnAndSettings5xxIsBroken() async throws {
        let answers = Answers()
        answers.settingsStatus.withLock { $0 = 500 }
        answers.settingsBody.withLock { $0 = "{}" }
        let gateway = ScriptedGateway()
        let model = try await makeModel(answers, gateway: gateway)
        let server = serve(gateway, answers)
        defer { server.cancel() }
        await read(model)
        #expect(model.worthDoing.first == .pluginBroken(profiles: ["default"]))
    }

    @Test func listedMainOnAndSettings404IsBroken() async throws {
        let answers = Answers()
        answers.settingsStatus.withLock { $0 = 404 }
        answers.settingsBody.withLock { $0 = #"{"detail":"Not Found"}"# }
        let gateway = ScriptedGateway()
        let model = try await makeModel(answers, gateway: gateway)
        let server = serve(gateway, answers)
        defer { server.cancel() }
        await read(model)
        #expect(model.worthDoing.first == .pluginBroken(profiles: ["default"]))
    }

    @Test func listedMainOnAndSettings404WithARestartOwedIsTheRestartRow() async throws {
        let answers = Answers()
        answers.settingsStatus.withLock { $0 = 404 }
        answers.settingsBody.withLock { $0 = #"{"detail":"Not Found"}"# }
        let gateway = ScriptedGateway()
        let model = try await makeModel(answers, gateway: gateway)
        let server = serve(gateway, answers)
        defer { server.cancel() }
        await read(model)
        model.push.installed(fresh: false)
        #expect(model.worthDoing.first == .pluginRestart(notificationsAway: false))
        #expect(!model.worthDoing.contains(.pluginBroken(profiles: ["default"])))
    }

    @Test func anOlderHermesWithoutListFallsBackToPushPhase() async throws {
        let answers = Answers()
        answers.listUnsupported.withLock { $0 = true }
        answers.settingsStatus.withLock { $0 = 404 }
        answers.settingsBody.withLock { $0 = #"{"detail":"Not Found"}"# }
        let gateway = ScriptedGateway()
        let model = try await makeModel(answers, gateway: gateway)
        let server = serve(gateway, answers)
        defer { server.cancel() }
        await read(model)
        #expect(!model.checkup.usualPluginListed)
        #expect(model.worthDoing.first == .pluginMissing(profiles: ["default"]))
    }

    @Test func aBotWhoseListErrorsIsNotReportedMissing() async throws {
        let answers = Answers()
        answers.listErrors.withLock { $0 = ["atlas"] }
        answers.lists.withLock {
            $0 = [
                "default": Self.list([Self.on]),
                "ops-east": Self.list([]),
            ]
        }
        let gateway = ScriptedGateway()
        let model = try await makeModel(answers, gateway: gateway)
        let server = serve(gateway, answers)
        defer { server.cancel() }
        await read(model)
        #expect(model.worthDoing.first == .pluginMissing(profiles: ["ops-east"]))
        #expect(model.botName(profile: "ops-east") == "Ops East")
    }

    @Test func theRowGoesWhenTheNextReadSaysHealthy() async throws {
        let answers = Answers()
        answers.lists.withLock {
            $0 = [
                "default": Self.list([Self.on]),
                "atlas": Self.list([]),
                "ops-east": Self.list([Self.on]),
            ]
        }
        let gateway = ScriptedGateway()
        let model = try await makeModel(answers, gateway: gateway)
        let server = serve(gateway, answers)
        defer { server.cancel() }
        await read(model)
        #expect(model.worthDoing.first == .pluginMissing(profiles: ["atlas"]))
        answers.lists.withLock { $0["atlas"] = Self.list([Self.on]) }
        await read(model)
        #expect(!model.worthDoing.contains { if case .pluginMissing = $0 { true } else { false } })
        #expect(!model.worthDoing.contains { if case .pluginBroken = $0 { true } else { false } })
    }
}
