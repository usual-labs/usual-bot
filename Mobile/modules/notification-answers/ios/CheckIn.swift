import BackgroundTasks
import ExpoModulesCore
import UIKit

/// iOS wakes the app now and then, when it likes, so a phone without push still hears. It has to be
/// told of the task before the app has launched, and asked again each time the app is left.
@MainActor enum CheckIn {
  /// Also in `app.json`, or asking for it fails.
  nonisolated static let id = "labs.usual.UsualBot.trial.check-in"

  static func start() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: .main) { task in
      nonisolated(unsafe) let task = task
      MainActor.assumeIsolated {
        ask()
        let work = Task { @MainActor in
          let done = (try? await AppCode.shared.run("checkIn", within: 25)) != nil
          task.setTaskCompleted(success: done)
        }
        task.expirationHandler = { work.cancel() }
      }
    }
    NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
      MainActor.assumeIsolated { ask() }
    }
  }

  private static func ask() {
    let request = BGAppRefreshTaskRequest(identifier: id)
    request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
    try? BGTaskScheduler.shared.submit(request)
  }
}
