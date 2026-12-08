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

        func answer(_ yes: Bool) { answers.withLock { $0 = yes } }
        var count: Int { asked.withLock { $0 } }

        func authenticate(_ reason: String) async -> Bool {
            asked.withLock { $0 += 1 }
            return answers.withLock { $0 }
        }
    }

    private func freshDefaults() -> UserDefaults { UserDefaults(suiteName: UUID().uuidString)! }

    private func makeLock(on: Bool = true, delay: AppLock.Delay = .oneMinute, device: Device = Device()) -> AppLock {
        let defaults = freshDefaults()
        defaults.set(on, forKey: AppLock.isOnKey)
        defaults.set(delay.rawValue, forKey: AppLock.delayKey)
        return AppLock(defaults: defaults, authenticate: { await device.authenticate($0) })
    }

    @Test func offByDefaultAndNeverLocks() {
        let lock = AppLock(defaults: freshDefaults(), authenticate: { _ in true })
        #expect(!lock.isOn)
        #expect(!lock.isLocked)
        #expect(lock.delay == .immediately)
        lock.wentAway(at: .distantPast)
        lock.cameBack()
        #expect(!lock.isLocked)
    }

    @Test func launchStartsLockedWhileOn() {
        #expect(makeLock().isLocked)
        #expect(!makeLock(on: false).isLocked)
    }

    @Test func locksOnlyAfterTheDelay() async {
        let lock = makeLock()
        await lock.unlock()
        let left = Date(timeIntervalSince1970: 1000)
        lock.wentAway(at: left)
        lock.cameBack(at: left.addingTimeInterval(59))
        #expect(!lock.isLocked)
        lock.wentAway(at: left)
        lock.cameBack(at: left.addingTimeInterval(60))
        #expect(lock.isLocked)
    }

    @Test func immediatelyLocksOnAnyReturn() async {
        let lock = makeLock(delay: .immediately)
        await lock.unlock()
        let now = Date()
        lock.wentAway(at: now)
        lock.cameBack(at: now)
        #expect(lock.isLocked)
    }

    @Test func refreshLocksWhileStillAway() async {
        let lock = makeLock(delay: .fifteenMinutes)
        await lock.unlock()
        let left = Date(timeIntervalSince1970: 1000)
        lock.wentAway(at: left)
        lock.refresh(at: left.addingTimeInterval(899))
        #expect(!lock.isLocked)
        lock.refresh(at: left.addingTimeInterval(900))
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

    @Test func settingsAreSaved() async {
        let defaults = freshDefaults()
        let lock = AppLock(defaults: defaults, authenticate: { _ in true })
        lock.turnOn()
        lock.delay = .oneHour
        let again = AppLock(defaults: defaults, authenticate: { _ in true })
        #expect(again.isOn)
        #expect(again.delay == .oneHour)
        #expect(again.isLocked)
    }

    @Test func theDemoLockIsNotSaved() {
        let defaults = freshDefaults()
        let lock = AppLock(defaults: defaults, authenticate: { _ in true })
        lock.lockForDemo()
        #expect(lock.isLocked)
        #expect(!AppLock(defaults: defaults, authenticate: { _ in true }).isOn)
    }
}
