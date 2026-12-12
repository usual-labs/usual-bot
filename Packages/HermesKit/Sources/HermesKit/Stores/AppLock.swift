import Foundation
import LocalAuthentication
import Observation
import Security
import Synchronization

/// Settings › Privacy's lock: off until you turn it on, then the app asks for Face ID, Touch ID
/// or the device's passcode or password when you come back to it after `delay`, and at each
/// launch. Only what's on screen locks: replies, notifications and the outbox carry on.
///
/// The app shell says when you leave and come back (`wentAway`, `cameBack`). It also locks by
/// itself once `delay` has passed while you're away, for a Mac window left visible behind another
/// app. Surfaces that open while the app is away, such as the Mac's ⌥Space panel, check
/// `refresh` first.
@MainActor
@Observable
public final class AppLock {
    /// How long you can be away before the app locks.
    public enum Delay: Int, CaseIterable, Identifiable, Sendable, Codable {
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
        didSet { save() }
    }
    /// Whether the app shows its cover instead of chats.
    public private(set) var isLocked: Bool
    /// The system is asking for Face ID, Touch ID or the passcode now.
    public private(set) var isAsking = false

    /// When you first left, while the lock is on and open. A monotonic clock that counts sleep,
    /// so neither a sleeping device nor a clock set back shortens the time away.
    @ObservationIgnored private var leftAt: ContinuousClock.Instant?
    /// Locks once `delay` has passed since `leftAt`.
    @ObservationIgnored private var timer: Task<Void, Never>?
    /// The next return asks to unlock by itself; after a cancel, only the Unlock button does.
    @ObservationIgnored private var asksOnReturn: Bool
    /// The setting couldn't be read at launch (the Keychain before the first unlock): locked to be
    /// safe, and read again on the next return.
    @ObservationIgnored private var readFailed = false
    @ObservationIgnored private let store: any AppLockStore
    @ObservationIgnored private let authenticate: @Sendable (String) async -> Bool
    @ObservationIgnored private let deviceCanAsk: @Sendable () -> Bool

    public init(
        store: any AppLockStore, authenticate: (@Sendable (String) async -> Bool)? = nil,
        isAvailable: (@Sendable () -> Bool)? = nil
    ) {
        self.store = store
        self.authenticate = authenticate ?? DeviceOwner.authenticate
        deviceCanAsk = isAvailable ?? { DeviceOwner.isAvailable }
        var saved: AppLockSettings?
        var failed = false
        do {
            saved = try store.load()
        } catch {
            saved = AppLockSettings(isOn: true, delay: .immediately)
            failed = true
        }
        readFailed = failed
        let on = saved?.isOn ?? false
        isOn = on
        delay = saved?.delay ?? .immediately
        // Every launch starts locked.
        isLocked = on
        asksOnReturn = on
    }

    /// What this device asks for.
    nonisolated public static var method: Method { DeviceOwner.method }

    /// Whether this device can ask at all: it has a passcode or login password.
    nonisolated public static var isAvailable: Bool { DeviceOwner.isAvailable }

    /// Whether Unlock asks anything. With no passcode set it opens without asking, as there's
    /// nothing to ask for, and the cover says so; removing the passcode took the passcode.
    public var canAsk: Bool { deviceCanAsk() }

    /// The app left the screen (iPhone) or stopped being the active app, or the screen slept
    /// (Mac). Time away counts from the first of these.
    public func wentAway(at now: ContinuousClock.Instant = .now) {
        // Asking takes the app off the screen for a moment itself.
        guard isOn, !isLocked, !isAsking, leftAt == nil else { return }
        leftAt = now
        scheduleLock()
    }

    /// Time away starts again from now, after you used the app from another one (the Mac's ⌥Space
    /// panel).
    public func restartAway(at now: ContinuousClock.Instant = .now) {
        guard isOn, !isLocked, !isAsking else { return }
        leftAt = now
        scheduleLock()
    }

    /// The app is back: it locks if you were away for `delay` or longer.
    public func cameBack(at now: ContinuousClock.Instant = .now) {
        if readFailed { readAgain() }
        refresh(at: now)
        leftAt = nil
        timer?.cancel()
        timer = nil
    }

    /// Locks if you've been away for `delay` or longer, for a surface opening while the app is
    /// still away.
    public func refresh(at now: ContinuousClock.Instant = .now) {
        guard isOn, !isLocked, let leftAt, now - leftAt >= .seconds(delay.rawValue) else { return }
        lock()
    }

    /// Runs `work` once you've unlocked, or now if the app isn't locked: a link that would open a
    /// sheet over the cover waits for you.
    public func afterUnlock(_ work: @escaping @MainActor () -> Void) {
        guard isLocked else { return work() }
        waiting.append(work)
    }

    @ObservationIgnored private var waiting: [@MainActor () -> Void] = []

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
        open()
        return true
    }

    public func turnOn() {
        guard !isOn else { return }
        isOn = true
        save()
    }

    /// Asks first, so someone else at the device can't turn it off.
    @discardableResult public func turnOff() async -> Bool {
        guard isOn else { return true }
        guard !isAsking, await check(String(localized: "turn off the lock")) else { return false }
        isOn = false
        save()
        open()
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
        timer?.cancel()
        timer = nil
    }

    private func open() {
        isLocked = false
        leftAt = nil
        timer?.cancel()
        timer = nil
        let work = waiting
        waiting = []
        for item in work { item() }
    }

    private func scheduleLock() {
        timer?.cancel()
        guard let leftAt else { return }
        let deadline = leftAt + .seconds(delay.rawValue)
        timer = Task { [weak self] in
            try? await Task.sleep(until: deadline, clock: .continuous)
            guard !Task.isCancelled else { return }
            self?.refresh()
        }
    }

    private func check(_ reason: String) async -> Bool {
        guard canAsk else { return true }
        isAsking = true
        defer { isAsking = false }
        return await authenticate(reason)
    }

    private func readAgain() {
        let saved: AppLockSettings?
        do {
            saved = try store.load()
        } catch {
            return
        }
        readFailed = false
        isOn = saved?.isOn ?? false
        delay = saved?.delay ?? .immediately
        if !isOn { open() }
    }

    private func save() {
        // Nothing to save over yet: the launch couldn't read what's there.
        guard !readFailed else { return }
        try? store.save(AppLockSettings(isOn: isOn, delay: delay))
    }
}

/// The lock's setting, as saved.
public struct AppLockSettings: Codable, Equatable, Sendable {
    public var isOn: Bool
    public var delay: AppLock.Delay
}

/// Where the lock's setting is kept.
public protocol AppLockStore: Sendable {
    /// `nil` when nothing was saved. Throws when it can't be read yet.
    func load() throws -> AppLockSettings?
    func save(_ settings: AppLockSettings) throws
}

/// The Keychain, not `UserDefaults`: a launch argument (`-appLock NO`) or `defaults write` would
/// turn a defaults setting off without asking. An item of its own, beside the gateway sign-in,
/// which this never reads or changes. This device only, readable after its first unlock.
public struct KeychainAppLockStore: AppLockStore {
    struct KeychainError: Error {
        let status: OSStatus
    }

    public init() {}

    public func load() throws -> AppLockSettings? {
        var query = Self.query
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw KeychainError(status: status) }
        return try JSONDecoder().decode(AppLockSettings.self, from: data)
    }

    public func save(_ settings: AppLockSettings) throws {
        let data = try JSONEncoder().encode(settings)
        var status = SecItemUpdate(
            Self.query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var item = Self.query
            item[kSecValueData as String] = data
            item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(item as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw KeychainError(status: status) }
    }

    private static var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Usual Bot app lock",
            kSecAttrAccount as String: "settings",
        ]
    }
}

/// Kept in memory only: the demo's and the tests'.
final class MemoryAppLockStore: AppLockStore {
    private let saved: Mutex<AppLockSettings?>

    init(_ settings: AppLockSettings? = nil) {
        saved = Mutex(settings)
    }

    func load() throws -> AppLockSettings? { saved.withLock { $0 } }
    func save(_ settings: AppLockSettings) throws { saved.withLock { $0 = settings } }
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
