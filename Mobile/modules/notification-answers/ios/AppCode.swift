import ExpoModulesCore
import UIKit

/// Has the app's code do something for iOS with no screen open: a Shortcut, Siri. As an answer typed on
/// a notification, it waits here for the code to take it, and is over when the code says so or time is up.
@MainActor
public final class AppCode {
  public static let shared = AppCode()

  public struct Failure: Error, CustomLocalizedStringResourceConvertible {
    public let words: String
    public var localizedStringResource: LocalizedStringResource { "\(words)" }
  }

  /// Tells the app's code there's work, once it's running.
  var tellCode: (() -> Void)?
  private var waiting: [[String: Any]] = []
  private var underWay: [String: CheckedContinuation<[String: Any], any Error>] = [:]

  /// What the code answered. iOS gives a Shortcut in the background about 30 seconds.
  public func run(_ kind: String, _ fields: [String: String] = [:], within limit: TimeInterval) async throws -> [String: Any] {
    let id = UUID().uuidString
    let now = Date().timeIntervalSince1970 * 1000
    note("work.asked", ["kind": kind, "started_code": tellCode == nil, "had_window": !UIApplication.shared.connectedScenes.isEmpty])
    let task = UIApplication.shared.beginBackgroundTask(withName: kind) { [weak self] in
      self?.end(id, .failure(Failure(words: "iOS stopped Usual Bot before it was done.")))
    }
    defer { UIApplication.shared.endBackgroundTask(task) }
    let deadline = Task { [weak self] in
      try await Task.sleep(for: .seconds(limit))
      self?.end(id, .failure(Failure(words: "Usual Bot took too long. Open it to see how it went.")))
    }
    defer { deadline.cancel() }
    return try await withCheckedThrowingContinuation { continuation in
      underWay[id] = continuation
      waiting.append(["id": id, "kind": kind, "at": now, "until": now + limit * 1000, "fields": fields])
      if let tellCode { tellCode() } else { CodeWithoutWindow.shared.start() }
    }
  }

  func take() -> [String: Any]? { waiting.isEmpty ? nil : waiting.removeFirst() }

  func finish(_ id: String, _ answer: [String: Any], problem: String?) {
    end(id, problem.map { .failure(Failure(words: $0)) } ?? .success(answer))
  }

  /// The first to say so counts.
  private func end(_ id: String, _ result: Result<[String: Any], any Error>) {
    waiting.removeAll { $0["id"] as? String == id }
    guard let continuation = underWay.removeValue(forKey: id) else { return }
    if case .failure = result { note("work.failed", [:]) } else { note("work.done", [:]) }
    continuation.resume(with: result)
  }

  private func note(_ event: String, _ fields: [String: Any]) {
    NotificationCenter.default.post(name: Notification.Name("UsualWatch"), object: nil, userInfo: ["event": event, "fields": fields])
  }
}
