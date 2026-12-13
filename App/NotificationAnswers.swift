import HermesKit
import UserNotifications
import UsualUI

/// Answering from the notification, on iPhone and Mac: Allow Once and Deny on an approval, a
/// question's choices and a typed answer, and Reply on a message, in chats and rooms alike.
///
/// The app registers the categories; the notification extension picks one for each push, and
/// registers a question's own choices (`NotificationService`). The action runs here: the app
/// connects if it must, finds the request in the chat, and answers it there
/// (`AppModel.answer(_:in:on:within:)`).
extension AgentNotifications {
    /// iOS gives about 30 s to handle an action in the background.
    private static let answerLimit: Duration = .seconds(20)
    /// How many question categories, each with its own choices, are kept registered.
    private static let questionCategoryLimit = 24

    // MARK: - Categories

    /// Registers the actions each kind of notification offers, keeping the question categories
    /// already registered (the extension's too), and adds one for `choices`.
    static func registerCategories(adding choices: [String] = []) async {
        let center = UNUserNotificationCenter.current()
        var questions = await center.notificationCategories().filter {
            $0.identifier.hasPrefix(NotificationActions.questionCategory + ".")
        }
        if !choices.isEmpty {
            let id = NotificationActions.questionCategory(choices: choices)
            if !questions.contains(where: { $0.identifier == id }) {
                if questions.count >= questionCategoryLimit, let any = questions.first { questions.remove(any) }
                questions.insert(questionCategory(choices))
            }
        }
        center.setNotificationCategories(fixedCategories.union(questions))
        // Read back, so a notification posted next finds its category.
        _ = await center.notificationCategories()
    }

    private static var fixedCategories: Set<UNNotificationCategory> {
        let allow = UNNotificationAction(
            identifier: NotificationActions.allow, title: String(localized: "Allow Once"),
            options: [.authenticationRequired])
        let deny = UNNotificationAction(
            identifier: NotificationActions.deny, title: String(localized: "Don't Allow"), options: [.destructive])
        let reply = UNTextInputNotificationAction(
            identifier: NotificationActions.reply, title: String(localized: "Reply"),
            options: [.authenticationRequired], textInputButtonTitle: String(localized: "Send"),
            textInputPlaceholder: String(localized: "Message"))
        return [
            UNNotificationCategory(
                identifier: NotificationActions.approvalCategory, actions: [allow, deny], intentIdentifiers: []),
            UNNotificationCategory(
                identifier: NotificationActions.approvalDenyCategory, actions: [deny], intentIdentifiers: []),
            UNNotificationCategory(
                identifier: NotificationActions.questionCategory, actions: [answerAction], intentIdentifiers: []),
            UNNotificationCategory(
                identifier: NotificationActions.messageCategory, actions: [reply], intentIdentifiers: []),
        ]
    }

    private static var answerAction: UNTextInputNotificationAction {
        UNTextInputNotificationAction(
            identifier: NotificationActions.answer, title: String(localized: "Answer"),
            options: [.authenticationRequired], textInputButtonTitle: String(localized: "Send"),
            textInputPlaceholder: String(localized: "Your answer"))
    }

    /// A question's choices as buttons, then the typed answer. Each needs the device unlocked, as
    /// Allow does: what you answer, the Bot acts on.
    private static func questionCategory(_ choices: [String]) -> UNNotificationCategory {
        let buttons = choices.enumerated().map { index, choice in
            UNNotificationAction(
                identifier: NotificationActions.choice(index), title: NotificationActions.title(choice),
                options: [.authenticationRequired])
        }
        return UNNotificationCategory(
            identifier: NotificationActions.questionCategory(choices: choices), actions: buttons + [answerAction],
            intentIdentifiers: [])
    }

    /// The actions an alert of the app's own offers, as the extension sets them on a push.
    static func offerAnswers(on content: UNMutableNotificationContent, for alert: AgentAlert) async {
        switch alert.kind {
        case .message:
            content.categoryIdentifier = NotificationActions.messageCategory
        case .needsYou:
            guard var ask = alert.ask else { return }
            // With previews off, the buttons would say what was asked.
            if case .question(let prompt, _) = ask, !previewsOn { ask = .question(prompt: prompt, choices: []) }
            if case .question(_, let choices) = ask { await registerCategories(adding: choices) }
            content.categoryIdentifier = NotificationActions.category(for: ask)
            for (key, value) in NotificationActions.info(for: ask) { content.userInfo[key] = value }
            if case .approval = ask { content.interruptionLevel = .timeSensitive }
        case .taskFinished, .goalEnded, .routineResult:
            break
        }
    }

    private static var previewsOn: Bool {
        UserDefaults.standard.object(forKey: AppPreferences.notificationPreviewsKey) as? Bool != false
    }

    // MARK: - Answering

    /// You chose an action on a notification. `response` is `nil` when the notification didn't
    /// carry what that action needs: the app opens instead.
    func answered(
        _ response: NotificationResponse?, notification id: String, in chat: Contact.ID?, on gateway: String?
    ) async {
        guard let model, let chat, let response else {
            if let chat { open(chat, on: gateway) } else { showApp() }
            return
        }
        let answer: @MainActor @Sendable () async -> NotificationOutcome = {
            await model.answer(response, in: chat, on: gateway, within: Self.answerLimit)
        }
        let outcome: NotificationOutcome
        if let whileAnswering { outcome = await whileAnswering(answer) } else { outcome = await answer() }
        let name = model.contacts.first(where: { $0.id == chat })?.name
        let center = UNUserNotificationCenter.current()
        switch outcome {
        case .done:
            center.removeDeliveredNotifications(withIdentifiers: [id])
        case .settled:
            center.removeDeliveredNotifications(withIdentifiers: [id])
            let who = name ?? String(localized: "The Bot")
            await Self.tell(
                String(localized: "Already answered"),
                String(
                    localized:
                        "\(who) isn't waiting on this any more: it was answered on another device, timed out or was withdrawn. Your answer wasn't sent."
                ),
                about: chat, on: gateway)
        case .failed(let reason):
            let who = name ?? String(localized: "the Bot")
            var isReply = false
            if case .reply = response { isReply = true }
            let title =
                isReply
                ? String(localized: "Your message to \(who) didn't send")
                : String(localized: "Your answer to \(who) didn't send")
            await Self.tell(title, reason + " " + String(localized: "Tap to open the chat."), about: chat, on: gateway)
        }
        await lookForNews()
    }

    /// Says how an answer went, as a notification that opens the chat.
    private static func tell(_ title: String, _ body: String, about chat: Contact.ID, on gateway: String?) async {
        let center = UNUserNotificationCenter.current()
        guard await center.notificationSettings().authorizationStatus != .denied else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.threadIdentifier = NotificationThread.id(gateway: gateway, chat: chat)
        content.userInfo = [contactKey: chat, gatewayKey: gateway].compactMapValues(\.self)
        do {
            try await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        } catch {
            log.error("Couldn't say how the answer went: \(error.localizedDescription, privacy: .public)")
        }
    }

    // MARK: - Demo

    #if DEBUG
        /// `--demo-notifications`: the demo's approval, question and a message as notifications, and
        /// one about an approval already settled, so each action can be tried without a gateway.
        func showDemoNotifications() async {
            guard let model else { return }
            await askForPermission()
            for (contact, alert) in model.demoNotifications() {
                await Self.post(alert, from: contact, on: model.activeGateway?.id)
            }
        }
    #endif
}
