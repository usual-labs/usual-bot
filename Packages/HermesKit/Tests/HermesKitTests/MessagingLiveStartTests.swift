import Foundation
import Testing

@testable import HermesKit

/// Hermes 0.23.6 and 1.0 start a messaging app without a restart when they can; their onboarding
/// routes still restart, and an older Hermes starts it only at its next restart.
@MainActor
struct MessagingLiveStartTests {
    typealias Fake = MessagingAppsTests.Fake

    private func apps(_ fake: Fake) -> MessagingApps {
        let name = "MessagingLiveStartTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        return MessagingApps(call: fake.call, defaults: defaults, gatewayKey: { "https://hermes.example.com" })
    }

    private static func telegram(_ state: String?, error: String? = nil) -> JSONValue {
        [
            "platforms": [
                [
                    "id": "telegram", "name": "Telegram", "enabled": true, "configured": true,
                    "gateway_running": true, "state": state.map(JSONValue.string) ?? .null,
                    "error_message": error.map(JSONValue.string) ?? .null,
                ]
            ]
        ]
    }

    @Test func aSaveAsksForARestartOnlyWhenHermesSaysSo() {
        // An older Hermes answers nothing about a live start.
        #expect(MessagingRestart(saved: ["ok": true]) == .needsRestart(nil))
        #expect(
            MessagingRestart(saved: ["ok": true, "hot_served": false, "live": ["applied": false]])
                == .needsRestart(nil))
        #expect(
            MessagingRestart(saved: [
                "ok": true, "live": ["applied": false, "state": "unavailable", "detail": "No adapter\nTraceback"],
            ]) == .needsRestart("No adapter"))
        #expect(MessagingRestart(saved: ["ok": true, "live": ["applied": true, "state": "connected"]]) == .applied)
        let starting: JSONValue = ["ok": true, "live": ["applied": true, "state": "connecting"]]
        #expect(MessagingRestart(saved: starting) == .connecting)
        #expect(MessagingRestart(saved: ["ok": true, "hot_served": true]) == .connecting)
    }

    @Test func onboardingStillRestartsHermes() {
        #expect(MessagingRestart(["ok": true, "needs_restart": false, "restart_started": true]) == .restarting)
        // Bots were answering, so Hermes wouldn't restart.
        let busy: JSONValue = [
            "ok": true, "needs_restart": true, "restart_started": false, "restart_busy": true,
            "restart_error": "2 sessions are running.\nUse interrupt=true.",
        ]
        #expect(MessagingRestart(busy) == .needsRestart("2 sessions are running."))
    }

    @Test func aLiveStartShowsConnectingUntilHermesSaysItsUp() async throws {
        let fake = Fake()
        fake.replies["PUT /api/messaging/platforms/telegram"] = [
            "ok": true, "hot_served": true, "live": ["applied": true, "state": "connecting"],
        ]
        // Before the adapter reports, a running Hermes lists it as waiting for a restart.
        fake.replies["GET /api/messaging/platforms"] = Self.telegram("pending_restart")
        let messaging = apps(fake)
        let outcome = await messaging.connectTelegram(token: "123:SECRET", userIDs: ["42"])
        #expect(outcome == .connecting)
        let listed = try #require(messaging.platform("telegram"))
        #expect(messaging.status(of: listed) == .starting("Connecting…"))
        // `platforms.changed`: the adapter connected.
        fake.replies["GET /api/messaging/platforms"] = Self.telegram("connected")
        await messaging.refresh()
        let connected = try #require(messaging.platform("telegram"))
        #expect(messaging.status(of: connected) == .connected)
        #expect(messaging.startingLive.isEmpty)
    }

    @Test func aLiveStartThatFailsSaysHermessReason() async throws {
        let fake = Fake()
        fake.replies["PUT /api/messaging/platforms/telegram"] = ["ok": true, "live": ["applied": true]]
        fake.replies["GET /api/messaging/platforms"] = Self.telegram(nil)
        let messaging = apps(fake)
        _ = await messaging.connectTelegram(token: "123:SECRET", userIDs: ["42"])
        #expect(messaging.startingLive == ["telegram"])
        fake.replies["GET /api/messaging/platforms"] = Self.telegram("fatal", error: "Unauthorized: bot token rejected")
        await messaging.refresh()
        let failed = try #require(messaging.platform("telegram"))
        #expect(messaging.status(of: failed) == .failing("Unauthorized: bot token rejected"))
    }

    @Test func aSaveHermesCantStartLiveWaitsForARestart() async throws {
        let fake = Fake()
        fake.replies["PUT /api/messaging/platforms/telegram"] = ["ok": true]
        fake.replies["GET /api/messaging/platforms"] = Self.telegram("pending_restart")
        let messaging = apps(fake)
        let outcome = await messaging.connectTelegram(token: "123:SECRET", userIDs: ["42"])
        #expect(outcome == .needsRestart(nil))
        #expect(messaging.startingLive.isEmpty)
        let listed = try #require(messaging.platform("telegram"))
        #expect(messaging.status(of: listed) == .starting("Starts when Hermes restarts."))
    }

    @Test func catalogAppsListAndInstall() async throws {
        let fake = Fake()
        var listing = Self.telegram("connected")
        if case .object(var object) = listing {
            object["available"] = [
                [
                    "name": "feishu", "title": "Feishu / Lark", "badge": "official", "summary": "Chat in Feishu.",
                    "disclosure": "", "blocked": "", "blocked_reason": "",
                    "install_command": "hermes plugins install feishu",
                ],
                [
                    "name": "weixin", "title": "Weixin", "badge": "official", "summary": "", "disclosure": "",
                    "blocked": "lazy_installs_off", "blocked_reason": "Installs are off.", "install_command": "",
                ],
            ]
            listing = .object(object)
        }
        fake.replies["GET /api/messaging/platforms"] = listing
        fake.replies["POST /api/messaging/catalog/feishu/install"] = [
            "ok": true, "plugin_name": "feishu", "platforms": ["feishu"], "warnings": [],
        ]
        let messaging = apps(fake)
        await messaging.refresh()
        #expect(messaging.catalog.map(\.id) == ["feishu", "weixin"])
        #expect(messaging.catalog.map(\.canInstall) == [true, false])
        let feishu = try #require(messaging.catalog.first)
        await messaging.install(feishu)
        #expect(messaging.problem == nil)
        #expect(messaging.installing == nil)
        #expect(fake.sent.contains { $0.route == "POST /api/messaging/catalog/feishu/install" })
        #expect(fake.sent.last?.route == "GET /api/messaging/platforms")
    }

    @Test func aCatalogInstallHermesRefusesSaysWhy() async {
        let fake = Fake()
        fake.replies["POST /api/messaging/catalog/feishu/install"] = [
            "ok": false, "error": "Feishu is not a catalog platform this home can add.", "install_command": "",
        ]
        let messaging = apps(fake)
        await messaging.install(MessagingCatalogApp(name: "feishu", title: "Feishu"))
        #expect(messaging.problem == "Couldn't add Feishu: Feishu is not a catalog platform this home can add.")
    }

    @Test func aHermesWithoutTheCatalogListsNone() async {
        let fake = Fake()
        fake.replies["GET /api/messaging/platforms"] = Self.telegram("connected")
        let messaging = apps(fake)
        await messaging.refresh()
        #expect(messaging.phase == .ready)
        #expect(messaging.catalog.isEmpty)
    }

    @Test func theDemoConnectsTelegramLive() async throws {
        let model = AppModel.demo()
        let messaging = model.messaging
        try await waitUntilOnMain { messaging.phase == .ready }
        #expect(messaging.notSetUp.contains { $0.id == "telegram" })
        #expect(messaging.catalog.map(\.id) == ["feishu"])
        let outcome = await messaging.connectTelegram(token: "123:DEMO", userIDs: ["42"])
        #expect(outcome == .connecting)
        let telegram = try #require(messaging.platform("telegram"))
        #expect(messaging.status(of: telegram) == .starting("Connecting…"))
    }
}
