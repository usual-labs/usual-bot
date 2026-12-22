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
    /// The main thread's time in turns, and how many, since `takeBusy`.
    private(set) var busy: Duration = .zero
    private(set) var turns = 0
    /// Turns aren't timed: an iPhone app that isn't active may be suspended in the middle of one.
    var isAway = false

    /// The run loop woke: a turn starts.
    mutating func woke(at now: Duration) {
        turnStarted = now
        told = false
    }

    /// The run loop is about to wait: how long the turn took, when that's a stall.
    mutating func slept(at now: Duration) -> Duration? {
        defer { turnStarted = nil }
        guard let started = turnStarted, !isAway else { return nil }
        let length = now - started
        busy += length
        turns += 1
        return length >= threshold ? length : nil
    }

    /// The app went to the background or came back: the turn running then may hold time the
    /// process was suspended, which isn't the main thread's. It counts for nothing.
    mutating func dropTurn() {
        turnStarted = nil
        told = true
    }

    /// The busy time and turns since the last take, for the minute's sample.
    mutating func takeBusy() -> (busy: Duration, turns: Int) {
        defer {
            busy = .zero
            turns = 0
        }
        return (busy, turns)
    }

    /// The watchdog's look: how long the turn has run, once per turn, when that's past `ongoing`.
    mutating func check(at now: Duration) -> Duration? {
        guard let started = turnStarted, !told, !isAway, now - started >= ongoing else { return nil }
        told = true
        return now - started
    }
}

/// Watches the main run loop while diagnostics record. An observer times each turn, on the main
/// thread, and reports a stall as the turn ends: nothing runs while the app is idle, as the run
/// loop is asleep. A watchdog on a utility queue looks once a second (with half a second's
/// leeway, so the system can fold it into other wake-ups) for a turn that has run past a second,
/// a hang still going, which the main thread can't report until it ends. The watchdog pauses while
/// the app isn't active: a hang then is still reported when it ends, and an idle Mac in the
/// background isn't woken each second.
///
/// The clock stops while the device sleeps (`SuspendingClock`), and the turn running as the app
/// goes to the background or comes back is dropped, so time away is never a stall.
final class StallWatch: @unchecked Sendable {
    // @unchecked: `observer`, `timer` and `paused` are only touched on the main thread; `detector`
    // is locked.
    private let detector = OSAllocatedUnfairLock(initialState: StallDetector())
    private let base = SuspendingClock.now
    private var observer: CFRunLoopObserver?
    private var timer: DispatchSourceTimer?
    private var paused = false
    /// The main thread, at the end of a turn that was a stall.
    private let stalled: @MainActor (Duration) -> Void
    /// The watchdog, during a turn running past a second.
    private let hanging: @Sendable (Duration) -> Void

    init(stalled: @escaping @MainActor (Duration) -> Void, hanging: @escaping @Sendable (Duration) -> Void) {
        self.stalled = stalled
        self.hanging = hanging
    }

    private var now: Duration { .now - base }

    /// Run-loop modes of tests' own, watched as well as the common ones.
    nonisolated(unsafe) static var alsoModes: [CFRunLoopMode] = []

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
        for mode in Self.alsoModes { CFRunLoopAddObserver(CFRunLoopGetMain(), observer, mode) }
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
        if let observer {
            CFRunLoopRemoveObserver(CFRunLoopGetMain(), observer, .commonModes)
            for mode in Self.alsoModes { CFRunLoopRemoveObserver(CFRunLoopGetMain(), observer, mode) }
        }
        observer = nil
        // A suspended source must be resumed before it's cancelled and let go.
        if paused { timer?.resume() }
        paused = false
        timer?.cancel()
        timer = nil
    }

    /// The app became active or stopped being: the turn now is dropped, and the watchdog runs
    /// only while active.
    @MainActor func active(_ isActive: Bool) {
        detector.withLock { detector in
            detector.dropTurn()
            // A Mac window still shows replies while another app is in front, so its turns count;
            // an iPhone app that isn't active is about to be suspended, or has been.
            #if os(iOS)
                detector.isAway = !isActive
            #endif
        }
        guard let timer, paused == isActive else { return }
        if isActive { timer.resume() } else { timer.suspend() }
        paused = !isActive
    }

    /// The main thread's time in turns and their count since the last call.
    func takeBusy() -> (busy: Duration, turns: Int) {
        detector.withLock { $0.takeBusy() }
    }
}
