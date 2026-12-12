import Foundation

/// Notification levels and mutes, for each Bot Chat and room (`ChatAlerts`).
///
/// The `usual-bot` plugin keeps them on the gateway from 0.17.0, and skips the pushes they turn
/// off for every device. With an older plugin, or none, this device keeps them for itself: its own
/// alerts and the in-app banner leave out what they silence, and its notification extension
/// delivers the rest of what the gateway pushes quietly, as it can't drop a push without Apple's
/// filtering entitlement.
extension PushSettings {
    /// Where an entry's chat sits beside its rules in the plugin's list.
    struct AlertEntry: Decodable, Sendable {
        let chat: String
        let alerts: ChatAlerts

        private enum CodingKeys: String, CodingKey { case chat }

        init(from decoder: Decoder) throws {
            chat = try decoder.container(keyedBy: CodingKeys.self).decode(String.self, forKey: .chat)
            alerts = try ChatAlerts(from: decoder)
        }
    }

    public func alerts(for chat: Contact.ID) -> ChatAlerts {
        _ = alertsClock
        return alerts[chat]?.settled() ?? .all
    }

    /// Whether a notification from this chat gets through on this device now. `needsYou` is a
    /// prompt waiting on you or a run that failed.
    public func allows(_ chat: Contact.ID, needsYou: Bool) -> Bool {
        _ = alertsClock
        return alerts[chat]?.allows(needsYou: needsYou) ?? true
    }

    /// Something stops some of this chat's notifications: the sidebar's muted mark.
    public func isQuiet(_ chat: Contact.ID) -> Bool {
        _ = alertsClock
        return alerts[chat]?.isQuiet() ?? false
    }

    /// Why the level and mute apply to this device alone, or `nil` when every device shares them.
    public var alertsHereOnly: String? {
        if alertsOnGateway { return nil }
        if phase == .notInstalled {
            return String(
                localized:
                    "This applies to this device only. Install the Usual Bot plugin on your gateway to keep it the same on every device."
            )
        }
        if phase == .ready, isActive {
            return String(
                localized:
                    "This applies to this device only: your gateway's Usual Bot plugin is older. Update it to keep it the same on every device. Until then, what the gateway still sends here arrives quietly, without a sound or banner."
            )
        }
        return String(
            localized:
                "This applies to this device only. Update the Usual Bot plugin on your gateway to keep it the same on every device."
        )
    }

    /// Sets a chat's level, keeping its mute.
    public func setLevel(_ level: ChatAlerts.Level, for chat: Contact.ID) async throws {
        var next = alerts(for: chat)
        next.level = level
        try await setAlerts(next, for: chat)
    }

    /// Mutes a chat for `length`, or unmutes it with `nil`, keeping its level.
    public func mute(_ chat: Contact.ID, for length: ChatAlerts.MuteLength?, now: Date = .now) async throws {
        var next = alerts(for: chat)
        next.muted = length != nil
        next.until = length?.end(from: now)
        try await setAlerts(next, for: chat)
    }

    /// Saves a chat's rules where they're kept: on the gateway, for every device, or else here.
    /// Not before the gateway has said which.
    public func setAlerts(_ rules: ChatAlerts, for chat: Contact.ID) async throws {
        guard alertsSettled || isDemo else { throw AlertsError.unsettled }
        let rules = rules.settled()
        if alertsOnGateway, !isDemo {
            guard let auth = auth() else { throw GatewayError.disconnected }
            let id = chat.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/"])) ?? chat
            let saved = try await auth.json(ChatAlerts.self, path: "\(path)/alerts/\(id)", method: "PUT", body: rules)
            var next = alerts
            next[chat] = saved == .all ? nil : saved
            showAlerts(next, onGateway: true)
        } else {
            var next = alerts
            next[chat] = rules == .all ? nil : rules
            showAlerts(next, onGateway: alertsOnGateway)
        }
    }

    /// What the gateway answered: its rules, or `nil` from a plugin that doesn't keep them (or no
    /// plugin), which leaves this device with its own.
    func heard(alerts entries: [AlertEntry]?) {
        alertsSettled = true
        if let entries {
            let chats = Dictionary(entries.map { ($0.chat, $0.alerts) }, uniquingKeysWith: { _, last in last })
            showAlerts(chats.filter { $0.value.settled() != .all }, onGateway: true)
        } else if alertsOnGateway {
            // The plugin went back to an older one: start from this device's own again.
            showAlerts([:], onGateway: false)
        } else {
            showAlerts(alerts, onGateway: false)
        }
    }

    /// This gateway's rules as this device last saw them, before the gateway answers. Once per
    /// gateway: later refreshes keep what's in memory.
    func loadAlertsIfNeeded() {
        guard !isDemo, let id = gateway()?.id, loadedAlertsFor != id else { return }
        loadedAlertsFor = id
        if let saved = localAlerts.load(id) {
            alerts = saved.chats
            alertsOnGateway = saved.onGateway
        } else {
            alerts = [:]
            alertsOnGateway = false
        }
        scheduleAlertExpiry()
    }

    func showAlerts(_ chats: [Contact.ID: ChatAlerts], onGateway: Bool) {
        alerts = chats
        alertsOnGateway = onGateway
        scheduleAlertExpiry()
        guard !isDemo, let id = gateway()?.id else { return }
        loadedAlertsFor = id
        localAlerts.save(id, onGateway: onGateway, chats: chats)
        // The extension needs only what the gateway doesn't already leave out.
        AlertRules.save(onGateway ? [:] : chats, for: id)
    }

    func clearAlerts() {
        alertExpiry?.cancel()
        alertExpiry = nil
        alerts = [:]
        alertsOnGateway = false
        alertsSettled = false
        loadedAlertsFor = nil
    }

    public enum AlertsError: LocalizedError {
        case unsettled

        public var errorDescription: String? {
            String(localized: "Connect to your gateway to change this.")
        }
    }

    /// The gateway is gone from this device: its rules go with it.
    func forgetAlerts(of gateway: String) {
        localAlerts.remove(gateway)
        AlertRules.save([:], for: gateway)
    }

    /// Wakes when the next mute ends, so the sidebar's mark and the profile's line go with it.
    func scheduleAlertExpiry() {
        alertExpiry?.cancel()
        let now = Date()
        guard let next = alerts.values.compactMap({ $0.isMuted(at: now) ? $0.until : nil }).min() else {
            alertExpiry = nil
            return
        }
        alertExpiry = Task { [weak self] in
            // sleep-ok: waits for a mute to end, not for work to finish.
            try? await Task.sleep(for: .seconds(max(1, next.timeIntervalSinceNow + 0.5)))
            guard !Task.isCancelled, let self else { return }
            alertsClock = Date()
            scheduleAlertExpiry()
        }
    }
}
