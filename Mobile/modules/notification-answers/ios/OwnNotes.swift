import ExpoModulesCore
import Intents
import UserNotifications

struct OwnNote: Record {
  /// Which notification it is: another one of the same `tag` takes its place.
  @Field var tag: String = ""
  @Field var title: String = ""
  @Field var body: String = ""
  @Field var isSilent: Bool = false
  /// `usualbot.message`, `usualbot.approval` or `usualbot.approval.deny`: what can be answered on it.
  @Field var category: String?
  @Field var gateway: String = ""
  @Field var chat: String = ""
  @Field var prompt: String?
  @Field var kind: String?
  /// The Bot's picture, a file.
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
    var info: [String: Any] = ["gateway": note.gateway, "contact": note.chat, "name": note.title]
    if let prompt = note.prompt { info["prompt"] = prompt }
    if let kind = note.kind { info["kind"] = kind }
    content.userInfo = info
    try await UNUserNotificationCenter.current().add(
      UNNotificationRequest(identifier: note.tag, content: withPicture(note, content), trigger: nil))
  }

  /// As a message from the Bot, which is what puts its picture there.
  private static func withPicture(_ note: OwnNote, _ content: UNMutableNotificationContent) -> UNNotificationContent {
    guard let data = note.picture.flatMap({ try? Data(contentsOf: $0) }) else { return content }
    let sender = INPerson(
      personHandle: INPersonHandle(value: "\(note.gateway)/\(note.chat)", type: .unknown), nameComponents: nil, displayName: note.title,
      image: INImage(imageData: data), contactIdentifier: nil, customIdentifier: nil)
    let intent = INSendMessageIntent(
      recipients: nil, outgoingMessageType: .outgoingMessageText, content: note.body, speakableGroupName: nil,
      conversationIdentifier: content.threadIdentifier, serviceName: nil, sender: sender, attachments: nil)
    return (try? content.updating(from: intent)) ?? content
  }

  static func shown() async -> [[String: Any]] {
    await UNUserNotificationCenter.current().deliveredNotifications().map { note in
      let info = note.request.content.userInfo
      var shown: [String: Any] = ["tag": note.request.identifier]
      for (name, key) in [("gateway", "gateway"), ("chat", "contact"), ("kind", "kind"), ("prompt", "prompt")] {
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
