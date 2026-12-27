import CryptoKit
import ExpoModulesCore
import Intents
import UserNotifications

struct OwnNote: Record {
  /// Which notification it is: another one of the same `tag` takes its place.
  @Field var tag: String = ""
  @Field var title: String = ""
  @Field var body: String = ""
  @Field var isSilent: Bool = false
  /// `usualbot.message`, `usualbot.approval`, `usualbot.approval.deny` or `usualbot.question`: what can be answered on it.
  @Field var category: String?
  /// A question's, when they fit as buttons.
  @Field var choices: [String] = []
  @Field var gateway: String = ""
  @Field var chat: String = ""
  /// The chat's, for saying how an answer went.
  @Field var name: String = ""
  @Field var prompt: String?
  @Field var kind: String?
  /// The Bot that says it and its picture, a file: a message only.
  @Field var sender: String?
  @Field var picture: URL?
}

/// The app's own notifications, for what the gateway doesn't push, and those it shows now, pushed ones
/// among them.
@MainActor enum OwnNotes {
  /// The chat in front of you, whose notifications don't show.
  static var reading: (gateway: String, chat: String)?

  static func show(_ note: OwnNote) async throws {
    let content = UNMutableNotificationContent()
    content.title = note.title
    content.body = note.body
    content.sound = note.isSilent ? nil : .default
    content.threadIdentifier = "\(note.gateway)/\(note.chat)"
    content.categoryIdentifier = note.category ?? ""
    // An approval times out, so it comes through Focus.
    if note.category?.hasPrefix("usualbot.approval") == true { content.interruptionLevel = .timeSensitive }
    var info: [String: Any] = ["gateway": note.gateway, "contact": note.chat, "name": note.name]
    if !note.choices.isEmpty {
      content.categoryIdentifier = await QuestionButtons.category(for: note.choices)
      info["choices"] = note.choices
    }
    if let prompt = note.prompt { info["prompt"] = prompt }
    if let kind = note.kind { info["kind"] = kind }
    content.userInfo = info
    try await UNUserNotificationCenter.current().add(
      UNNotificationRequest(identifier: note.tag, content: withPicture(note, content), trigger: nil))
  }

  /// As a message from the Bot, which is what puts its picture there. In a room too, whose name goes under the Bot's.
  private static func withPicture(_ note: OwnNote, _ content: UNMutableNotificationContent) -> UNNotificationContent {
    guard let name = note.sender, let data = note.picture.flatMap({ try? Data(contentsOf: $0) }) else { return content }
    if name != note.title {
      content.subtitle = note.title
      content.title = name
      if content.body.hasPrefix("\(name): ") { content.body.removeFirst(name.count + 2) }
    }
    let sender = INPerson(
      personHandle: INPersonHandle(value: content.threadIdentifier, type: .unknown), nameComponents: nil, displayName: name,
      image: INImage(imageData: data), contactIdentifier: nil, customIdentifier: nil)
    let intent = INSendMessageIntent(
      recipients: nil, outgoingMessageType: .outgoingMessageText, content: nil, speakableGroupName: nil,
      conversationIdentifier: content.threadIdentifier, serviceName: nil, sender: sender, attachments: nil)
    return (try? content.updating(from: intent)) ?? content
  }

  static func shown() async -> [[String: Any]] {
    await UNUserNotificationCenter.current().deliveredNotifications().map { note in
      let info = note.request.content.userInfo
      var shown: [String: Any] = ["tag": note.request.identifier]
      for (name, key) in [("name", "name"), ("gateway", "gateway"), ("chat", "contact"), ("kind", "kind"), ("prompt", "prompt")] {
        if let value = info[key] as? String { shown[name] = value }
      }
      return shown
    }
  }

  static func isReading(_ info: [AnyHashable: Any]) -> Bool {
    guard let reading, let chat = (info["contact"] ?? info["chat"]) as? String else { return false }
    return reading.chat == chat && (info["gateway"] as? String).map { $0 == reading.gateway } ?? true
  }
}

/// A question's own choices as a notification's buttons, and a typed answer: what the notification
/// extension does for pushed ones (`NotificationService.swift`, `Answers`), under the same names.
enum QuestionButtons {
  static let answer = UNTextInputNotificationAction(
    identifier: "answer", title: "Answer", options: [.authenticationRequired], textInputButtonTitle: "Send",
    textInputPlaceholder: "Your answer")

  static func category(for choices: [String]) async -> String {
    let digest = SHA256.hash(data: Data(choices.joined(separator: "\u{1F}").utf8))
    let id = "usualbot.question." + digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    let center = UNUserNotificationCenter.current()
    var kept = await center.notificationCategories()
    guard !kept.contains(where: { $0.identifier == id }) else { return id }
    let buttons = choices.enumerated().map { index, choice in
      UNNotificationAction(identifier: "choice.\(index)", title: title(choice), options: [.authenticationRequired])
    }
    let questions = kept.filter { $0.identifier.hasPrefix("usualbot.question.") }
    if questions.count >= 24, let any = questions.first { kept.remove(any) }
    kept.insert(UNNotificationCategory(identifier: id, actions: buttons + [answer], intentIdentifiers: []))
    center.setNotificationCategories(kept)
    // Read back, so the notification shown next finds its category.
    _ = await center.notificationCategories()
    return id
  }

  private static func title(_ choice: String) -> String {
    let line = choice.split(whereSeparator: \.isNewline).joined(separator: " ")
    return line.count <= 40 ? line : String(line.prefix(39)) + "…"
  }
}
