import Foundation
import LocalAuthentication
import Observation

/// Settings › Privacy's lock: off until you turn it on, then the app asks for Face ID, Touch ID
/// or the device's passcode or password when you come back to it after `delay`, and at each
/// launch. Only what's on screen locks: replies, notifications and the outbox carry on.
///
/// The app shell says when you leave and come back (`wentAway`, `cameBack`); surfaces that open
/// while the app is away, such as the Mac's ⌥Space panel, check `refresh` first.
@MainActor
@Observable
public final class AppLock {
    /// How long you can be away before the app locks.
    public enum Delay: Int, CaseIterable, Identifiable, Sendable {
        case immediately = 0
        case oneMinute = 60
        case fifteenMinutes = 900
        case oneHour = 3600

        public var id: Int { rawValue }
    }

    /// What the device asks for, which names the setting.
    public enum Method: Sendable {
        case faceID, touchID, opticID
        /// No biometrics set up: the passcode (iPhone) or the login password (Mac).
        case password
    }

    public private(set) var isOn: Bool
    public var delay: Delay {
        didSet { defaults.set(delay.rawValue, forKey: Self.delayKey) }
    }
    /// Whether the app shows its cover instead of chats.
    public private(set) var isLocked: Bool
    /// The system is asking for Face ID, Touch ID or the passcode now.
    public private(set) var isAsking = false

    /// When you left, while the lock is on and open.
    @ObservationIgnored private var leftAt: Date?
    /// The next return asks to unlock by itself; after a cancel, only the Unlock button does.
    @ObservationIgnored private var asksOnReturn: Bool
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let authenticate: @Sendable (String) async -> Bool
    /// The demo unlocks without asking where the device has no passcode, such as a fresh Simulator.
    @ObservationIgnored var unlocksWithoutPasscode = false

    nonisolated public static let isOnKey = "appLock"
    nonisolated public static let delayKey = "appLockDelay"

    public init(defaults: UserDefaults, authenticate: (@Sendable (String) async -> Bool)? = nil) {
        self.defaults = defaults
        self.authenticate = authenticate ?? DeviceOwner.authenticate
        let on = defaults.bool(forKey: Self.isOnKey)
        isOn = on
        delay = Delay(rawValue: defaults.integer(forKey: Self.delayKey)) ?? .immediately
        // Every launch starts locked.
        isLocked = on
        asksOnReturn = on
    }

    /// What this device asks for.
    nonisolated public static var method: Method { DeviceOwner.method }

    /// Whether this device can ask at all: it has a passcode or login password.
    nonisolated public static var isAvailable: Bool { DeviceOwner.isAvailable }

    /// The app left the screen (iPhone) or stopped being the active app (Mac).
    public func wentAway(at now: Date = .now) {
        // Asking takes the app off the screen for a moment itself.
        guard isOn, !isLocked, !isAsking else { return }
        leftAt = now
    }

    /// The app is back: it locks if you were away for `delay` or longer.
    public func cameBack(at now: Date = .now) {
        refresh(at: now)
        leftAt = nil
    }

    /// Locks if you've been away for `delay` or longer, for a surface opening while the app is
    /// still away.
    public func refresh(at now: Date = .now) {
        guard isOn, !isLocked, let leftAt, now.timeIntervalSince(leftAt) >= TimeInterval(delay.rawValue) else {
            return
        }
        lock()
    }

    /// Asks to unlock, once per lock: a cancel leaves the cover and its Unlock button.
    public func askIfDue() async {
        guard asksOnReturn, isLocked else { return }
        asksOnReturn = false
        _ = await unlock()
    }

    /// Asks for Face ID, Touch ID or the passcode, and opens on success. A failure or a cancel
    /// leaves it locked; the system handles repeated failures itself.
    @discardableResult public func unlock() async -> Bool {
        guard isLocked else { return true }
        guard !isAsking else { return false }
        guard await check(String(localized: "show your chats")) else { return false }
        isLocked = false
        leftAt = nil
        return true
    }

    public func turnOn() {
        guard !isOn else { return }
        isOn = true
        defaults.set(true, forKey: Self.isOnKey)
    }

    /// Asks first, so someone else at the device can't turn it off.
    @discardableResult public func turnOff() async -> Bool {
        guard isOn else { return true }
        guard !isAsking, await check(String(localized: "turn off the lock")) else { return false }
        isOn = false
        isLocked = false
        leftAt = nil
        defaults.set(false, forKey: Self.isOnKey)
        return true
    }

    /// For screenshots: on and locked, without saving that it's on.
    public func lockForDemo() {
        isOn = true
        lock()
    }

    private func lock() {
        isLocked = true
        asksOnReturn = true
        leftAt = nil
    }

    private func check(_ reason: String) async -> Bool {
        if unlocksWithoutPasscode, !Self.isAvailable { return true }
        isAsking = true
        defer { isAsking = false }
        return await authenticate(reason)
    }
}

/// The device owner's check, from LocalAuthentication: Face ID, Touch ID or Optic ID, falling back
/// to the passcode or login password.
enum DeviceOwner {
    @Sendable static func authenticate(_ reason: String) async -> Bool {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return false }
        do {
            return try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
        } catch {
            return false
        }
    }

    static var isAvailable: Bool {
        LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    }

    static var method: AppLock.Method {
        let context = LAContext()
        // `biometryType` is set by asking, even when no face or finger is enrolled yet.
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        switch context.biometryType {
        case .faceID: return .faceID
        case .touchID: return .touchID
        case .opticID: return .opticID
        default: return .password
        }
    }
}
