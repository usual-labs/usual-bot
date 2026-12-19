import HermesKit
import QuartzCore
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// Timings to the frame that shows a change (`Trace`, category `perf`): from a click, a key or the
/// app turning active to the end of the run-loop turn whose frame went to the screen. Cheap enough
/// to stay on in Release; every line holds durations and counts only.
@MainActor public enum FrameMark {
    /// Runs `work` once the frame being built now has been handed to the screen: after Core
    /// Animation's commit, at the end of this turn of the main run loop, or the next one if this
    /// turn's commit has already run. One observer, added once, that stays: one added during the
    /// turn's update would only hear the next turn.
    public static func afterCommit(_ work: @escaping @MainActor () -> Void) {
        installIfNeeded()
        waiting.append(work)
    }

    /// Logs `name` with `ms=` from `start` (a `CACurrentMediaTime()`; the event being handled, or
    /// now, without one) to the end of the frame that shows it, then `fields`, worked out then.
    public static func untilFrame(
        _ name: String, from start: CFTimeInterval? = nil, fields: @escaping @MainActor () -> String = { "" }
    ) {
        let start = start ?? eventTime()
        let rowsBefore = PerfCounts.rowBodies
        afterCommit {
            let ms = Int(((CACurrentMediaTime() - start) * 1000).rounded())
            Trace.event(
                name,
                Trace.fields(
                    "ms=\(ms)", "kept=\(PerfCounts.keptChats)", "row_bodies=\(PerfCounts.rowBodies - rowsBefore)",
                    fields()))
        }
    }

    /// When the click or key being handled happened, or now: a change made in its update starts
    /// timing from it, so the time the update took counts.
    static func eventTime() -> CFTimeInterval {
        let now = CACurrentMediaTime()
        #if os(macOS)
            // Event timestamps count from the same boot as `CACurrentMediaTime()`. One older than
            // half a second didn't cause this change: a bench or the gateway did.
            if let event = NSApp?.currentEvent, Self.inputs.contains(event.type), now - event.timestamp < 0.5 {
                return min(event.timestamp, now)
            }
        #endif
        return now
    }

    #if os(macOS)
        private static let inputs: Set<NSEvent.EventType> = [.leftMouseDown, .leftMouseUp, .keyDown, .rightMouseDown]
    #endif

    private static var waiting: [@MainActor () -> Void] = []
    private static var observer: CFRunLoopObserver?

    private static func installIfNeeded() {
        guard observer == nil else { return }
        // Core Animation commits at order 2,000,000 before the run loop waits; this comes after.
        let observer = CFRunLoopObserverCreateWithHandler(
            nil, CFRunLoopActivity.beforeWaiting.rawValue, true, 2_000_001
        ) { _, _ in
            MainActor.assumeIsolated { FrameMark.runWaiting() }
        }
        CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
        self.observer = observer
    }

    private static func runWaiting() {
        guard !waiting.isEmpty else { return }
        let due = waiting
        waiting = []
        for work in due { work() }
    }
}

/// Counts for the timing marks: plain integers, so counting costs nothing worth turning off.
@MainActor public enum PerfCounts {
    /// Message rows whose body has run since launch (`MessageRow`).
    public internal(set) static var rowBodies = 0
    /// The chats kept built in the window (`RecentChats`), the one on screen with them.
    public internal(set) static var keptChats = 0
    #if DEBUG
        /// Tests: each message's body runs, by its item's ID.
        static var rowBodiesByItem: [Int: Int] = [:]
    #endif

    static func rowBodyRan(_ item: Int) {
        rowBodies += 1
        #if DEBUG
            rowBodiesByItem[item, default: 0] += 1
        #endif
    }
}
