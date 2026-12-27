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
    Events("onAnswer", "onWork", "onTap")

    OnCreate { [weak self] in
      let tell = { () -> Void in self?.sendEvent("onAnswer") }
      let work = { () -> Void in self?.sendEvent("onWork") }
      let tap = { () -> Void in self?.sendEvent("onTap") }
      DispatchQueue.main.async {
        NotificationAnswers.shared.tellCode = tell
        NotificationAnswers.shared.tellTapped = tap
        AppCode.shared.tellCode = work
      }
    }

    AsyncFunction("allow") { () async throws -> Bool in
      try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
    }

    // `notDetermined`, `denied` or `authorized`.
    AsyncFunction("permission") { () async -> String in
      switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
      case .notDetermined: "notDetermined"
      case .denied: "denied"
      default: "authorized"
      }
    }

    AsyncFunction("show") { (note: OwnNote) async throws in try await OwnNotes.show(note) }

    AsyncFunction("shown") { () async -> [[String: Any]] in await OwnNotes.shown() }

    AsyncFunction("remove") { (tags: [String]) in
      UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: tags)
    }

    AsyncFunction("reading") { (gateway: String, chat: String?) in
      MainActor.assumeIsolated { OwnNotes.reading = chat.map { (gateway, $0) } }
    }.runOnQueue(.main)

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

    AsyncFunction("takeTapped") { () -> [String: String]? in
      MainActor.assumeIsolated { NotificationAnswers.shared.takeTapped() }
    }.runOnQueue(.main)

    AsyncFunction("takeWork") { () -> [String: Any]? in
      MainActor.assumeIsolated { AppCode.shared.take() }
    }.runOnQueue(.main)

    AsyncFunction("finishWork") { (id: String, answer: [String: String], problem: String?) in
      MainActor.assumeIsolated { AppCode.shared.finish(id, answer, problem: problem) }
    }.runOnQueue(.main)

    AsyncFunction("records") { () -> [[String: Any]] in
      MainActor.assumeIsolated { NotificationAnswers.shared.records.reversed() }
    }.runOnQueue(.main)
  }
}
