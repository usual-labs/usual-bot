import CryptoKit
import Foundation
import Intents
import Security
import UserNotifications
import os

#if canImport(UIKit)
    import UIKit
#elseif canImport(AppKit)
    import AppKit
#endif

/// Opens what the gateway sealed for this device, so the banner names the Bot and says what it
/// said. Usual's relay and Apple carry only the sealed text and a generic title, which is what
/// shows if this can't open it.
final class NotificationService: UNNotificationServiceExtension {
    /// The app's `Trace` lines (`subsystem:UsualBot category:perf`), which this extension can't link.
    private static let log = Logger(subsystem: "UsualBot", category: "perf")
    /// The handler, once: donate has no timeout of its own, so expiry delivers today's look.
    private let once = OnceDelivery()

    override func didReceive(
        _ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        once.start(fallback: request.content, handler: contentHandler)
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else {
            return once.deliver(request.content)
        }
        let sealed = content.userInfo["s"] as? String
        let opened = sealed.flatMap(Sealed.open)
        Self.trace(opened, sealed: sealed != nil)
        if let opened {
            // For the app's own lines when it shows or opens it.
            if let sentAt = opened.sentAt { content.userInfo["sent_at"] = sentAt }
            content.title = opened.title
            content.subtitle = opened.subtitle ?? ""
            content.body = opened.body
            if let chat = opened.chat {
                // What the app reads to open the chat on a tap, and to clear it once you've seen it.
                // Each gateway has a `default`, so the thread names the gateway too (as
                // `NotificationThread` spells it).
                content.threadIdentifier = opened.gateway.map { "\($0)/\(chat)" } ?? chat
                content.userInfo["contact"] = chat
            }
            if let gateway = opened.gateway {
                content.userInfo["gateway"] = gateway
                // With two gateways, the banner says which one; the app keeps their names here.
                let names = GatewayNames.load()
                if names.count > 1, let name = names[gateway] {
                    content.subtitle = [name, content.subtitle].filter { !$0.isEmpty }.joined(separator: " · ")
                }
            }
            // What the app looks for to take it down once the prompt is answered elsewhere or times
            // out (`AgentNotifications.withdraw`).
            if let prompt = opened.prompt { content.userInfo["prompt"] = prompt }
            if opened.sound == false { content.sound = nil }
            // A chat's level or mute this device keeps for itself, as the gateway's plugin is too
            // old to: Apple lets an extension drop a push only with its filtering entitlement, so
            // it goes to Notification Center without a sound, banner or badge.
            let silenced = opened.chat.map { Silenced.check(opened.kind, chat: $0, gateway: opened.gateway) } ?? false
            if silenced {
                content.sound = nil
                content.interruptionLevel = .passive
                content.relevanceScore = 0
            }
            // What a Bot says before its reply isn't unread on its own: the app counts the turn once.
            if !silenced, opened.kind == "message", opened.interim != true, let count = Badge.added() {
                content.badge = NSNumber(value: count)
            }
            once.setFallback(content)
            let choices = Answers.offer(on: content, opened)
            let threads = opened.read.map { read in
                Set(read.map { chat in opened.gateway.map { "\($0)/\(chat)" } ?? chat })
            }
            return Communication.apply(to: content, opened: opened) { [once] shown in
                let finished = Finished(content: shown, handler: { once.deliver($0) })
                Answers.register(choices) {
                    guard let threads, !threads.isEmpty else { return finished.handler(finished.content) }
                    TakeDown.read(threads, then: finished)
                }
            }
        }
        once.deliver(content)
    }

    override func serviceExtensionTimeWillExpire() {
        once.deliverFallback()
    }

    /// `notification.received`, with how long since the gateway sent it (plugin 0.14.0 and later)
    /// and the chat as the app's `Trace.tag` gives it.
    private static func trace(_ opened: Sealed?, sealed: Bool) {
        guard let opened else {
            let line = sealed ? "notification.received opened=false" : "notification.received sealed=false"
            log.notice("\(line, privacy: .public)")
            return
        }
        var fields = ["notification.received", "kind=\(opened.kind ?? "message")"]
        if let chat = opened.chat {
            let tag = SHA256.hash(data: Data(chat.utf8)).prefix(4).map { String(format: "%02x", $0) }.joined()
            fields.append("chat=\(tag)")
        }
        if let sentAt = opened.sentAt {
            fields.append("since_sent_ms=\(Int((Date().timeIntervalSince1970 - sentAt) * 1000))")
        }
        if opened.interim == true { fields.append("interim=true") }
        if let read = opened.read, !read.isEmpty { fields.append("clears=\(read.count)") }
        let line = fields.joined(separator: " ")
        log.notice("\(line, privacy: .public)")
    }
}

/// Chats you read on another device since this one was last notified. The gateway's silent push
/// should already have taken their notifications down, but iOS rations those and drops them for an
/// app swiped away, so each notification carries them again and this extension finishes the job.
private enum TakeDown {
    static func read(_ threads: Set<String>, then finished: Finished) {
        UNUserNotificationCenter.current().getDeliveredNotifications { delivered in
            let ids = delivered.filter { threads.contains($0.request.content.threadIdentifier) }
                .map(\.request.identifier)
            if !ids.isEmpty { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ids) }
            finished.handler(finished.content)
        }
    }
}

/// What `Integrations/usual-bot` seals: JSON under AES-GCM, as nonce, then ciphertext and tag.
private struct Sealed: Decodable {
    let title: String
    let subtitle: String?
    let body: String
    let chat: String?
    let sound: Bool?
    /// `message`, `needs_you` or `test`.
    let kind: String?
    /// Which of this device's gateways sent it (plugin 0.5.0 and later).
    let gateway: String?
    /// Chats read on another device whose notifications should go first (plugin 0.9.0 and later).
    let read: [String]?
    /// What a Bot said on the way to its reply (plugin 0.12.0 and later).
    let interim: Bool?
    /// When the gateway sent it, in seconds since 1970 (plugin 0.14.0 and later).
    let sentAt: Double?
    /// The prompt a "needs you" notification is about, so it can go once that's settled (plugin
    /// 0.16.0 and later).
    let prompt: String?
    /// What the notification can answer about `prompt`, without opening the app (plugin 0.18.0
    /// and later).
    let ask: Ask?
    /// The Bot that spoke in a room, as its profile ID (plugin 0.23.0 and later, previews on).
    let speaker: String?
    /// That Bot's name, as the room would show it.
    let speakerName: String?

    struct Ask: Decodable {
        /// `approval` or `question`.
        let kind: String
        /// Whether an approval offers "once".
        let allowsOnce: Bool?
        /// A question's choices, when they fit as buttons and previews are on.
        let choices: [String]?
    }

    static func open(_ text: String) -> Sealed? {
        guard let key = sealKey(), let data = Data(base64Encoded: text),
            let box = try? AES.GCM.SealedBox(combined: data),
            let plain = try? AES.GCM.open(box, using: SymmetricKey(data: key))
        else { return nil }
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try? decoder.decode(Sealed.self, from: plain)
    }

    /// The key the app made when it signed up for push (`PushRelay`), in the keychain group both share.
    private static func sealKey() -> Data? {
        struct Registration: Decodable { let sealKey: Data }
        guard let group = Bundle.main.object(forInfoDictionaryKey: "UsualPushKeychainGroup") as? String else {
            return nil
        }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Usual Bot push relay",
            kSecAttrAccount as String: "device",
            kSecAttrAccessGroup as String: group,
            kSecUseDataProtectionKeychain as String: true,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else {
            return nil
        }
        return (try? JSONDecoder().decode(Registration.self, from: data))?.sealKey
    }
}

/// Each gateway's name by its ID, as the app saves them (`GatewayNames` in HermesKit).
private enum GatewayNames {
    static func load() -> [String: String] {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "UsualPushKeychainGroup") as? String else {
            return [:]
        }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Usual Bot push relay",
            kSecAttrAccount as String: "gateways",
            kSecAttrAccessGroup as String: group,
            kSecUseDataProtectionKeychain as String: true,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else {
            return [:]
        }
        return (try? JSONDecoder().decode([String: String].self, from: data)) ?? [:]
    }
}

/// A chat's notification level and mute, as this device keeps them while its gateway's plugin can't
/// (`AlertRules` and `ChatAlerts` in HermesKit). Kept in step with them by hand: this extension
/// doesn't link HermesKit.
private enum Silenced {
    private struct Rules: Decodable {
        let level: String?
        let muted: Bool?
        let until: Double?
    }

    static func check(_ kind: String?, chat: String, gateway: String?) -> Bool {
        let kind = kind ?? "message"
        guard kind == "message" || kind == "needs_you" || kind == "failed" else { return false }
        let all = load()
        // An older plugin's notification doesn't say which gateway: with one, it's that one's.
        let chats = gateway.flatMap { all[$0] } ?? (gateway == nil && all.count == 1 ? all.first?.value : nil)
        guard let rules = chats?[chat] else { return false }
        let now = Date().timeIntervalSince1970
        if rules.muted == true, rules.until.map({ now < $0 }) ?? true { return true }
        switch rules.level {
        case "none": return true
        case "needs_you": return kind == "message"
        default: return false
        }
    }

    private static func load() -> [String: [String: Rules]] {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "UsualPushKeychainGroup") as? String else {
            return [:]
        }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Usual Bot push relay",
            kSecAttrAccount as String: "alerts",
            kSecAttrAccessGroup as String: group,
            kSecUseDataProtectionKeychain as String: true,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else {
            return [:]
        }
        return (try? JSONDecoder().decode([String: [String: Rules]].self, from: data)) ?? [:]
    }
}

/// The number on the app's icon, as the app last set it (`AppBadge` in HermesKit). A message pushed
/// while the app is closed adds one; the app sets its own count again when it's next in front.
private enum Badge {
    /// Adds one and answers the new count, or `nil` without the app's count to add to.
    static func added() -> Int? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "UsualPushKeychainGroup") as? String else {
            return nil
        }
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Usual Bot push relay",
            kSecAttrAccount as String: "badge",
            kSecAttrAccessGroup as String: group,
            kSecUseDataProtectionKeychain as String: true,
        ]
        var result: CFTypeRef?
        var read = item
        read[kSecReturnData as String] = true
        read[kSecMatchLimit as String] = kSecMatchLimitOne
        guard SecItemCopyMatching(read as CFDictionary, &result) == errSecSuccess, let data = result as? Data,
            let count = Int(String(decoding: data, as: UTF8.self))
        else { return nil }
        let next = count + 1
        let saved = SecItemUpdate(
            item as CFDictionary, [kSecValueData as String: Data(String(next).utf8)] as CFDictionary)
        return saved == errSecSuccess ? next : nil
    }
}

/// A message as a communication notification, when this device has the Bot's picture. Kept in
/// step with `NotificationPictures` in HermesKit by hand: this extension doesn't link it.
private enum Communication {
    static func apply(
        to content: UNMutableNotificationContent, opened: Sealed,
        then: @escaping (UNNotificationContent) -> Void
    ) {
        guard opened.kind == "message", let chat = opened.chat else { return then(content) }
        let room = chat.hasPrefix("room:")
        let botID: String
        let botName: String
        if room {
            guard let speaker = opened.speaker else { return then(content) }
            botID = speaker
            botName = opened.speakerName ?? speaker
        } else {
            botID = chat
            botName = opened.title
        }
        guard let picture = picture(for: botID, gateway: opened.gateway) else { return then(content) }
        let names = GatewayNames.load()
        var gatewayName: String?
        if names.count > 1, let gateway = opened.gateway { gatewayName = names[gateway] }
        let namespace = shareKey() ?? opened.gateway ?? "local"
        let sender = NotificationPictures.Sender(
            id: botID, name: botName, conversationID: "\(namespace)/\(botID)")
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: "\(namespace)/\(chat)",
            roomName: room ? opened.title : nil, picture: picture, gatewayName: gatewayName)
        guard let intent = prepared.intent else { return then(content) }
        let shown = Shown(content: prepared.content, fallback: content, intent: intent, then: then)
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        interaction.groupIdentifier = shareKey()
        interaction.donate { _ in shown.finish() }
    }

    /// Holds the prepared content across `donate`'s callback. The extension touches it on one queue.
    private struct Shown: @unchecked Sendable {
        let content: UNMutableNotificationContent
        let fallback: UNMutableNotificationContent
        let intent: INSendMessageIntent
        let then: (UNNotificationContent) -> Void

        func finish() {
            do {
                then(try content.updating(from: intent))
            } catch {
                then(fallback)
            }
        }
    }

    /// `ShareTargets.key`, written beside the pictures. Without it, incoming donations would not
    /// match the share sheet's conversation IDs.
    private static func shareKey() -> String? {
        guard let pictures = picturesFolder() else { return nil }
        let key = (try? String(contentsOf: pictures.appending(path: "share-key"), encoding: .utf8))?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return (key?.isEmpty == false) ? key : nil
    }

    /// The Bot's saved PNG, or `nil` unless the App Group, the signature and the gateway tag all
    /// allow it. Light or dark: the word the app wrote beside the pictures, else the system's
    /// appearance when this extension can read it.
    private static func picture(for speaker: String, gateway: String?) -> Data? {
        let group = shareGroup()
        guard let pictures = picturesFolder() else { return nil }
        return NotificationPictureLookup.picture(
            speaker: speaker, dark: isDark(pictures: pictures), group: group, signatureHasGroup: true,
            pictures: pictures, pushGateway: gateway, savedGatewayIDs: Array(GatewayNames.load().keys))
    }

    /// The App Group pictures folder, or `nil` until Info.plist names a group and, on the Mac,
    /// the signature carries it. Touching the container before that check is the trap in
    /// `ShareContainer.hasGroup`.
    private static func picturesFolder() -> URL? {
        guard let group = shareGroup(), hasGroup(group),
            let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        else { return nil }
        return container.appending(path: "Glance", directoryHint: .isDirectory)
            .appending(path: "Pictures", directoryHint: .isDirectory)
    }

    private static func shareGroup() -> String? {
        let group = Bundle.main.object(forInfoDictionaryKey: "UsualShareGroup") as? String
        let trimmed = group?.trimmingCharacters(in: .whitespacesAndNewlines)
        return (trimmed?.isEmpty == false) ? trimmed : nil
    }

    /// The saved answer, or today's reading of the system's appearance when the app hasn't
    /// written it yet.
    private static func isDark(pictures: URL) -> Bool {
        NotificationPictureLookup.isDark(pictures: pictures, fallback: systemIsDark)
    }

    private static var systemIsDark: Bool {
        #if canImport(UIKit)
            UITraitCollection.current.userInterfaceStyle == .dark
        #elseif canImport(AppKit)
            NSAppearance.currentDrawing().bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        #else
            false
        #endif
    }

    /// As `ShareContainer.hasGroup`: on the Mac, the signature must carry the group.
    private static func hasGroup(_ group: String?) -> Bool {
        guard let group, !group.isEmpty else { return false }
        #if os(macOS)
            guard let task = SecTaskCreateFromSelf(nil),
                let groups = SecTaskCopyValueForEntitlement(
                    task, "com.apple.security.application-groups" as CFString, nil) as? [String],
                groups.contains(group)
            else { return false }
            var code: SecCode?
            var staticCode: SecStaticCode?
            var info: CFDictionary?
            guard SecCodeCopySelf([], &code) == errSecSuccess, let code,
                SecCodeCopyStaticCode(code, [], &staticCode) == errSecSuccess, let staticCode,
                SecCodeCopySigningInformation(staticCode, SecCSFlags(rawValue: kSecCSSigningInformation), &info)
                    == errSecSuccess
            else { return false }
            return (info as? [String: Any])?[kSecCodeInfoTeamIdentifier as String] is String
        #else
            return true
        #endif
    }
}

/// The actions a notification offers, as `NotificationActions` in HermesKit names them (this
/// extension can't link it): Reply on a message, Allow Once and Deny on an approval, a question's
/// choices and a typed answer. The app registers the fixed categories each launch; a question's
/// own choices get a category here, as nothing registered them before.
private enum Answers {
    /// Sets the category and what the app needs to answer, and returns a question's choices when
    /// they need a category of their own. A push from an older plugin, without `ask`, offers none.
    static func offer(on content: UNMutableNotificationContent, _ opened: Sealed) -> [String] {
        if opened.kind == "message", opened.chat != nil {
            content.categoryIdentifier = "usualbot.message"
            return []
        }
        guard opened.kind == "needs_you", opened.chat != nil, opened.prompt != nil, let ask = opened.ask else {
            return []
        }
        content.userInfo["ask"] = ask.kind
        switch ask.kind {
        case "approval":
            let once = ask.allowsOnce != false
            content.userInfo["allows_once"] = once
            content.categoryIdentifier = once ? "usualbot.approval" : "usualbot.approval.deny"
            // Waiting on you: through Focus, as an approval times out (needs the app's entitlement).
            // Not one this device silenced (`Silenced`), which stays quiet.
            if content.interruptionLevel != .passive { content.interruptionLevel = .timeSensitive }
            return []
        case "question":
            let choices = ask.choices ?? []
            guard (1...4).contains(choices.count) else {
                content.categoryIdentifier = "usualbot.question"
                return []
            }
            content.userInfo["choices"] = choices
            content.categoryIdentifier = category(for: choices)
            return choices
        default:
            content.userInfo["ask"] = nil
            return []
        }
    }

    /// `NotificationActions.questionCategory(choices:)`.
    static func category(for choices: [String]) -> String {
        let digest = SHA256.hash(data: Data(choices.joined(separator: "\u{1F}").utf8))
        return "usualbot.question." + digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    /// Registers `choices`' category beside the app's, then calls `done`. Nothing to register
    /// calls it at once.
    static func register(_ choices: [String], then done: @escaping @Sendable () -> Void) {
        guard !choices.isEmpty else { return done() }
        let id = category(for: choices)
        let center = UNUserNotificationCenter.current()
        center.getNotificationCategories { categories in
            guard !categories.contains(where: { $0.identifier == id }) else { return done() }
            let answer = UNTextInputNotificationAction(
                identifier: "answer", title: String(localized: "Answer"), options: [.authenticationRequired],
                textInputButtonTitle: String(localized: "Send"), textInputPlaceholder: String(localized: "Your answer"))
            let buttons = choices.enumerated().map { index, choice in
                UNNotificationAction(
                    identifier: "choice.\(index)", title: title(choice), options: [.authenticationRequired])
            }
            var kept = categories
            // The app keeps 24 at most; so does this, dropping any one of the older questions'.
            let questions = kept.filter { $0.identifier.hasPrefix("usualbot.question.") }
            if questions.count >= 24, let any = questions.first { kept.remove(any) }
            kept.insert(UNNotificationCategory(identifier: id, actions: buttons + [answer], intentIdentifiers: []))
            center.setNotificationCategories(kept)
            // Read back, so the notification shown next finds its category.
            center.getNotificationCategories { _ in done() }
        }
    }

    /// `NotificationActions.title(_:)`: one line, cut with "…" past 40 characters.
    private static func title(_ choice: String) -> String {
        let line = choice.split(whereSeparator: \.isNewline).joined(separator: " ")
        return line.count <= 40 ? line : String(line.prefix(39)) + "…"
    }
}
