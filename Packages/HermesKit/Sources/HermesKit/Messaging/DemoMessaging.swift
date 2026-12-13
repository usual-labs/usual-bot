#if DEBUG
    import Foundation

    /// The demo's messaging apps, answering Hermes's messaging and pairing routes without a gateway:
    /// Discord connected, Slack off, Telegram and WhatsApp ready to connect, Feishu in the catalog,
    /// and one person on Discord waiting. Telegram connects live, as on Hermes 1.0: Connecting…,
    /// then connected when `changed` (the demo's `platforms.changed`) fires.
    @MainActor
    final class DemoMessaging {
        /// Rereads the list, as `platforms.changed` does.
        var changed: (@MainActor () -> Void)?

        private var platforms: [String: JSONValue] = [
            "telegram": DemoMessaging.platform(
                "telegram", "Telegram", enabled: false, configured: false, state: "disabled"),
            "discord": DemoMessaging.platform(
                "discord", "Discord", enabled: true, configured: true, state: "connected"),
            "whatsapp": DemoMessaging.platform(
                "whatsapp", "WhatsApp", enabled: false, configured: false, state: "disabled"),
            "slack": DemoMessaging.platform("slack", "Slack", enabled: false, configured: true, state: "disabled"),
            "signal": DemoMessaging.platform("signal", "Signal", enabled: false, configured: false, state: "disabled"),
            "email": DemoMessaging.platform("email", "Email", enabled: false, configured: false, state: "disabled"),
        ]
        private var order = ["telegram", "discord", "whatsapp", "slack", "signal", "email"]
        private var catalog: [JSONValue] = [
            [
                "name": "feishu", "title": "Feishu / Lark", "badge": "official",
                "summary": "Chat with Hermes in Feishu or Lark.", "disclosure": "", "blocked": "",
                "blocked_reason": "", "install_command": "",
            ]
        ]
        private var pending: [JSONValue] = [
            [
                "platform": "discord", "request_id": "demo-request", "user_id": "482913377",
                "user_name": "Mira Jansen",
                "age_minutes": 6,
            ]
        ]
        private var approved: [JSONValue] = [
            ["platform": "discord", "user_id": "100200300", "user_name": "You", "approved_at": 1_764_000_000]
        ]
        /// Polls each setup has had: the other side answers on the second.
        private var polls: [String: Int] = [:]

        nonisolated private static func platform(
            _ id: String, _ name: String, enabled: Bool, configured: Bool, state: String
        ) -> JSONValue {
            [
                "id": .string(id), "name": .string(name), "enabled": .bool(enabled), "configured": .bool(configured),
                "gateway_running": true, "state": .string(state),
            ]
        }

        func answer(_ method: String, _ path: String, _ body: JSONValue?) throws -> JSONValue {
            let route = path.split(separator: "?").first.map(String.init) ?? path
            switch (method, route) {
            case ("GET", "/api/messaging/platforms"):
                return ["platforms": .array(order.compactMap { platforms[$0] }), "available": .array(catalog)]
            case ("GET", "/api/pairing"):
                return ["pending": .array(pending), "approved": .array(approved)]
            case ("POST", "/api/pairing/approve"):
                let id = body?["request_id"]?.stringValue
                guard let request = pending.first(where: { $0["request_id"]?.stringValue == id }) else {
                    throw GatewayError.http(status: 404, message: "Pairing request or code not found or expired.")
                }
                pending.removeAll { $0["request_id"]?.stringValue == id }
                approved.append([
                    "platform": request["platform"] ?? "discord", "user_id": request["user_id"] ?? "",
                    "user_name": request["user_name"] ?? "",
                ])
                return ["ok": true]
            case ("POST", "/api/pairing/revoke"):
                approved.removeAll { $0["user_id"] == body?["user_id"] && $0["platform"] == body?["platform"] }
                return ["ok": true]
            case ("PUT", "/api/messaging/platforms/telegram"):
                connect("telegram")
                return ["ok": true, "hot_served": true, "live": ["applied": true, "state": "connecting"]]
            case ("POST", "/api/messaging/catalog/feishu/install"):
                catalog = []
                platforms["feishu"] = Self.platform(
                    "feishu", "Feishu / Lark", enabled: true, configured: false, state: "not_configured")
                order.append("feishu")
                return ["ok": true, "plugin_name": "feishu", "platforms": ["feishu"], "warnings": []]
            case ("POST", "/api/messaging/telegram/onboarding/start"):
                polls["telegram"] = 0
                return [
                    "pairing_id": "demo-telegram", "deep_link": "https://t.me/newbot",
                    "qr_payload": "https://t.me/newbot", "expires_at": "2099-01-01T00:00:00Z",
                ]
            case ("GET", "/api/messaging/telegram/onboarding/demo-telegram"):
                polls["telegram", default: 0] += 1
                return polls["telegram", default: 0] < 2
                    ? ["status": "waiting"]
                    : ["status": "ready", "bot_username": "demo_hermes_bot", "owner_user_id": "100200300"]
            case ("POST", "/api/messaging/whatsapp/onboarding/start"):
                polls["whatsapp"] = 0
                return ["pairing_id": "demo-whatsapp", "status": "waiting", "qr_payload": "usual-bot-demo-whatsapp"]
            case ("GET", "/api/messaging/whatsapp/onboarding/demo-whatsapp"):
                polls["whatsapp", default: 0] += 1
                return polls["whatsapp", default: 0] < 3
                    ? ["status": "waiting", "qr_payload": "usual-bot-demo-whatsapp"]
                    : ["status": "connected", "account_name": "Work phone", "account_phone": "+31 6 1234 5678"]
            case ("POST", "/api/messaging/telegram/onboarding/demo-telegram/apply"):
                connect("telegram")
                return ["ok": true, "restart_started": true]
            case ("POST", "/api/messaging/whatsapp/onboarding/demo-whatsapp/apply"):
                connect("whatsapp")
                return ["ok": true, "restart_started": true]
            case ("DELETE", _):
                return ["ok": true]
            case ("POST", let other) where other.hasSuffix("/test"):
                let id = other.split(separator: "/").dropLast().last.map(String.init) ?? ""
                let name = platforms[id]?["name"]?.stringValue ?? id
                if platforms[id]?["state"] == "connected" {
                    return [
                        "ok": true, "state": "connected", "message": "Connected. 1 user paired.",
                        "auth_posture": "pairing",
                    ]
                }
                return [
                    "ok": false, "state": "disabled",
                    "message": .string("\(name) is disabled. Enable it, then restart the gateway."),
                ]
            default:
                throw GatewayError.http(status: 404, message: "Not Found")
            }
        }

        /// Connecting, then connected a moment later, as Hermes's own start goes.
        private func connect(_ id: String) {
            guard let name = platforms[id]?["name"]?.stringValue else { return }
            platforms[id] = Self.platform(id, name, enabled: true, configured: true, state: "connecting")
            Task { [weak self] in
                // sleep-ok: the adapter takes a moment to connect, so Connecting… shows.
                try? await Task.sleep(for: .seconds(2))
                guard let self else { return }
                self.platforms[id] = Self.platform(id, name, enabled: true, configured: true, state: "connected")
                self.changed?()
            }
        }
    }

    extension MessagingApps {
        /// The demo's: answered on this device (`DemoMessaging`), loaded at once.
        static func demo(defaults: UserDefaults) -> MessagingApps {
            let fake = DemoMessaging()
            // Each run starts with the request waiting, even if the last one denied it.
            defaults.removeObject(forKey: "messaging.denied.demo")
            let apps = MessagingApps(
                call: { method, path, body, _ in
                    // sleep-ok: a gateway takes a moment, so progress shows.
                    try await Task.sleep(for: .milliseconds(400))
                    return try fake.answer(method, path, body)
                },
                defaults: defaults, gatewayKey: { "demo" })
            fake.changed = { [weak apps] in
                guard let apps else { return }
                Task { await apps.refresh() }
            }
            Task {
                await apps.refresh()
                await apps.refreshPairing()
            }
            return apps
        }
    }
#endif
