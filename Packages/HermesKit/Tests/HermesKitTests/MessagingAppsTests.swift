import Foundation
import Testing

@testable import HermesKit

@MainActor
struct MessagingAppsTests {
    /// Answers each call from `replies` by "METHOD path", and keeps what was sent.
    @MainActor final class Fake {
        var replies: [String: JSONValue] = [:]
        var failures: [String: GatewayError] = [:]
        var sent: [(route: String, body: JSONValue?)] = []

        /// Holds the fake strongly: a test's last use of it can come before the calls it answers,
        /// and Swift may free it there. It holds no closure back, so nothing cycles.
        var call: MessagingCall {
            { method, path, body, _ in
                let route = "\(method) \(path)"
                self.sent.append((route, body))
                if let failure = self.failures[route] { throw failure }
                guard let reply = self.replies[route] else {
                    throw GatewayError.http(status: 404, message: "Not Found")
                }
                return reply
            }
        }
    }

    private func apps(_ fake: Fake, defaults: UserDefaults = Self.freshDefaults()) -> MessagingApps {
        MessagingApps(call: fake.call, defaults: defaults, gatewayKey: { "https://hermes.example.com" })
    }

    private static func freshDefaults() -> UserDefaults {
        let name = "MessagingAppsTests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    private static let request: JSONValue = [
        "platform": "telegram", "request_id": "r1", "user_id": "42", "user_name": "Mira", "age_minutes": 6,
    ]

    @Test func statusSaysConnectedOffOrWhyNot() {
        func status(_ state: String?, enabled: Bool = true, error: String? = nil) -> MessagingPlatform.Status {
            MessagingPlatform(id: "x", name: "X", enabled: enabled, configured: true, state: state, errorMessage: error)
                .status
        }
        #expect(status("connected") == .connected)
        #expect(status("disabled", enabled: false) == .off)
        #expect(status("pending_restart") == .starting("Starts when Hermes restarts."))
        #expect(status("fatal", error: "Bot token rejected\nTraceback…") == .failing("Bot token rejected"))
        #expect(status(nil, enabled: false) == .off)
    }

    @Test func aGatewayWithoutTheRoutesHidesThem() async {
        let messaging = apps(Fake())
        await messaging.refresh()
        await messaging.refreshPairing()
        #expect(messaging.phase == .unsupported)
        #expect(messaging.pairingPhase == .unsupported)
    }

    @Test func listsSetUpAppsApartFromTheRest() async {
        let fake = Fake()
        fake.replies["GET /api/messaging/platforms"] = [
            "platforms": [
                [
                    "id": "telegram", "name": "Telegram", "enabled": true, "configured": true, "gateway_running": true,
                    "state": "connected",
                ],
                [
                    "id": "discord", "name": "Discord", "enabled": false, "configured": true, "gateway_running": true,
                    "state": "disabled",
                ],
                [
                    "id": "slack", "name": "Slack", "enabled": false, "configured": false, "gateway_running": true,
                    "state": "disabled",
                ],
            ]
        ]
        let messaging = apps(fake)
        await messaging.refresh()
        #expect(messaging.phase == .ready)
        #expect(messaging.setUp.map(\.id) == ["telegram", "discord"])
        #expect(messaging.notSetUp.map(\.id) == ["slack"])
    }

    @Test func approvingSendsTheRequestIDNeverACode() async throws {
        let fake = Fake()
        fake.replies["GET /api/pairing"] = ["pending": [Self.request], "approved": []]
        fake.replies["POST /api/pairing/approve"] = ["ok": true]
        let messaging = apps(fake)
        await messaging.refreshPairing()
        let request = try #require(messaging.requests.first)
        #expect(request.displayName == "Mira")
        fake.replies["GET /api/pairing"] = [
            "pending": [], "approved": [["platform": "telegram", "user_id": "42", "user_name": "Mira"]],
        ]
        await messaging.approve(request)
        #expect(fake.sent.contains { $0.route == "POST /api/pairing/approve" && $0.body?["request_id"] == "r1" })
        #expect(messaging.requests.isEmpty)
        #expect(messaging.paired.map(\.userId) == ["42"])
    }

    @Test func denyHidesARequestUntilHermesForgetsIt() async {
        let defaults = Self.freshDefaults()
        let fake = Fake()
        fake.replies["GET /api/pairing"] = ["pending": [Self.request], "approved": []]
        let messaging = apps(fake, defaults: defaults)
        await messaging.refreshPairing()
        if let request = messaging.requests.first { messaging.deny(request) }
        #expect(messaging.requests.isEmpty)
        // Hermes has no deny: the request stays listed there, and stays hidden here.
        let again = apps(fake, defaults: defaults)
        await again.refreshPairing()
        #expect(again.requests.isEmpty)
        // Once Hermes drops it, a new request with the same ID would show.
        fake.replies["GET /api/pairing"] = ["pending": [], "approved": []]
        await again.refreshPairing()
        fake.replies["GET /api/pairing"] = ["pending": [Self.request], "approved": []]
        await again.refreshPairing()
        #expect(again.requests.count == 1)
    }

    @Test func testSaysWhenNobodyCanReachIt() async throws {
        let fake = Fake()
        fake.replies["POST /api/messaging/platforms/telegram/test"] = [
            "ok": true, "state": "connected", "message": "Telegram is connected, but no users are authorized yet.",
            "auth_posture": "deny_all",
        ]
        let messaging = apps(fake)
        let telegram = MessagingPlatform(
            id: "telegram", name: "Telegram", enabled: true, configured: true, state: "connected")
        await messaging.test(telegram)
        #expect(messaging.checks["telegram"] == .warning("Telegram is connected, but no users are authorized yet."))
    }

    @Test func aTokenThatFailsIsNeverShown() async {
        let fake = Fake()
        fake.failures["PUT /api/messaging/platforms/telegram"] = .http(status: 400, message: "Bad token 123:SECRET")
        let messaging = apps(fake)
        let outcome = await messaging.connectTelegram(token: "123:SECRET", userIDs: ["42"])
        #expect(outcome == nil)
        #expect(messaging.problem?.contains("123:SECRET") == false)
        #expect(fake.sent.first?.body?["env"]?["TELEGRAM_BOT_TOKEN"] == "123:SECRET")
    }

    @Test func telegramSetupWaitsForTheBotThenConnects() async throws {
        let fake = Fake()
        fake.replies["POST /api/messaging/telegram/onboarding/start"] = [
            "pairing_id": "p1", "deep_link": "https://t.me/newbot/x", "qr_payload": "https://t.me/newbot/x",
            "expires_at": "2099-01-01T00:00:00Z",
        ]
        fake.replies["GET /api/messaging/telegram/onboarding/p1"] = ["status": "waiting", "expires_at": "x"]
        fake.replies["POST /api/messaging/telegram/onboarding/p1/apply"] = ["ok": true, "restart_started": true]
        let setup = MessagingSetup(platform: .telegram, call: fake.call, pollInterval: .zero)
        await setup.start()
        #expect(setup.step == .waiting(code: "https://t.me/newbot/x", link: URL(string: "https://t.me/newbot/x")))
        fake.replies["GET /api/messaging/telegram/onboarding/p1"] = [
            "status": "ready", "bot_username": "hermes_bot", "owner_user_id": "42",
        ]
        try await waitUntilOnMain { setup.step == .linked(name: "@hermes_bot", ownerID: "42") }
        await setup.connect(allowedUserIDs: ["42"])
        #expect(setup.step == .done(.restarting))
        let apply = fake.sent.last { $0.route == "POST /api/messaging/telegram/onboarding/p1/apply" }
        #expect(apply?.body?["allowed_user_ids"] == ["42"])
    }

    @Test func whatsAppSetupSaysWhyItStopped() async throws {
        let fake = Fake()
        fake.replies["POST /api/messaging/whatsapp/onboarding/start"] = [
            "pairing_id": "w1", "status": "waiting", "qr_payload": "code-1",
        ]
        fake.replies["GET /api/messaging/whatsapp/onboarding/w1"] = ["status": "error", "error": "Session refused."]
        let setup = MessagingSetup(platform: .whatsapp, number: .own, call: fake.call, pollInterval: .zero)
        await setup.start()
        #expect(fake.sent.first?.body?["mode"] == "self-chat")
        try await waitUntilOnMain { setup.step == .failed("Session refused.") }
    }

    @Test func theDemoHasDiscordOnSlackOffAndSomeoneWaiting() async throws {
        let model = AppModel.demo()
        let messaging = model.messaging
        try await waitUntilOnMain { messaging.phase == .ready && messaging.pairingPhase == .ready }
        #expect(messaging.platform("discord")?.status == .connected)
        #expect(messaging.platform("slack")?.status == .off)
        #expect(messaging.platform("telegram")?.isSetUp == false)
        #expect(messaging.requests.map(\.platform) == ["discord"])
    }
}
