import ExpoModulesCore
import UIKit

/// What `index.ts` calls.
public final class TrialWatchModule: Module {
  private let stays = Stays()

  public func definition() -> ModuleDefinition {
    Name("TrialWatch")
    Events("onLine")

    OnCreate { [weak self] in
      WatchLog.shared.heard = { event, fields, at in
        self?.sendEvent("onLine", ["event": event, "fields": fields, "at": at])
      }
    }
    OnDestroy { WatchLog.shared.heard = nil }

    Function("write") { (text: String, at: Double) in
      WatchLog.shared.write(text, at: Date(timeIntervalSince1970: at / 1000))
    }

    AsyncFunction("sample") { MainActor.assumeIsolated { PhoneWatch.shared.sample() } }.runOnQueue(.main)

    AsyncFunction("framesStart") { MainActor.assumeIsolated { FrameWatch.shared.start() } }.runOnQueue(.main)

    AsyncFunction("framesStop") { () -> [String: Any] in
      MainActor.assumeIsolated { FrameWatch.shared.stop() }
    }.runOnQueue(.main)

    AsyncFunction("files") { () -> [[String: Any]] in
      WatchLog.shared.settle()
      return WatchLog.files().map { file in
        let bytes = (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
        return ["name": file.lastPathComponent, "uri": file.absoluteString, "bytes": bytes, "isCurrent": file == WatchLog.shared.file]
      }
    }

    Function("records") { WatchLog.shared.records }

    Function("record") { (on: Bool) in
      WatchLog.shared.records = on
      GoOutput.follow(on)
    }

    AsyncFunction("forget") { WatchLog.shared.forget() }

    AsyncFunction("zip") { try WatchLog.shared.zip().absoluteString }

    // Asks iOS for time to finish something after the app is left: about 30 seconds.
    AsyncFunction("stay") { (reason: String) -> Int in
      MainActor.assumeIsolated { self.stays.begin(reason) }
    }.runOnQueue(.main)

    AsyncFunction("leave") { (id: Int) in
      MainActor.assumeIsolated { self.stays.end(id) }
    }.runOnQueue(.main)
  }
}

@MainActor
private final class Stays {
  private var underWay: [Int: UIBackgroundTaskIdentifier] = [:]
  private var count = 0

  nonisolated init() {}

  func begin(_ reason: String) -> Int {
    count += 1
    let id = count
    underWay[id] = UIApplication.shared.beginBackgroundTask(withName: reason) { [weak self] in
      WatchLog.shared.note("stay.ran_out", ["reason": reason])
      MainActor.assumeIsolated { self?.end(id) }
    }
    return id
  }

  func end(_ id: Int) {
    guard let task = underWay.removeValue(forKey: id), task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
  }
}
