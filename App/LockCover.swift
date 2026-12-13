#if os(iOS)
    import HermesKit
    import Observation
    import SwiftUI
    import UIKit
    import UsualUI

    /// Covers the app while it's locked (Settings › Privacy), and whenever it goes to the
    /// background, so the app switcher's picture shows no chats, lock or not. A window of its own
    /// above the app's, so it covers sheets and alerts too; the app beneath keeps running, and
    /// replies, notifications and the outbox carry on.
    @MainActor
    final class LockCover {
        private let lock: AppLock
        private var windows: [ObjectIdentifier: UIWindow] = [:]
        /// Out of sight, or on the way: covered for the app switcher.
        private var isAway = false
        private var observers: [NSObjectProtocol] = []

        init(lock: AppLock) {
            self.lock = lock
            // A launch may already be locked: covered as soon as there's a scene, before its
            // first frame.
            observe(UIScene.willConnectNotification) { $0.update() }
            observe(UIScene.willEnterForegroundNotification) { $0.update() }
            observe(UIApplication.willResignActiveNotification) { $0.resignedActive() }
            // Synchronously, before iOS takes the app switcher's picture.
            observe(UIApplication.didEnterBackgroundNotification) { $0.enteredBackground() }
            observe(UIApplication.didBecomeActiveNotification) { $0.becameActive() }
            watch()
        }

        private func observe(_ name: Notification.Name, _ run: @escaping @MainActor @Sendable (LockCover) -> Void) {
            observers.append(
                NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                    MainActor.assumeIsolated {
                        guard let self else { return }
                        run(self)
                    }
                })
        }

        /// Control Center, a call or the app switcher: with the lock on, covered at once on iPhone,
        /// as the switcher shows the app as it is. Not while asking: Face ID's own sheet does this
        /// too. On iPad another app beside this one takes the focus while this one stays on screen,
        /// so it isn't covered then: the time away starts, and the lock covers it once that's up.
        private func resignedActive() {
            guard lock.isOn, !lock.isAsking else { return }
            if UIDevice.current.userInterfaceIdiom == .pad {
                lock.wentAway()
                return
            }
            isAway = true
            update()
        }

        private func enteredBackground() {
            isAway = true
            lock.wentAway()
            update()
        }

        private func becameActive() {
            isAway = false
            lock.cameBack()
            update()
            Task { await lock.askIfDue() }
        }

        private func watch() {
            withObservationTracking {
                _ = lock.isLocked
            } onChange: { [weak self] in
                Task { @MainActor in
                    self?.update()
                    self?.watch()
                }
            }
        }

        private func update() {
            let covered = isAway || lock.isLocked
            if lock.isLocked {
                // The keyboard is a window above this one, and would show what you were typing.
                UIApplication.shared.sendAction(
                    #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
            }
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
            let host = UIHostingController(rootView: AppLockCover(lock: lock).appPreferences())
            host.view.accessibilityViewIsModal = true
            window.rootViewController = host
            window.isHidden = true
            windows[ObjectIdentifier(scene)] = window
            return window
        }
    }
#endif
