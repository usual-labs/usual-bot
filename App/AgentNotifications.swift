import HermesKit
import Intents
import Observation
import UserNotifications
import UsualUI
import os

#if os(iOS)
    import UIKit
#elseif os(macOS)
    import AppKit
#endif

/// Tells you what agents did while you weren't looking, and opens the chat when you tap it.
///
/// Once the gateway pushes to this device (`PushSettings`), messages and requests come that way,
/// sealed for this device and opened by the notification extension; these local alerts then cover
/// only what push doesn't, such as background task results. Without push, an iPhone hears only while
/// still connected or when iOS lets it check in (`BackgroundLink`).
@MainActor
final class AgentNotifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = AgentNotifications()

    nonisolated static let contactKey = "contact"
    /// Which of this device's gateways it's about (`SavedGateway.id`), as the push plugin seals it.
    nonisolated static let gatewayKey = "gateway"
    /// Set on a routine result's notification: the Mac opens the Inbox; iPhone opens the Bot's chat.
    nonisolated static let inboxKey = "inbox"
    static let log = Logger(subsystem: "UsualBot", category: "notifications")
    var model: AppModel?
    var showApp: () -> Void = {}
    /// Set by the iPhone app: runs a notification's answer, connecting from the background and
    /// letting go after, as a wake does (`BackgroundLink`).
    var whileAnswering: (@MainActor (@MainActor () async -> NotificationOutcome) async -> NotificationOutcome)?
    /// The number last put on the app's icon.
    private var shownBadge: Int?

    func watch(_ model: AppModel, showApp: @escaping () -> Void) {
        self.model = model
        self.showApp = showApp
        // Set before launch ends, or a tap that launched the app is lost.
        UNUserNotificationCenter.current().delegate = self
        model.agentAlerted = { [weak self] contact, alert in self?.heard(alert, from: contact) }
        model.alertWithdrawn = { id in
            UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [id])
        }
        model.alertsCleared = { [weak self] contact in
            guard let self else { return }
            let gateway = self.model?.activeGateway?.id
            Task { await self.clear(contact, on: gateway) }
        }
        model.push.currentChoices = {
            PushSettings.Choices(
                messages: Self.isWanted(.message), needsYou: Self.isWanted(.needsYou),
                previews: Self.isOn(AppPreferences.notificationPreviewsKey),
                sound: Self.isOn(AppPreferences.notificationSoundKey))
        }
        followBadge()
        Task {
            await Self.registerCategories()
            await lookForNews()
        }
    }

    func askForPermission() async {
        let center = UNUserNotificationCenter.current()
        let status = await center.notificationSettings().authorizationStatus
        // Builds before the badge didn't ask for it. Asking again shows nothing once you've
        // answered, but it puts Badges among the app's notification settings, off.
        let defaults = UserDefaults.standard
        let asksForBadge = status != .denied && !defaults.bool(forKey: Self.askedForBadgeKey)
        guard status == .notDetermined || asksForBadge else { return }
        defaults.set(true, forKey: Self.askedForBadgeKey)
        do {
            _ = try await center.requestAuthorization(options: [.alert, .sound, .badge])
        } catch {
            // An ad-hoc signed Mac build lands here: macOS doesn't let those notify.
            Self.log.error("Couldn't ask to notify: \(error.localizedDescription, privacy: .public)")
        }
    }

    private static let askedForBadgeKey = "askedForBadge"

    // MARK: - Badge

    /// Keeps the app's icon showing the unread count, as it changes.
    private func followBadge() {
        guard let model else { return }
        let count = withObservationTracking {
            Self.badge(for: model)
        } onChange: { [weak self] in
            Task { @MainActor in self?.followBadge() }
        }
        if let count, count != shownBadge { show(badge: count) }
    }

    /// `nil` while the count isn't known yet: before the saved chats are read, or while you sign
    /// in. Until then the icon keeps what the notification extension put there.
    private static func badge(for model: AppModel) -> Int? {
        if model.isRestoring { return nil }
        switch model.session {
        case .signedIn: return model.badgeCount
        case .signingIn: return nil
        case .signedOut: return model.gateways.isEmpty ? 0 : nil
        }
    }

    private func show(badge count: Int) {
        shownBadge = count
        model?.badgeShown(count)
        Task {
            do {
                try await UNUserNotificationCenter.current().setBadgeCount(count)
            } catch {
                Self.log.error("Couldn't set the badge: \(error.localizedDescription, privacy: .public)")
            }
        }
    }

    /// The notification extension adds one for each message pushed, even one the app counts
    /// itself, so the app puts its own count back once it's in front. Not from the background:
    /// what it knows then is from before it was suspended.
    private func restoreBadge() {
        #if os(iOS)
            guard UIApplication.shared.applicationState == .active else { return }
        #endif
        guard let model, let count = Self.badge(for: model) else { return }
        show(badge: count)
    }

    private func heard(_ alert: AgentAlert, from contact: Contact) {
        // Another chat speaks up even while you're in the app; the one on screen never raises an alert.
        // A chat's level and mute (`ChatAlerts`) hold here too: with an older plugin they're this
        // device's alone, and its own alerts are where they work.
        // A reply in the chat in front of you, even once you've stepped away: no banner or sound.
        guard Self.isWanted(alert.kind), model?.keepsQuiet(alert, chat: contact.id) != true,
            !Self.pushCovers(alert, model, chat: contact.id),
            model?.activeGateway?.notifies != false,
            model?.push.allows(contact.id, needsYou: alert.needsYou) != false
        else { return }
        let gateway = model?.activeGateway?.id
        Task { await Self.post(alert, from: contact, on: gateway) }
    }

    /// The gateway pushes messages and requests to this device, so an alert here would say it twice.
    /// Except a reply asking you to the Bot's computer in a chat set to notify only when it needs
    /// you: the gateway pushes it as a message, which that level holds back.
    private static func pushCovers(_ alert: AgentAlert, _ model: AppModel?, chat: Contact.ID) -> Bool {
        guard [.message, .needsYou].contains(alert.kind), let model, model.push.isActive else { return false }
        if alert.isComputerAsk, !model.push.allows(chat, needsYou: false) { return false }
        return true
    }

    private static func isOn(_ key: String) -> Bool {
        UserDefaults.standard.object(forKey: key) as? Bool != false
    }

    private static func isWanted(_ kind: AgentAlert.Kind) -> Bool {
        let key =
            switch kind {
            case .message: AppPreferences.messageNotificationsKey
            case .needsYou: AppPreferences.needsYouNotificationsKey
            case .taskFinished, .goalEnded, .routineResult: AppPreferences.notificationsKey
            }
        return UserDefaults.standard.object(forKey: key) as? Bool != false
    }

    static func post(_ alert: AgentAlert, from contact: Contact, on gateway: String?) async {
        let center = UNUserNotificationCenter.current()
        guard await center.notificationSettings().authorizationStatus != .denied else { return }
        let defaults = UserDefaults.standard
        let content = UNMutableNotificationContent()
        switch alert.kind {
        case .message:
            content.title = contact.name
        case .needsYou:
            content.title = String(localized: "\(contact.name) needs you")
        case .taskFinished:
            content.title = String(localized: "\(contact.name) finished a background task")
        case .goalEnded:
            content.title = String(localized: "\(contact.name)'s goal ended")
        case .routineResult:
            content.title = String(localized: "\(contact.name) filed a result")
        }
        if defaults.object(forKey: AppPreferences.notificationPreviewsKey) as? Bool != false {
            content.subtitle = alert.subtitle ?? ""
            // A question or approval keeps today's text and limit. A reply's preview is already its first line.
            if alert.kind == .needsYou {
                content.body = alert.preview.count > 240 ? String(alert.preview.prefix(239)) + "…" : alert.preview
            } else {
                content.body = alert.preview
            }
        } else {
            content.body =
                switch alert.kind {
                case .message: String(localized: "New message. Open Usual Bot to read it.")
                case .needsYou: String(localized: "Open Usual Bot to answer.")
                case .taskFinished: String(localized: "Open Usual Bot to read the result.")
                case .goalEnded: String(localized: "Open Usual Bot to see how it ended.")
                case .routineResult:
                    #if os(iOS)
                        String(localized: "Open Usual Bot to see the Bot.")
                    #else
                        String(localized: "Open the Inbox to read it.")
                    #endif
                }
        }
        if defaults.object(forKey: AppPreferences.notificationSoundKey) as? Bool != false {
            content.sound = .default
        }
        content.threadIdentifier = NotificationThread.id(gateway: gateway, chat: contact.id)
        content.userInfo = [contactKey: contact.id, gatewayKey: gateway].compactMapValues(\.self)
        // Mac: opens the Inbox. iPhone: opens the Bot's chat, since the Inbox isn't there.
        if alert.inboxResult != nil { content.userInfo[inboxKey] = true }
        await offerAnswers(on: content, for: alert)
        var posted: UNNotificationContent = content
        // Previews off already replaced the words: today's look, field for field.
        if alert.kind == .message,
            defaults.object(forKey: AppPreferences.notificationPreviewsKey) as? Bool != false
        {
            posted = await communication(content, alert: alert, from: contact)
        }
        do {
            try await center.add(UNNotificationRequest(identifier: alert.id, content: posted, trigger: nil))
            log.notice("Notified about a \(String(describing: alert.kind), privacy: .public) alert")
        } catch {
            log.error("Couldn't notify: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// A message's communication notification: the Bot's picture from this device. On any miss
    /// or throw, today's content, unchanged.
    private static func communication(
        _ content: UNMutableNotificationContent, alert: AgentAlert, from contact: Contact
    ) async -> UNNotificationContent {
        guard let model = shared.model, let address = model.activeGateway?.address,
            let picture = picture(for: alert, from: contact, in: model)
        else { return content }
        let botID = contact.kind == .agent ? contact.id : alert.sender
        guard let botID else { return content }
        let botName =
            contact.kind == .agent
            ? contact.name : (model.contacts.first { $0.id == botID }?.name ?? alert.subtitle ?? botID)
        let sender = NotificationPictures.Sender(
            id: botID, name: botName,
            conversationID: ShareTargets.conversationID(for: address, contactID: botID))
        let conversation = ShareTargets.conversationID(for: address, contactID: contact.id)
        let roomName = contact.kind == .agent ? nil : contact.name
        let prepared = NotificationPictures.prepare(
            content: content, sender: sender, conversationID: conversation, roomName: roomName, picture: picture)
        guard let intent = prepared.intent else { return content }
        do {
            let interaction = INInteraction(intent: intent, response: nil)
            interaction.direction = .incoming
            interaction.groupIdentifier = ShareTargets.key(for: address)
            try await interaction.donate()
            return try prepared.content.updating(from: intent)
        } catch {
            log.notice("Couldn't show a Bot's picture: \(error.localizedDescription, privacy: .public)")
            return content
        }
    }

    private static func picture(for alert: AgentAlert, from contact: Contact, in model: AppModel) -> Data? {
        let bot: Contact?
        if contact.kind == .agent {
            bot = contact
        } else if let id = alert.sender {
            bot = model.contacts.first { $0.id == id }
        } else {
            bot = nil
        }
        guard let bot else { return nil }
        return AvatarSnapshot.png(of: bot, pictures: model.pictures, dark: isDark)
    }

    private static var isDark: Bool {
        #if os(iOS)
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let phoneIsDark = scenes.first?.traitCollection.userInterfaceStyle == .dark
            return SuggestionPictures.isDark(phoneIsDark: phoneIsDark)
        #else
            NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        #endif
    }

    /// Takes down what was said about a chat on `gateway` you've now seen, here or on another
    /// device (the gateway's silent push, `PushRegistration`), or all of that gateway's after
    /// signing out of it (`contact` is `nil`). The other gateway's stay.
    func clear(_ contact: Contact.ID?, on gateway: String?) async {
        let center = UNUserNotificationCenter.current()
        // An older plugin's notifications don't say which gateway sent them: with one gateway
        // they're its own, with two they can't be told apart, so they stay.
        let untagged = (model?.gateways.count ?? 0) <= 1
        let delivered = await center.deliveredNotifications()
        let ids = delivered.filter { notification in
            let content = notification.request.content
            let from = content.userInfo[Self.gatewayKey] as? String
            guard from == gateway || (from == nil && untagged) else { return false }
            guard let contact else { return true }
            return content.threadIdentifier == NotificationThread.id(gateway: from, chat: contact)
        }
        .map(\.request.identifier)
        if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        await lookForNews()
    }

    /// Takes down the "needs you" notification for a prompt that's no longer waiting: answered on
    /// any device, timed out or withdrawn (the gateway's silent push, `PushRegistration`).
    func withdraw(prompt: String, on gateway: String?) async {
        let center = UNUserNotificationCenter.current()
        let ids = await center.deliveredNotifications().filter { notification in
            let info = notification.request.content.userInfo
            return info[Self.promptKey] as? String == prompt && info[Self.gatewayKey] as? String == gateway
        }
        .map(\.request.identifier)
        if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        await lookForNews()
    }

    /// Where the notification extension keeps a "needs you" notification's prompt.
    nonisolated static let promptKey = NotificationActions.promptKey

    /// Tells the model which gateways have notifications waiting, for the switcher's dot.
    func lookForNews() async {
        restoreBadge()
        let delivered = await UNUserNotificationCenter.current().deliveredNotifications()
        model?.showNews(on: Set(delivered.compactMap { $0.request.content.userInfo[Self.gatewayKey] as? String }))
    }

    // MARK: - UNUserNotificationCenterDelegate

    /// `heard` already decided a local alert should show. A push shows too, unless it's about the
    /// chat you're reading: the gateway may not have heard yet that it's open. Or unless the chat's
    /// level or mute leaves it out: a plugin from before 0.17.0 doesn't know them.
    ///
    /// Neither delegate method uses the `async` form: its thunk calls the completion handler from
    /// Swift's thread pool, and iOS aborts when a tapped notification's handler runs off the main
    /// thread (a `_performBlockAfterCATransactionCommitSynchronizes` assertion).
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping @Sendable (UNNotificationPresentationOptions) -> Void
    ) {
        let content = notification.request.content
        let gateway = content.userInfo[Self.gatewayKey] as? String
        guard content.userInfo["kind"] != nil, let chat = content.userInfo[Self.contactKey] as? String else {
            completionHandler([.banner, .list, .sound])
            Task { @MainActor in await lookForNews() }
            return
        }
        let kind = content.userInfo["kind"] as? String
        let delay = Self.delay(content.userInfo)
        Task { @MainActor in
            let here = gateway == nil || gateway == model?.activeGateway?.id
            let reading = here && model?.isReading(chat) == true
            // Only rules this device keeps: a gateway that keeps them already left this out, and
            // this device's copy of them may be older than a change made on another.
            let silenced =
                here && model?.push.alertsOnGateway == false
                && model?.push.allows(chat, needsYou: kind == "needs_you" || kind == "failed") == false
            completionHandler(reading || silenced ? [] : [.banner, .list, .sound])
            Trace.event(
                "notification.presented",
                Trace.fields("chat=\(Trace.tag(chat))", kind.map { "kind=\($0)" } ?? "", delay, "shown=\(!reading)"))
            // Delivered by now, or about to be: look again in a moment.
            try? await Task.sleep(for: .milliseconds(300))
            await lookForNews()
        }
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping @Sendable () -> Void
    ) {
        let info = response.notification.request.content.userInfo
        let contact = info[Self.contactKey] as? String
        let gateway = info[Self.gatewayKey] as? String
        let kind = info["kind"] as? String
        let delay = Self.delay(info)
        let action = response.actionIdentifier
        if action != UNNotificationDefaultActionIdentifier, action != UNNotificationDismissActionIdentifier {
            // Allow, Deny, a choice, or a typed answer or reply: answered without opening the app.
            let answer = NotificationResponse(
                action: action, text: (response as? UNTextInputNotificationResponse)?.userText, info: info)
            let id = response.notification.request.identifier
            Task { @MainActor in
                await answered(answer, notification: id, in: contact, on: gateway)
                completionHandler()
            }
            return
        }
        let inbox = info[Self.inboxKey] as? Bool == true
        Task { @MainActor in
            if let contact {
                model?.notificationOpened(contact, kind: kind)
                if !delay.isEmpty { Trace.event("notification.tapped", delay) }
                if inbox {
                    openRoutineResult(contact, on: gateway)
                } else {
                    open(contact, on: gateway)
                }
            } else if inbox {
                // A result with no Bot: the Inbox on the Mac; the Chats list on iPhone.
                openRoutineResult("", on: gateway)
            }
            completionHandler()
        }
    }

    /// How long since the gateway sent it, from the time the notification extension found in it
    /// (plugin 0.14.0 and later). Both clocks are set from the network, so it's good to tens of ms.
    nonisolated static func delay(_ info: [AnyHashable: Any]) -> String {
        guard let sent = info["sent_at"] as? Double else { return "" }
        return "since_sent_ms=\(Int((Date().timeIntervalSince1970 - sent) * 1000))"
    }

    /// Opens a routine result: the Inbox on the Mac, the Bot's chat on iPhone.
    func openRoutineResult(_ contact: Contact.ID, on gateway: String?) {
        defer { showApp() }
        guard let model else { return }
        if let gateway {
            guard model.gateways.contains(where: { $0.id == gateway }) else { return }
            if gateway != model.activeGateway?.id || !model.isSignedIn { model.switchTo(gateway) }
        }
        model.openRoutineResultNotification(from: contact)
    }

    /// Opens the chat, on its own gateway: switching to it if another is in use.
    func open(_ contact: Contact.ID, on gateway: String?) {
        defer { showApp() }
        guard let model else { return }
        if let gateway {
            // Signed out of it since: there's no chat to open.
            guard model.gateways.contains(where: { $0.id == gateway }) else { return }
            if gateway != model.activeGateway?.id || !model.isSignedIn { model.switchTo(gateway) }
        } else if model.gateways.count > 1 {
            // An older plugin's: it could be either gateway's `default`, so the app just opens.
            return
        }
        model.requestedContactID = contact
    }
}
