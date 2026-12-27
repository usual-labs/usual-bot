import ExpoModulesCore
import UIKit

/// The lock itself is the Usual Bot app's own (`AppLock.swift`, copied at install). This covers the
/// screen for it, and tells the app's code.
public final class AppLockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppLock")
    Events("onChange")

    OnCreate { [weak self] in
      let tell = { (state: [String: Any]) -> Void in self?.sendEvent("onChange", state) }
      DispatchQueue.main.async { LockCover.shared.changed = tell }
    }

    AsyncFunction("state") { () -> [String: Any] in
      MainActor.assumeIsolated { LockCover.shared.state }
    }.runOnQueue(.main)

    AsyncFunction("turnOn") { MainActor.assumeIsolated { LockCover.shared.lock.turnOn() } }.runOnQueue(.main)

    AsyncFunction("turnOff") { () async -> Bool in await LockCover.shared.lock.turnOff() }

    AsyncFunction("setDelay") { (seconds: Int) in
      MainActor.assumeIsolated { LockCover.shared.lock.delay = AppLock.Delay(rawValue: seconds) ?? .immediately }
    }.runOnQueue(.main)

    // The cover's colours follow Theme in Settings, which iOS can't know.
    AsyncFunction("setAppearance") { (appearance: String) in
      MainActor.assumeIsolated { LockCover.shared.appearance = appearance }
    }.runOnQueue(.main)
  }
}

public final class AppLockSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    LockCover.shared.start()
    return true
  }
}
