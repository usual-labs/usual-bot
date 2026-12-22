import Foundation
import Testing

@testable import HermesKit

/// Settings › Gateway's Hermes 1.0 parts: other plugins' updates (`plugins.manage check`) and
/// config problems (`GET /api/config/issues`).
@MainActor
struct CheckupHermesOneTests {
    private func channel(_ gateway: ScriptedGateway) async -> JSONRPCChannel {
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        return channel
    }

    private static let checkAnswer: JSONValue = [
        "check_results": [
            [
                "name": "github-review", "class": "git", "current": "1.4.0", "latest": "1.5.2",
                "update_available": true, "needs_fixing": .null, "min_hermes": .null, "reason": "",
            ],
            [
                "name": "usual-bot", "class": "git", "current": "aaaa", "latest": "bbbb", "update_available": true,
                "reason": "",
            ],
            [
                "name": "notes", "class": "manual", "update_available": .null,
                "reason": "no provenance; not auto-updatable",
            ],
            [
                "name": "weather", "class": "git", "update_available": .null,
                "needs_fixing": "update_url mismatch: saved 'a', manifest declares 'b'", "reason": "",
            ],
            ["name": "calendar", "class": "catalog", "current": "1.0", "latest": "1.0", "update_available": false],
        ],
        "plugins": [],
    ]

    @Test func aCheckListsUpdatesAndPluginsToFixButNotTheAppsOwn() throws {
        let checks = try PluginCheck.rows(Self.checkAnswer)
        #expect(checks.count == 5)
        #expect(checks[0].kind == "git")
        #expect(checks[0].updateAvailable == true)
        #expect(checks[2].updateAvailable == nil)
        #expect(checks[3].needsFixing?.hasPrefix("update_url mismatch") == true)

        let rows = PluginUpdates.offered(checks, in: "forge")
        #expect(rows.map(\.check.name) == ["github-review", "weather"])
        #expect(rows.map(\.id) == ["forge/github-review", "forge/weather"])
        #expect(rows[1].needsFixing)
    }

    @Test func anAnswerWithoutCheckResultsIsNotACheck() {
        #expect(throws: GatewayError.self) { try PluginCheck.rows(["plugins": []]) }
    }

    @Test func aCommitShowsShort() {
        #expect(PluginCheck.short("0123456789abcdef0123456789abcdef01234567") == "0123456")
        #expect(PluginCheck.short("1.5.2") == "1.5.2")
        #expect(PluginCheck.short(" ") == nil)
        #expect(PluginCheck.short(nil) == nil)
    }

    @Test func anUpdateSaysWhatHappened() {
        #expect(PluginUpdates.outcome(["ok": true, "unchanged": false, "name": "x"]) == .done(restart: false))
        #expect(PluginUpdates.outcome(["ok": true, "restart_required": true]) == .done(restart: true))
        guard case .needsReview = PluginUpdates.outcome(["ok": false, "consent_required": true, "delta": [:]]),
            case .needsReview = PluginUpdates.outcome(["ok": false, "scan_blocked": true, "scan_verdict": "caution"]),
            case .failed(let message) = PluginUpdates.outcome(["ok": false, "error": "no git"])
        else {
            Issue.record("A refused update isn't done")
            return
        }
        #expect(message == "no git")
    }

    @Test func checkingAsksEveryBotInTurn() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let plugins = PluginUpdates(channel: { channel })
        let run = Task { await plugins.refresh(profiles: ["default", "forge"]) }

        let main = try await gateway.answer(0, method: "plugins.manage", result: ["check_results": []])
        #expect(main == ["action": "check", "profile": "default"])
        let forge = try await gateway.answer(1, method: "plugins.manage", result: Self.checkAnswer)
        #expect(forge == ["action": "check", "profile": "forge"])
        await run.value
        #expect(plugins.rows.map(\.id) == ["forge/github-review", "forge/weather"])
        #expect(plugins.waiting.map(\.id) == ["forge/github-review"])
    }

    @Test func anOlderHermesWithoutCheckListsNothing() async throws {
        let gateway = ScriptedGateway()
        let channel = await channel(gateway)
        let plugins = PluginUpdates(channel: { channel })
        let run = Task { await plugins.refresh(profiles: ["default", "forge"]) }

        // Hermes 0.23.x: `_run_action`'s unknown action.
        _ = try await gateway.answer(0, method: "plugins.manage", error: (4017, "unknown plugins action: check"))
        await run.value
        #expect(plugins.rows.isEmpty)
        // The other Bots aren't asked.
        #expect(gateway.socket.sent.count == 1)
    }

    @Test func configIssuesParse() throws {
        let json = #"""
            {"issues": [
              {"severity": "error", "message": "custom_providers[0] 'lab' has no base_url",
               "hint": "Add base_url, or remove the entry."},
              {"severity": "warning", "message": "timezone 'Mars/Base' is not a known timezone", "hint": ""}
            ]}
            """#
        let answer = try JSONDecoder.gateway.decode(ConfigIssue.Answer.self, from: Data(json.utf8))
        #expect(answer.issues.count == 2)
        #expect(answer.issues[0].isError)
        #expect(answer.issues[0].hint == "Add base_url, or remove the entry.")
        #expect(!answer.issues[1].isError)
        #expect(answer.issues[1].hint.isEmpty)

        let bare = try JSONDecoder.gateway.decode(ConfigIssue.Answer.self, from: Data(#"{"issues": []}"#.utf8))
        #expect(bare.issues.isEmpty)
    }

    @Test func configIssuesAreReadPerBot() {
        #expect(ConfigProblems.path("default") == "/api/config/issues?profile=default")
        #expect(ConfigProblems.path("my bot") == "/api/config/issues?profile=my%20bot")
    }

    @Test func askingToFixQuotesTheProblemAndItsBot() {
        let issue = ConfigIssue(
            severity: "warning", message: "timezone 'Mars/Base' is unknown", hint: "Use an IANA name.")
        let request = ConfigProblems.fixRequest(issue, bot: "Ops", profile: "ops")
        #expect(request.contains("Ops"))
        #expect(request.contains("`ops`"))
        #expect(request.contains("timezone 'Mars/Base' is unknown"))
        #expect(request.contains("Use an IANA name."))

        let row = PluginUpdateRow(
            profile: "forge", check: PluginCheck(name: "weather", needsFixing: "update_url mismatch"))
        let plugin = PluginUpdates.fixRequest(row, bot: "Forge")
        #expect(plugin.contains("weather"))
        #expect(plugin.contains("Forge"))
        #expect(plugin.contains("update_url mismatch"))
        #expect(plugin.hasSuffix(BotRestart.askForIt))
    }

    @Test func theDemoShowsOnePluginUpdateAndOneConfigProblem() {
        let model = AppModel.demo()
        #expect(model.checkup.plugins.rows.count == 1)
        #expect(model.checkup.config.count == 1)
        #expect(model.botName(profile: "forge") == "Forge")
        #expect(model.botName(profile: "ops") == "Ops")
    }
}
