import SwiftUI

/// Holds a conversation's scroll state where SwiftUI doesn't watch it.
@MainActor final class ScrollTracker {
    #if os(macOS)
        // A shown chat keeps its opening window; later rows below a far jump still come in a few at a time.
        var state = ConversationScrollState(reach: 3)
        /// How far kept space can reach, written where `GrowsOnly` is laid out.
        let keptMost = KeptMost()
        /// The chat has been on screen long enough to build what it doesn't show yet.
        var hasDrawn = false
    #else
        var state = ConversationScrollState()
    #endif
    /// The opening fill, or a press of Load earlier messages, in a moment.
    var earlierSoon: Task<Void, Never>?
    /// A fill lot waiting for the keyboard and the mouse to rest.
    var fillSoon: Task<Void, Never>?
    /// Later messages to add in a moment (`addLater`).
    var laterSoon: Task<Void, Never>?
    /// A jump waiting for its message to be laid out: a chat just opened, or history just loaded.
    var pendingJump: Int?
    /// A message just jumped to, to show once more after the next layout.
    var jumpShown: Int?
    /// A jump is moving the scroll view now.
    var isShowing = false
    #if os(iOS)
        /// The chat's `lineLoads` already taken (`takeLineLoad`); `nil` until it appears.
        var lineLoads: Int?
        /// A move to the NEW line waits for the pass to end (`moveToLine`).
        var lineMoveQueued = false
        /// The move queued is a timed retry, which counts (`lineMove`).
        var lineMoveTimed = false
        /// A timed retry of the move is waiting: one at a time.
        var lineRetryQueued = false
        /// Whether the call tray was shown at the last height report (`noteCallTray`).
        var trayShown = false
        /// The row held after Load earlier messages, until the chat follows its end again.
        var heldEarlierRow: Int?
    #endif
    #if os(macOS)
        let link = TranscriptScrollLink()
        var chromeQueued = false
        var earlierQueued = false
        /// A press of Load earlier messages, queued apart from the fill so the two can't drop each other.
        var loadQueued = false
        /// When earlier messages were last built, on the system's clock.
        var built: TimeInterval = 0
        /// Stops waiting for earlier messages that changed no height (the opening fill).
        var addedSoon: Task<Void, Never>?
        var laterQueued = false
        /// Stops waiting for later messages that changed no height (`addLater`).
        var addedBelowSoon: Task<Void, Never>?
        var latestQueued = false
        var trimQueued = false
        /// A drop that's due and hasn't run (`ConversationScroll.askDrop`).
        var dropAsked: RowsBack.Ask?
        /// When the rows' arrival spring last started, on `RowsBackClock`.
        var springStarted: TimeInterval = -.infinity
        /// Wakes a waiting drop as the spring ends: the only thing a drop schedules.
        var springEnds: Task<Void, Never>?
        /// When the jump being shown was asked for, for the log (`transcript.jump`).
        var jumpStarted: ContinuousClock.Instant?

        init() { LastInput.watch() }

        /// Runs `work` once the current pass is over, and once however often it's asked for
        /// before then.
        func later(_ queued: ReferenceWritableKeyPath<ScrollTracker, Bool>, _ work: @escaping @MainActor () -> Void) {
            guard !self[keyPath: queued] else { return }
            self[keyPath: queued] = true
            DispatchQueue.main.async {
                self[keyPath: queued] = false
                work()
            }
        }

        /// How long building messages nobody is waiting for holds off, in seconds; `nil` to
        /// build some now.
        func spareWait() -> TimeInterval? {
            let now = ProcessInfo.processInfo.systemUptime
            return Self.spareWait(sinceInput: now - LastInput.time, sinceBuilt: now - built)
        }

        /// Each lot built holds the main thread for a few display refreshes, which a key or a
        /// click made just then waits out. So none are built while the keyboard or the mouse
        /// is in use, and the lots leave time between them for whatever else is going on.
        nonisolated static func spareWait(sinceInput: TimeInterval, sinceBuilt: TimeInterval) -> TimeInterval? {
            let wait = max(inputPause - sinceInput, buildPause - sinceBuilt)
            return wait > 0 ? wait : nil
        }

        /// How long the keyboard and the mouse have been still before spare messages are built.
        nonisolated static let inputPause: TimeInterval = 0.25
        /// How long they have been still before a fill lot at the bottom.
        nonisolated static let fillPause: TimeInterval = 0.3

        /// Seconds until a fill lot may run; `nil` to build one now.
        func fillWait() -> TimeInterval? {
            let now = ProcessInfo.processInfo.systemUptime
            let wait = max(Self.fillPause - (now - LastInput.time), Self.buildPause - (now - built))
            return wait > 0 ? wait : nil
        }
        /// From one lot of spare messages to the next.
        nonisolated static let buildPause: TimeInterval = 0.1
    #endif
}

#if os(macOS)
    /// When the keyboard or the mouse was last used in the app, on the system's clock.
    @MainActor enum LastInput {
        private static var monitor: Any?

        private(set) static var time: TimeInterval = 0

        /// Records input now. The monitor calls this for a key or a click.
        static func note(_ at: TimeInterval = ProcessInfo.processInfo.systemUptime) {
            time = at
        }

        /// Starts watching, if it isn't yet.
        static func watch() {
            guard monitor == nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(
                matching: [
                    .keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .mouseMoved,
                    .scrollWheel,
                ]
            ) { event in
                MainActor.assumeIsolated { note(event.timestamp) }
                return event
            }
        }
    }
#endif
