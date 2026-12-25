import HermesKit
import QuartzCore
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// Timings to the frame that shows a change (`Trace`, category `perf`): from a click, a key or the
/// app turning active to the end of the run-loop turn whose frame went to the screen. Cheap enough
/// to stay on in Release; every line holds durations and counts only (`ms`, `kept`, `row_bodies`).
///
/// - `app.active`, `app.resign` (Mac): from AppKit's will-become or will-resign active.
/// - `chat.switch`: from the click or key that changed the open chat, or from the change.
/// - `panel.profile_open`, `panel.profile_close` (Mac): the toggle's own update, from the click or
///   key to the first frame after it. The slide starts a turn later (`SlideClock`), so this isn't
///   the first frame that has moved; `USUALBOT_PANEL_BENCH` measures that. Only a toggle marks: going
///   from a room to a chat with the profile already open shows it with no mark.
/// - `sidebar.fold`, `sidebar.unfold` (Mac): from the click or key, or from the change when a resize folded it.
/// - `view.zoom` (Mac): from ⌘+, ⌘− or ⌘0 to the first frame at the new level, with the level.
///
/// Each line also counts what ran before its frame: `hidden_rows`, message rows of chats kept out
/// of sight; `texts` and `hidden_texts`, messages' styled text built again; `measures` and
/// `hidden_measures`, text laid out to measure it.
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
        let before = PerfCounts.now
        afterCommit {
            let ms = Int(((CACurrentMediaTime() - start) * 1000).rounded())
            let ran = PerfCounts.now - before
            Trace.event(
                name,
                Trace.fields(
                    "ms=\(ms)", "kept=\(PerfCounts.keptChats)", "row_bodies=\(ran.rowBodies)",
                    "hidden_rows=\(ran.hiddenRowBodies)", "texts=\(ran.texts)", "hidden_texts=\(ran.hiddenTexts)",
                    "measures=\(ran.measures)", "hidden_measures=\(ran.hiddenMeasures)", fields()))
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

    static var waiting: [@MainActor () -> Void] = []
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

    /// Runs what's waiting, and what that queues: opening the chat on screen marks it read, which
    /// waits for the frame too, and the read mark mustn't wait for whatever wakes the run loop next
    /// (seconds, say the next roster read). Work still queued after `passes` rounds, as work that
    /// queues itself would be, wakes the run loop for the next turn instead of holding this one.
    static func runWaiting() {
        for _ in 0..<passes {
            guard !waiting.isEmpty else { return }
            let due = waiting
            waiting = []
            for work in due { work() }
        }
        if !waiting.isEmpty { CFRunLoopWakeUp(CFRunLoopGetMain()) }
    }

    static let passes = 8
}

/// Counts for the timing marks: plain integers, so counting costs nothing worth turning off.
@MainActor public enum PerfCounts {
    /// Message rows whose body has run since launch (`MessageRow`).
    public internal(set) static var rowBodies = 0
    /// Those in chats kept out of sight.
    public internal(set) static var hiddenRowBodies = 0
    /// Messages' styled text built (`RichText`), and those in chats kept out of sight.
    public internal(set) static var texts = 0
    public internal(set) static var hiddenTexts = 0
    /// Messages' text laid out to measure it, and those in chats kept out of sight.
    public internal(set) static var measures = 0
    public internal(set) static var hiddenMeasures = 0
    /// The chats kept built in the window (`RecentChats`), the one on screen with them.
    public internal(set) static var keptChats = 0
    #if DEBUG
        /// Tests: each message's body runs, by its item's ID.
        static var rowBodiesByItem: [Int: Int] = [:]
    #endif

    static func rowBodyRan(_ item: Int, in sight: ConversationSight?) {
        rowBodies += 1
        if sight?.quietlyShown == false { hiddenRowBodies += 1 }
        #if DEBUG
            rowBodiesByItem[item, default: 0] += 1
            sight?.rowBodiesByItem[item, default: 0] += 1
        #endif
    }

    static func textBuilt(hidden: Bool) {
        texts += 1
        if hidden { hiddenTexts += 1 }
    }

    static func textMeasured(hidden: Bool) {
        measures += 1
        if hidden { hiddenMeasures += 1 }
    }

    /// Every count, to take one from another.
    public struct Snapshot: Sendable {
        public var rowBodies = 0
        public var hiddenRowBodies = 0
        public var texts = 0
        public var hiddenTexts = 0
        public var measures = 0
        public var hiddenMeasures = 0

        public static func - (lhs: Self, rhs: Self) -> Self {
            Snapshot(
                rowBodies: lhs.rowBodies - rhs.rowBodies, hiddenRowBodies: lhs.hiddenRowBodies - rhs.hiddenRowBodies,
                texts: lhs.texts - rhs.texts, hiddenTexts: lhs.hiddenTexts - rhs.hiddenTexts,
                measures: lhs.measures - rhs.measures, hiddenMeasures: lhs.hiddenMeasures - rhs.hiddenMeasures)
        }
    }

    public static var now: Snapshot {
        Snapshot(
            rowBodies: rowBodies, hiddenRowBodies: hiddenRowBodies, texts: texts, hiddenTexts: hiddenTexts,
            measures: measures, hiddenMeasures: hiddenMeasures)
    }
}
