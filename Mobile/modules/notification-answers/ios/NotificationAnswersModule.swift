import ExpoModulesCore
import UserNotifications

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

    AsyncFunction("take") { () -> [String: Any]? in
      MainActor.assumeIsolated { NotificationAnswers.shared.take() }
    }.runOnQueue(.main)

    AsyncFunction("finish") { (id: String, problem: [String: String]?) in
      MainActor.assumeIsolated {
        NotificationAnswers.shared.finish(id, problem: problem.map { ($0["title"] ?? "", $0["body"] ?? "") })
      }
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

  }
}
