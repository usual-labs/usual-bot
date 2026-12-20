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
    /// No input anywhere on this Mac for this long: you aren't using it, so it no longer hears
    /// first (presence's `active`).
    nonisolated static let after: TimeInterval = 60
    /// No input for this long: you aren't reading the chat on screen either. Longer than `after`, as
    /// you may send a message, sit back and watch the reply come in without touching anything.
    nonisolated static let readingAfter: TimeInterval = 120

    /// How long since your last input, and whether the screen is off (locked, the display asleep or
    /// the screen saver on), which counts as away at once.
    struct State: Equatable, Sendable {
        var seconds: TimeInterval
        var screenOff = false

        /// At the device: an iPhone's always, and what tests start from.
        static let here = State(seconds: 0)

        /// Not using this device: it doesn't hear first.
        var isAway: Bool { screenOff || seconds > UserIdle.after }
        /// Not reading the chat on screen: it isn't marked read, and the gateway hears none open.
        var isAwayFromReading: Bool { screenOff || seconds > UserIdle.readingAfter }
    }

    static var now: State {
        #if os(macOS)
            #if DEBUG
                if pretendsAway { return State(seconds: .infinity, screenOff: true) }
            #endif
            watchScreen()
            let idle = seconds
            screen.looked(idleSeconds: idle, isLocked: isLocked)
            return State(seconds: idle, screenOff: screen.isOff)
        #else
            .here
        #endif
    }

    static var isAway: Bool { now.isAway }
    static var isAwayFromReading: Bool { now.isAwayFromReading }

    #if os(macOS)
        /// `kCGAnyInputEventType`, which Swift doesn't name.
        private static let anyInput = CGEventType(rawValue: ~0)!
        private static var screen = ScreenOff()
        private static var observers: [NSObjectProtocol] = []

        /// Since your last input anywhere on this Mac, not only in the app.
        static var seconds: TimeInterval {
            CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: anyInput)
        }

        /// Whether the session's screen is locked now, asked rather than heard.
        private static func isLocked() -> Bool {
            let session = CGSessionCopyCurrentDictionary() as? [String: Any]
            return session?["CGSSessionScreenIsLocked"] as? Bool ?? false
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
            func on(_ center: NotificationCenter, _ name: String, _ reason: ScreenOff.Reason, off: Bool) {
                observers.append(
                    center.addObserver(forName: .init(name), object: nil, queue: .main) { _ in
                        MainActor.assumeIsolated { screen.went(reason, off: off) }
                    })
            }
            on(workspace, NSWorkspace.screensDidSleepNotification.rawValue, .asleep, off: true)
            on(workspace, NSWorkspace.screensDidWakeNotification.rawValue, .asleep, off: false)
            on(distributed, "com.apple.screenIsLocked", .locked, off: true)
            on(distributed, "com.apple.screenIsUnlocked", .locked, off: false)
            on(distributed, "com.apple.screensaver.didstart", .saver, off: true)
            on(distributed, "com.apple.screensaver.didstop", .saver, off: false)
        }
    #endif
}

/// Why the screen is off, from what macOS said. Its notifications don't always come in pairs (the
/// screen saver giving way to the lock, a wake that's missed), so they aren't trusted to say the
/// screen is back: any input after it went off asks the real state again. Away always ends.
struct ScreenOff: Sendable {
    enum Reason: Sendable {
        case locked, asleep, saver
    }

    private(set) var reasons: Set<Reason> = []
    /// The idle time at the last look since the screen went off; `nil` until there's been one.
    private var lastSeconds: TimeInterval?

    var isOff: Bool { !reasons.isEmpty }

    mutating func went(_ reason: Reason, off: Bool) {
        if off {
            if reasons.isEmpty { lastSeconds = nil }
            reasons.insert(reason)
        } else if reason == .saver {
            reasons.remove(.saver)
        } else {
            // Unlocked or awake: neither the screen saver nor a sleeping display is still there.
            reasons.remove(reason)
            reasons.subtract([.saver, .asleep])
        }
    }

    /// The idle time now. Less than at the last look means input came since: the screen is on,
    /// so only a lock that's really there stays.
    mutating func looked(idleSeconds: TimeInterval, isLocked: () -> Bool) {
        defer { lastSeconds = isOff ? idleSeconds : nil }
        guard isOff, let lastSeconds, idleSeconds < lastSeconds else { return }
        reasons = isLocked() ? [.locked] : []
    }
}
