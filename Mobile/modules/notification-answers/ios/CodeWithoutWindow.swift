import Expo
import ExpoModulesCore
import EXUpdates
import React

/// Starts the app's code with no window. Expo starts it as a window opens (`ExpoAppSceneDelegate`),
/// and its updates stop the app when there's none (`ExpoUpdatesReactDelegateHandler.getWindow`). A
/// window that opens later finds this code running and draws in it.
@MainActor
final class CodeWithoutWindow: NSObject {
  static let shared = CodeWithoutWindow()

  func start() {
    // A window is opening, or has: Expo starts the code for it.
    guard UIApplication.shared.connectedScenes.isEmpty, !isRunning else { return }
    AppController.initializeWithoutStarting()
    let updates = AppController.sharedInstance
    guard updates.isActiveController else { return run() }
    if updates.isStarted {
      if updates.launchAssetUrl() != nil { run() }
      return
    }
    // The updates know which screens are newest only once they've looked.
    updates.delegate = self
    updates.start()
  }

  /// By name: Swift doesn't see the property, whose type is C++.
  private var isRunning: Bool {
    factory?.rootViewFactory.value(forKey: "reactHost") != nil
  }

  private var factory: RCTReactNativeFactory? {
    (UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider)?.reactNativeFactory
  }

  private func run() {
    guard let factory else { return }
    // A release build's React Native has no developer menu, and gives nothing for its settings.
    factory.rootViewFactory.initializeReactHost(
      launchOptions: nil, bundleConfiguration: .default(),
      devMenuConfiguration: RCTDevMenuConfiguration.default() ?? RCTDevMenuConfiguration())
  }

  private func updatesStarted(_ controller: AppControllerInterface, success: Bool) {
    guard !UIApplication.shared.connectedScenes.isEmpty else { return run() }
    guard !isRunning else { return }
    // A window opened meanwhile and waits for this, which only the delegate hears.
    for handler in ExpoAppDelegateSubscriberRepository.reactDelegateHandlers {
      (handler as? AppControllerDelegate)?.appController(controller, didStartWithSuccess: success)
    }
  }
}

extension CodeWithoutWindow: AppControllerDelegate {
  nonisolated func appController(_ appController: AppControllerInterface, didStartWithSuccess success: Bool) {
    MainActor.assumeIsolated { updatesStarted(appController, success: success) }
  }
}
