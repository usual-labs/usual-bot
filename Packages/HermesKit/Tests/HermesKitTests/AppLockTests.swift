import Foundation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
struct AppLockTests {
    /// How many times the device was asked, and what it answers.
    final class Device: Sendable {
        let answers = Mutex(true)
        let asked = Mutex(0)
        let hasPasscode = Mutex(true)

        func answer(_ yes: Bool) { answers.withLock { $0 = yes } }
        var count: Int { asked.withLock { $0 } }

        func authenticate(_ reason: String) async -> Bool {
            asked.withLock { $0 += 1 }
            return answers.withLock { $0 }
        }
    }

    /// A store that can't be read yet, as the Keychain before the device's first unlock.
    final class UnreadableStore: AppLockStore {
        struct NotYet: Error {}
        let readable = Mutex(false)
        let settings: AppLockSettings

        init(_ settings: AppLockSettings) { self.settings = settings }

        func load() throws -> AppLockSettings? {
            guard readable.withLock({ $0 }) else { throw NotYet() }
            return settings
        }

        func save(_ settings: AppLockSettings) throws {}
    }

    private func makeLock(
        on: Bool = true, delay: AppLock.Delay = .oneMinute, device: Device = Device(),
        store: (any AppLockStore)? = nil
    ) -> AppLock {
        AppLock(
            store: store ?? MemoryAppLockStore(AppLockSettings(isOn: on, delay: delay)),
            authenticate: { await device.authenticate($0) },
            isAvailable: { device.hasPasscode.withLock { $0 } })
    }

    private let start = ContinuousClock.now

    @Test func offByDefaultAndNeverLocks() {
        let lock = makeLock(store: MemoryAppLockStore())
        #expect(!lock.isOn)
        #expect(!lock.isLocked)
        #expect(lock.delay == .immediately)
        lock.wentAway(at: start)
        lock.cameBack(at: start + .seconds(7200))
        #expect(!lock.isLocked)
    }

    @Test func launchStartsLockedWhileOn() {
        #expect(makeLock().isLocked)
        #expect(!makeLock(on: false).isLocked)
    }

    @Test func locksOnlyAfterTheDelay() async {
        let lock = makeLock()
        await lock.unlock()
        lock.wentAway(at: start)
        lock.cameBack(at: start + .seconds(59))
        #expect(!lock.isLocked)
        lock.wentAway(at: start)
        lock.cameBack(at: start + .seconds(60))
        #expect(lock.isLocked)
    }

    @Test func immediatelyLocksOnAnyReturn() async {
        let lock = makeLock(delay: .immediately)
        await lock.unlock()
        lock.wentAway(at: start)
        lock.cameBack(at: start)
        #expect(lock.isLocked)
    }

    @Test func timeAwayCountsFromTheFirstTimeYouLeft() async {
        let lock = makeLock(delay: .fifteenMinutes)
        await lock.unlock()
        // Left at 10:00, the screen slept at 10:10, back at 10:21.
        lock.wentAway(at: start)
        lock.wentAway(at: start + .seconds(600))
        lock.cameBack(at: start + .seconds(1260))
        #expect(lock.isLocked)
    }

    @Test func usingThePanelStartsTheTimeAgain() async {
        let lock = makeLock(delay: .fifteenMinutes)
        await lock.unlock()
        lock.wentAway(at: start)
        lock.restartAway(at: start + .seconds(600))
        lock.refresh(at: start + .seconds(1260))
        #expect(!lock.isLocked)
        lock.refresh(at: start + .seconds(1500))
        #expect(lock.isLocked)
    }

    @Test func refreshLocksWhileStillAway() async {
        let lock = makeLock(delay: .fifteenMinutes)
        await lock.unlock()
        lock.wentAway(at: start)
        lock.refresh(at: start + .seconds(899))
        #expect(!lock.isLocked)
        lock.refresh(at: start + .seconds(900))
        #expect(lock.isLocked)
    }

    @Test func locksByItselfOnceTheTimeIsUp() async throws {
        let lock = makeLock(delay: .immediately)
        await lock.unlock()
        lock.wentAway()
        // The timer's deadline is already past, so it fires at once; the wait is generous, so a
        // busy suite doesn't fail it.
        for _ in 0..<500 where !lock.isLocked { try await Task.sleep(for: .milliseconds(10)) }
        #expect(lock.isLocked)
    }

    @Test func aFailedOrCancelledAskStaysLocked() async {
        let device = Device()
        device.answer(false)
        let lock = makeLock(device: device)
        #expect(await lock.unlock() == false)
        #expect(lock.isLocked)
        device.answer(true)
        #expect(await lock.unlock())
        #expect(!lock.isLocked)
    }

    @Test func withNoPasscodeUnlockOpensWithoutAsking() async {
        let device = Device()
        device.answer(false)
        device.hasPasscode.withLock { $0 = false }
        let lock = makeLock(device: device)
        #expect(!lock.canAsk)
        #expect(await lock.unlock())
        #expect(device.count == 0)
    }

    @Test func asksByItselfOncePerLock() async {
        let device = Device()
        device.answer(false)
        let lock = makeLock(device: device)
        await lock.askIfDue()
        // Cancelled: coming back again (Face ID's sheet left and returned) doesn't ask again.
        await lock.askIfDue()
        #expect(device.count == 1)
        #expect(lock.isLocked)
    }

    @Test func linksWaitForTheUnlock() async {
        let lock = makeLock()
        // A class, as an escaping closure can't capture a `Mutex` itself.
        let opened = Device()
        lock.afterUnlock { _ = opened.asked.withLock { $0 += 1 } }
        #expect(opened.count == 0)
        await lock.unlock()
        #expect(opened.count == 1)
        lock.afterUnlock { _ = opened.asked.withLock { $0 += 1 } }
        #expect(opened.count == 2)
    }

    @Test func turningOffAsksFirst() async {
        let device = Device()
        device.answer(false)
        let lock = makeLock(device: device)
        #expect(await lock.turnOff() == false)
        #expect(lock.isOn)
        device.answer(true)
        #expect(await lock.turnOff())
        #expect(!lock.isOn)
        #expect(!lock.isLocked)
    }

    @Test func settingsAreSaved() {
        let store = MemoryAppLockStore()
        let lock = makeLock(store: store)
        lock.turnOn()
        lock.delay = .oneHour
        let again = makeLock(store: store)
        #expect(again.isOn)
        #expect(again.delay == .oneHour)
        #expect(again.isLocked)
    }

    @Test func anUnreadableSettingLocksUntilItCanBeRead() {
        let store = UnreadableStore(AppLockSettings(isOn: false, delay: .immediately))
        let lock = makeLock(store: store)
        #expect(lock.isLocked)
        store.readable.withLock { $0 = true }
        lock.cameBack()
        #expect(!lock.isOn)
        #expect(!lock.isLocked)
    }

    @Test func theDemoLockIsNotSaved() {
        let store = MemoryAppLockStore()
        let lock = makeLock(store: store)
        lock.lockForDemo()
        #expect(lock.isLocked)
        #expect(!makeLock(store: store).isOn)
    }
}
