import Foundation

#if os(macOS)
    import AppKit
    import CoreGraphics
#endif

/// Whether you've stepped away from a device that still has the app in front. A Mac left with its
/// window focused would otherwise keep reading the chat on screen, and hold your iPhone's
/// notifications for it. An iPhone with the app open is in your hand: it locks itself when it isn't.
@MainActor
enum UserIdle {
    /// No input anywhere on this Mac for this long is away.
    static let after: TimeInterval = 60

    #if os(macOS)
        /// `kCGAnyInputEventType`, which Swift doesn't name.
        private static let anyInput = CGEventType(rawValue: ~0)!
        /// The screen is locked, the display asleep or the screen saver on: away at once.
        private static var screenOff: Set<String> = []
        private static var observers: [NSObjectProtocol] = []
    #endif

    static var isAway: Bool {
        #if os(macOS)
            #if DEBUG
                if pretendsAway { return true }
            #endif
            watchScreen()
            return !screenOff.isEmpty || seconds > after
        #else
            false
        #endif
    }

    #if os(macOS)
        /// Since your last input anywhere on this Mac, not only in the app.
        static var seconds: TimeInterval {
            CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: anyInput)
        }

        #if DEBUG
            /// `-UsualBotPretendAway YES` at launch: you count as away from this Mac the whole time,
            /// so the chat on screen stays unread and the gateway hears none open, without
            /// leaving the Mac idle for a minute. Debug builds only.
            static let pretendsAway = UserDefaults.standard.bool(forKey: "UsualBotPretendAway")
        #endif

        /// Starts listening for the screen going off and on, once.
        private static func watchScreen() {
            guard observers.isEmpty else { return }
            let workspace = NSWorkspace.shared.notificationCenter
            let distributed = DistributedNotificationCenter.default()
            func on(_ center: NotificationCenter, _ name: String, _ reason: String, off: Bool) {
                observers.append(
                    center.addObserver(forName: .init(name), object: nil, queue: .main) { _ in
                        MainActor.assumeIsolated {
                            if off { screenOff.insert(reason) } else { screenOff.remove(reason) }
                        }
                    })
            }
            on(workspace, NSWorkspace.screensDidSleepNotification.rawValue, "asleep", off: true)
            on(workspace, NSWorkspace.screensDidWakeNotification.rawValue, "asleep", off: false)
            on(distributed, "com.apple.screenIsLocked", "locked", off: true)
            on(distributed, "com.apple.screenIsUnlocked", "locked", off: false)
            on(distributed, "com.apple.screensaver.didstart", "saver", off: true)
            on(distributed, "com.apple.screensaver.didstop", "saver", off: false)
        }
    #endif
}
