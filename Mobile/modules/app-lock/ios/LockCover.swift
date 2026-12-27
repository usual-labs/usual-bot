import Observation
import SwiftUI
import UIKit

/// Covers the app while it's locked, and whenever it goes to the background, so the app switcher's
/// picture shows no chats, lock or not. A window of its own above the app's, so it covers sheets and
/// alerts too. As `App/LockCover.swift` does it.
@MainActor
final class LockCover {
  static let shared = LockCover()

  let lock = AppLock(store: KeychainAppLockStore())
  var changed: (([String: Any]) -> Void)? { didSet { changed?(state) } }
  /// `light`, `dark` or the phone's own.
  var appearance = "" {
    didSet { windows.values.forEach { $0.overrideUserInterfaceStyle = style } }
  }
  private var windows: [ObjectIdentifier: UIWindow] = [:]
  private var isAway = false

  var state: [String: Any] {
    let method = switch AppLock.method {
    case .faceID: "faceID"
    case .touchID: "touchID"
    case .opticID: "opticID"
    case .password: "passcode"
    }
    return ["isOn": lock.isOn, "delay": lock.delay.rawValue, "isLocked": lock.isLocked, "method": method, "canAsk": lock.canAsk]
  }

  private var style: UIUserInterfaceStyle { appearance == "dark" ? .dark : appearance == "light" ? .light : .unspecified }

  func start() {
    observe(UIScene.willConnectNotification) { $0.update() }
    observe(UIScene.willEnterForegroundNotification) { $0.update() }
    observe(UIApplication.willResignActiveNotification) { cover in
      // Face ID's own sheet does this too.
      guard cover.lock.isOn, !cover.lock.isAsking else { return }
      cover.isAway = true
      cover.update()
    }
    observe(UIApplication.didEnterBackgroundNotification) { cover in
      cover.isAway = true
      cover.lock.wentAway()
      cover.update()
    }
    observe(UIApplication.didBecomeActiveNotification) { cover in
      cover.isAway = false
      cover.lock.cameBack()
      cover.update()
      Task { await cover.lock.askIfDue() }
    }
    watch()
  }

  private func observe(_ name: Notification.Name, _ run: @escaping @MainActor @Sendable (LockCover) -> Void) {
    NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
      MainActor.assumeIsolated { run(LockCover.shared) }
    }
  }

  private func watch() {
    withObservationTracking {
      _ = (lock.isLocked, lock.isOn, lock.delay)
    } onChange: {
      Task { @MainActor in
        let cover = LockCover.shared
        cover.update()
        cover.changed?(cover.state)
        cover.watch()
      }
    }
  }

  private func update() {
    let covered = isAway || lock.isLocked
    // The keyboard is a window above this one, and would show what you were typing.
    if lock.isLocked { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
    for scene in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }) {
      let window = windows[ObjectIdentifier(scene)] ?? makeWindow(on: scene)
      guard window.isHidden == covered else { continue }
      if covered {
        // Key, so VoiceOver reads the cover rather than the app beneath.
        window.makeKeyAndVisible()
      } else {
        window.isHidden = true
        scene.windows.first { $0 !== window && !$0.isHidden && $0.windowLevel == .normal }?.makeKey()
      }
    }
  }

  private func makeWindow(on scene: UIWindowScene) -> UIWindow {
    let window = UIWindow(windowScene: scene)
    window.windowLevel = .alert + 1
    window.overrideUserInterfaceStyle = style
    let host = UIHostingController(rootView: Cover(lock: lock))
    host.view.accessibilityViewIsModal = true
    window.rootViewController = host
    window.isHidden = true
    windows[ObjectIdentifier(scene)] = window
    return window
  }
}

/// For what shows a Bot's words without the app: Siri and Shortcuts.
@MainActor
public enum AppLockState {
  public static func isLocked() -> Bool {
    LockCover.shared.lock.refresh()
    return LockCover.shared.lock.isLocked
  }
}

/// The app's mark and Unlock, nothing of the chats.
private struct Cover: View {
  let lock: AppLock

  var body: some View {
    VStack(spacing: 28) {
      if let icon = Self.icon {
        Image(uiImage: icon).resizable().frame(width: 96, height: 96).clipShape(RoundedRectangle(cornerRadius: 22))
      }
      // Only while locked: the app switcher's cover over an open app has nothing to unlock.
      if lock.isLocked {
        Button("Unlock") { Task { await lock.unlock() } }
          .buttonStyle(.glassProminent)
          .controlSize(.large)
          .tint(.primary)
          .disabled(lock.isAsking)
        if !lock.canAsk {
          Text(Self.noPasscode).font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: 320)
        }
      }
    }
    .padding(16)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Color(uiColor: .systemBackground))
    .ignoresSafeArea()
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(lock.isLocked ? "Usual Bot is locked. Unlock" : "Usual Bot")
    .accessibilityHint(lock.isLocked && !lock.canAsk ? Self.noPasscode : "")
    .accessibilityAddTraits(lock.isLocked ? .isButton : [])
    .accessibilityAction {
      guard lock.isLocked else { return }
      Task { await lock.unlock() }
    }
  }

  private static let noPasscode = "This iPhone has no passcode, so Unlock doesn’t ask."

  private static let icon: UIImage? = {
    let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any]
    let names = (icons?["CFBundlePrimaryIcon"] as? [String: Any])?["CFBundleIconFiles"] as? [String]
    return names?.last.flatMap { UIImage(named: $0) }
  }()
}
