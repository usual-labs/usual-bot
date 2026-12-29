import ExpoModulesCore
@preconcurrency import UserNotifications

/// Sets up before the app has launched, as iOS asks: it hands an answer that woke the app to
/// whoever is the delegate by then.
public final class NotificationAnswersSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    NotificationAnswers.shared.start()
    CheckIn.start()
    return true
  }
}

/// Answers typed on a notification. iOS starts the app for one in the background, with no window
/// maybe, and gives it about 30 seconds. An answer waits here for the app's code to take it, and iOS
/// is told it's done when the code says how it went, or by `limit` whatever happens.
@MainActor
final class NotificationAnswers: NSObject {
  static let shared = NotificationAnswers()
  nonisolated private static let reply = "reply"
  private static let limit: TimeInterval = 26

  /// Tells the app's code there's an answer, once it's running.
  var tellCode: (() -> Void)?
  /// Tells it a notification was tapped, which opens its chat.
  var tellTapped: (() -> Void)?
  fileprivate(set) var tapped: [String: String]?
  private var waiting: [Answer] = []
  private var underWay: [String: Work] = [:]

  fileprivate struct Answer {
    let id: String
    let gateway: String
    let chat: String
    let name: String
    let text: String
    let at: Double
  }

  /// What iOS waits for: its own completion handler, and time in the background.
  private struct Work {
    let gateway: String
    let chat: String
    let name: String
    let done: () -> Void
    let task: UIBackgroundTaskIdentifier
  }

  func start() {
    let center = UNUserNotificationCenter.current()
    center.delegate = self
    // The phone has to be unlocked, as in Usual Bot: what you answer, the Bot acts on.
    let action = UNTextInputNotificationAction(
      identifier: Self.reply, title: "Reply", options: [.authenticationRequired], textInputButtonTitle: "Send",
      textInputPlaceholder: "Message")
    let allow = UNNotificationAction(identifier: "allow", title: "Allow Once", options: [.authenticationRequired])
    let deny = UNNotificationAction(identifier: "deny", title: "Don’t Allow", options: [.authenticationRequired, .destructive])
    // What the notification extension gives them (`NotificationService.swift`), which adds a question's own choices itself.
    center.getNotificationCategories { known in
      let ours: [(String, [UNNotificationAction])] = [
        ("usualbot.message", [action]), ("usualbot.approval", [allow, deny]), ("usualbot.approval.deny", [deny]),
        ("usualbot.question", [QuestionButtons.answer]),
      ]
      let questions = known.filter { $0.identifier.hasPrefix("usualbot.question.") }
      center.setNotificationCategories(
        questions.union(ours.map { UNNotificationCategory(identifier: $0, actions: $1, intentIdentifiers: []) }))
    }
  }

  fileprivate func typed(_ answer: Answer, done: @escaping () -> Void) {
    watchNote("answer.typed", ["started_code": tellCode == nil, "had_window": !UIApplication.shared.connectedScenes.isEmpty])
    let task = UIApplication.shared.beginBackgroundTask(withName: "Answer") { [weak self] in
      self?.finish(answer.id, problem: (Self.notSent(answer.name), "iOS stopped Usual Bot before it went."))
    }
    waiting.append(answer)
    underWay[answer.id] = Work(gateway: answer.gateway, chat: answer.chat, name: answer.name, done: done, task: task)
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.limit) { [weak self] in
      self?.finish(answer.id, problem: (Self.notSent(answer.name), "Usual Bot took too long. Open it to see whether it went."))
    }
    if let tellCode { tellCode() } else { CodeWithoutWindow.shared.start() }
  }

  func takeTapped() -> [String: String]? {
    defer { tapped = nil }
    return tapped
  }

  func take() -> [String: Any]? {
    guard !waiting.isEmpty else { return nil }
    let answer = waiting.removeFirst()
    return [
      "id": answer.id, "gateway": answer.gateway, "chat": answer.chat, "name": answer.name, "text": answer.text, "at": answer.at,
    ]
  }

  /// The first to say so counts: the code, iOS running out of patience, or `limit`. An answer that went says nothing.
  func finish(_ id: String, problem: (title: String, body: String)?) {
    guard let work = underWay.removeValue(forKey: id) else { return }
    waiting.removeAll { $0.id == id }
    let end = {
      work.done()
      UIApplication.shared.endBackgroundTask(work.task)
    }
    guard let problem else { return end() }
    let content = UNMutableNotificationContent()
    content.title = problem.title
    content.body = problem.body
    content.userInfo = ["gateway": work.gateway, "contact": work.chat, "name": work.name]
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)) { _ in
      DispatchQueue.main.async(execute: end)
    }
  }

  nonisolated private static func notSent(_ name: String) -> String { "Your answer to \(name) didn’t send" }
}

extension NotificationAnswers: UNUserNotificationCenterDelegate {
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let content = response.notification.request.content
    let info = content.userInfo
    guard let gateway = info["gateway"] as? String, let chat = info["contact"] as? String else {
      return completionHandler()
    }
    let name = info["name"] as? String ?? content.title
    let picked = response.actionIdentifier
    guard let typed = response as? UNTextInputNotificationResponse, typed.actionIdentifier == Self.reply else {
      let prompt = info["prompt"] as? String
      let choices = info["choices"] as? [String]
      let text = (response as? UNTextInputNotificationResponse)?.userText
      DispatchQueue.main.async {
        if picked == UNNotificationDefaultActionIdentifier {
          self.tapped = ["gateway": gateway, "chat": chat, "name": name]
          self.tellTapped?()
          return completionHandler()
        }
        guard let prompt, picked != UNNotificationDismissActionIdentifier else { return completionHandler() }
        var fields = ["gateway": gateway, "chat": chat, "name": name, "prompt": prompt, "picked": picked]
        if let index = Int(picked.replacingOccurrences(of: "choice.", with: "")), let choices, choices.indices.contains(index) {
          fields["shown"] = choices[index]
        }
        if let text { fields["text"] = text }
        Task {
          do {
            _ = try await AppCode.shared.run("respond", fields, within: 25)
          } catch {
            let note = UNMutableNotificationContent()
            note.title = Self.notSent(name)
            note.body = (error as? AppCode.Failure)?.words ?? "Open the chat to answer it."
            note.userInfo = info
            try? await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: note, trigger: nil))
          }
          completionHandler()
        }
      }
      return
    }
    let text = typed.userText
    DispatchQueue.main.async {
      let answer = Answer(
        id: UUID().uuidString, gateway: gateway, chat: chat, name: name, text: text, at: Date().timeIntervalSince1970 * 1000)
      self.typed(answer, done: completionHandler)
    }
  }

  /// Shown with the app open too, for every chat but the one you're reading.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    let info = notification.request.content.userInfo
    let isReading = MainActor.assumeIsolated { OwnNotes.isReading(info) }
    completionHandler(isReading ? [] : [.banner, .list, .sound])
  }
}
