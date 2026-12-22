import CoreFoundation
import Foundation
import os

/// When the main thread was busy for one stretch: from the run loop waking to it waiting again.
/// Times are offsets from any fixed point, so tests pass their own.
struct StallDetector: Sendable {
    /// A turn this long or longer is a stall.
    var threshold: Duration = .milliseconds(100)
    /// The watchdog's word for a turn still running: a hang it can see while it lasts.
    var ongoing: Duration = .seconds(1)
    private(set) var turnStarted: Duration?
    /// The watchdog already logged this turn.
    private var told = false

    /// The run loop woke: a turn starts.
    mutating func woke(at now: Duration) {
        turnStarted = now
        told = false
    }

    /// The run loop is about to wait: how long the turn took, when that's a stall.
    mutating func slept(at now: Duration) -> Duration? {
        defer { turnStarted = nil }
        guard let started = turnStarted else { return nil }
        let length = now - started
        return length >= threshold ? length : nil
    }

    /// The watchdog's look: how long the turn has run, once per turn, when that's past `ongoing`.
    mutating func check(at now: Duration) -> Duration? {
        guard let started = turnStarted, !told, now - started >= ongoing else { return nil }
        told = true
        return now - started
    }
}

/// Watches the main run loop while diagnostics record. An observer times each turn, on the main
/// thread, and reports a stall as the turn ends: nothing runs while the app is idle, as the run
/// loop is asleep. A watchdog on a utility queue looks once a second (with half a second's
/// leeway, so the system can fold it into other wake-ups) for a turn that has run past a second,
/// a hang still going, which the main thread can't report until it ends.
final class StallWatch: @unchecked Sendable {
    // @unchecked: `observer` and `timer` are only touched on the main thread; `detector` is locked.
    private let detector = OSAllocatedUnfairLock(initialState: StallDetector())
    private let base = ContinuousClock.now
    private var observer: CFRunLoopObserver?
    private var timer: DispatchSourceTimer?
    /// The main thread, at the end of a turn that was a stall.
    private let stalled: @MainActor (Duration) -> Void
    /// The watchdog, during a turn running past a second.
    private let hanging: @Sendable (Duration) -> Void

    init(stalled: @escaping @MainActor (Duration) -> Void, hanging: @escaping @Sendable (Duration) -> Void) {
        self.stalled = stalled
        self.hanging = hanging
    }

    private var now: Duration { .now - base }

    @MainActor func start() {
        guard observer == nil else { return }
        let activities = CFRunLoopActivity.afterWaiting.rawValue | CFRunLoopActivity.beforeWaiting.rawValue
        // Last of everything before the wait, so the turn's Core Animation commit counts.
        let observer = CFRunLoopObserverCreateWithHandler(nil, activities, true, Int.max) { [weak self] _, activity in
            guard let self else { return }
            let now = self.now
            if activity == .afterWaiting {
                detector.withLock { $0.woke(at: now) }
            } else if let length = detector.withLock({ $0.slept(at: now) }) {
                MainActor.assumeIsolated { self.stalled(length) }
            }
        }
        CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
        self.observer = observer
        let timer = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
        timer.schedule(deadline: .now() + 1, repeating: 1, leeway: .milliseconds(500))
        // `@Sendable`, so it isn't taken for the main actor's, which `start` is: it runs off it.
        timer.setEventHandler { @Sendable [weak self] in
            guard let self else { return }
            let now = self.now
            if let length = detector.withLock({ $0.check(at: now) }) { hanging(length) }
        }
        timer.resume()
        self.timer = timer
    }

    @MainActor func stop() {
        if let observer { CFRunLoopRemoveObserver(CFRunLoopGetMain(), observer, .commonModes) }
        observer = nil
        timer?.cancel()
        timer = nil
    }
}
