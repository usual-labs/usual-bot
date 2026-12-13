import Foundation

/// How much a Bot Chat or a room notifies you. The `usual-bot` plugin keeps it on the gateway
/// (0.17.0 and later), so every device hears the same; with an older plugin, or none, this device
/// keeps it for itself (`PushSettings.alertsOnGateway`).
///
/// Muting is separate from snoozing a chat in the sidebar: snooze hides the chat for a while, mute
/// silences its notifications and leaves it where it is.
public struct ChatAlerts: Equatable, Sendable, Codable {
    public enum Level: String, Equatable, Sendable, Codable, CaseIterable {
        /// Replies, messages, and everything below.
        case all
        /// Approvals, questions, sign-ins and secrets, and a run that failed.
        case needsYou = "needs_you"
        case nothing = "none"
    }

    /// How long a mute lasts, as the menus offer it.
    public enum MuteLength: CaseIterable, Sendable {
        case hour, tomorrowMorning, untilTurnedOn

        /// When a mute started at `now` ends; `nil` for one that lasts until it's turned off.
        /// Tomorrow morning is 8:00 the next day, or today's 8:00 when it's still night.
        public func end(from now: Date, calendar: Calendar = .current) -> Date? {
            switch self {
            case .hour:
                return now.addingTimeInterval(3600)
            case .tomorrowMorning:
                let today = calendar.startOfDay(for: now)
                let hour = calendar.component(.hour, from: now)
                let day: Date? =
                    hour < ChatAlerts.nightEnds ? today : calendar.date(byAdding: .day, value: 1, to: today)
                return day.flatMap { calendar.date(bySettingHour: ChatAlerts.morning, minute: 0, second: 0, of: $0) }
            case .untilTurnedOn:
                return nil
            }
        }
    }

    public var level: Level
    /// Muted: nothing notifies until `until`, or until turned back on when that's `nil`.
    public var muted: Bool
    public var until: Date?

    public init(level: Level = .all, muted: Bool = false, until: Date? = nil) {
        self.level = level
        self.muted = muted
        self.until = until
    }

    /// Everything notifies, as for a chat nobody set.
    public static let all = ChatAlerts()

    /// The hour "tomorrow morning" ends at, and the hour before which it's still last night.
    static let morning = 8
    static let nightEnds = 5

    public func isMuted(at now: Date = .now) -> Bool {
        muted && (until.map { now < $0 } ?? true)
    }

    /// Whether a notification of this kind gets through. `needsYou` is a prompt waiting for an
    /// answer or a run that failed; everything else is a message.
    public func allows(needsYou: Bool, at now: Date = .now) -> Bool {
        if isMuted(at: now) { return false }
        switch level {
        case .all: return true
        case .needsYou: return needsYou
        case .nothing: return false
        }
    }

    /// Something stops some of its notifications now: the sidebar's mark.
    public func isQuiet(at now: Date = .now) -> Bool {
        isMuted(at: now) || level != .all
    }

    /// An expired mute is no mute: what the gateway is sent and what's compared.
    public func settled(at now: Date = .now) -> ChatAlerts {
        isMuted(at: now) ? self : ChatAlerts(level: level)
    }

    /// What the profile and the menus say about it, or `nil` when everything notifies.
    public func summary(at now: Date = .now, calendar: Calendar = .current) -> String? {
        if isMuted(at: now) {
            guard let until else { return String(localized: "Muted until you turn it back on") }
            let minutes = Int((until.timeIntervalSince(now) / 60).rounded(.up))
            if minutes <= 1 { return String(localized: "Muted for 1 more minute") }
            if minutes <= 90 { return String(localized: "Muted for \(minutes) more minutes") }
            let time = until.formatted(date: .omitted, time: .shortened)
            if calendar.isDate(until, inSameDayAs: now) { return String(localized: "Muted until \(time)") }
            if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now),
                calendar.isDate(until, inSameDayAs: tomorrow)
            {
                return String(localized: "Muted until tomorrow, \(time)")
            }
            return String(localized: "Muted until \(until.formatted(date: .abbreviated, time: .shortened))")
        }
        switch level {
        case .all: return nil
        case .needsYou: return String(localized: "Notifies only when it needs you")
        case .nothing: return String(localized: "Notifications off")
        }
    }

    // The plugin's JSON: `{"level", "muted", "until"}`, with `until` in seconds since 1970.
    private enum CodingKeys: String, CodingKey { case level, muted, until }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        // A level a newer plugin adds reads as All here, rather than failing the whole list.
        level = (try? values.decodeIfPresent(Level.self, forKey: .level)) ?? .all
        muted = (try? values.decodeIfPresent(Bool.self, forKey: .muted)) ?? false
        until = (try? values.decodeIfPresent(Double.self, forKey: .until)).flatMap { $0 }
            .map(Date.init(timeIntervalSince1970:))
    }

    public func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(level, forKey: .level)
        try values.encode(muted, forKey: .muted)
        if let until { try values.encode(until.timeIntervalSince1970, forKey: .until) }
    }
}

extension ChatAlerts.Level {
    public var title: String {
        switch self {
        case .all: String(localized: "All")
        case .needsYou: String(localized: "Only When It Needs Me")
        case .nothing: String(localized: "Nothing")
        }
    }

    /// What it lets through, under the picker.
    public var explanation: String {
        switch self {
        case .all: String(localized: "Every reply and message, and whenever it needs you.")
        case .needsYou:
            String(localized: "Approvals, questions, sign-ins and secrets it asks for, and a run that failed.")
        case .nothing: String(localized: "No notifications. The chat still shows what's new.")
        }
    }
}

extension ChatAlerts.MuteLength {
    public var title: String {
        switch self {
        case .hour: String(localized: "For 1 Hour")
        case .tomorrowMorning: String(localized: "Until Tomorrow Morning")
        case .untilTurnedOn: String(localized: "Until I Turn It Back On")
        }
    }
}

/// What this device keeps for itself, by gateway: the rules for each chat, and whether they're the
/// gateway's (kept so a device offline shows what the gateway has) or this device's own. The
/// notification extension reads the device's own from the push keychain group (`AlertRules`), as
/// it has no App Group.
struct LocalChatAlerts {
    let defaults: UserDefaults

    private struct Saved: Codable {
        var onGateway: Bool
        var chats: [String: ChatAlerts]
    }

    private static func key(_ gateway: String) -> String { "chatAlerts.\(gateway)" }

    func load(_ gateway: String) -> (onGateway: Bool, chats: [String: ChatAlerts])? {
        guard let data = defaults.data(forKey: Self.key(gateway)),
            let saved = try? JSONDecoder().decode(Saved.self, from: data)
        else { return nil }
        return (saved.onGateway, saved.chats)
    }

    func save(_ gateway: String, onGateway: Bool, chats: [String: ChatAlerts]) {
        guard let data = try? JSONEncoder().encode(Saved(onGateway: onGateway, chats: chats)) else { return }
        defaults.set(data, forKey: Self.key(gateway))
    }

    func remove(_ gateway: String) {
        defaults.removeObject(forKey: Self.key(gateway))
    }
}

/// This device's own rules for the notification extension, by gateway ID, in the keychain group it
/// shares with the app (`UsualPushKeychainGroup`). Only rules the gateway doesn't keep go here: a
/// gateway that keeps them already left out what they silence, and a copy here could go stale when
/// another device changes them.
enum AlertRules {
    private static var query: [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Usual Bot push relay",
            kSecAttrAccount as String: "alerts",
            kSecUseDataProtectionKeychain as String: true,
        ]
        if let group = Bundle.main.object(forInfoDictionaryKey: "UsualPushKeychainGroup") as? String,
            !group.isEmpty, !group.hasPrefix(".")
        {
            query[kSecAttrAccessGroup as String] = group
        }
        return query
    }

    /// Puts `chats` in as `gateway`'s, or takes that gateway's out when empty.
    static func save(_ chats: [String: ChatAlerts], for gateway: String) {
        // Only builds with push have an extension to read it; tests and others leave the keychain alone.
        guard (Bundle.main.object(forInfoDictionaryKey: "UsualPushRelayURL") as? String)?.isEmpty == false else {
            return
        }
        var all = load()
        all[gateway] = chats.isEmpty ? nil : chats
        guard let data = try? JSONEncoder().encode(all) else { return }
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var item = query
            item[kSecValueData as String] = data
            item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(item as CFDictionary, nil)
        }
    }

    private static func load() -> [String: [String: ChatAlerts]] {
        var read = query
        read[kSecReturnData as String] = true
        read[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(read as CFDictionary, &result) == errSecSuccess, let data = result as? Data else {
            return [:]
        }
        return (try? JSONDecoder().decode([String: [String: ChatAlerts]].self, from: data)) ?? [:]
    }
}
