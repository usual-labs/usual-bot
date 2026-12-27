import ExpoModulesCore
import UserNotifications

struct TestNote: Record {
  @Field var gateway: String = ""
  @Field var chat: String = ""
  @Field var name: String = ""
  @Field var body: String = ""
  @Field var seconds: Double = 0
}

/// What `index.ts` calls. Everything it holds is `NotificationAnswers`', on the main thread.
public final class NotificationAnswersModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NotificationAnswers")
    Events("onAnswer")

    OnCreate { [weak self] in
      let tell = { () -> Void in self?.sendEvent("onAnswer") }
      DispatchQueue.main.async { NotificationAnswers.shared.tellCode = tell }
    }

    AsyncFunction("allow") { () async throws -> Bool in
      try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    AsyncFunction("post") { (note: TestNote) async throws in
      let content = UNMutableNotificationContent()
      content.title = note.name
      content.body = note.body
      content.sound = .default
      content.categoryIdentifier = NotificationAnswers.category
      content.userInfo = ["gateway": note.gateway, "chat": note.chat, "name": note.name]
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, note.seconds), repeats: false)
      try await UNUserNotificationCenter.current().add(
        UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: trigger))
    }

    AsyncFunction("take") { () -> [String: Any]? in
      MainActor.assumeIsolated { NotificationAnswers.shared.take() }
    }.runOnQueue(.main)

    AsyncFunction("finish") { (id: String, title: String, body: String, steps: [String: Double]) in
      MainActor.assumeIsolated { NotificationAnswers.shared.finish(id, title: title, body: body, steps: steps) }
    }.runOnQueue(.main)

    AsyncFunction("records") { () -> [[String: Any]] in
      MainActor.assumeIsolated { NotificationAnswers.shared.records.reversed() }
    }.runOnQueue(.main)
  }
}
