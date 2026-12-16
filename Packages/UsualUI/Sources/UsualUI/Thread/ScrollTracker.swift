import HermesKit
import SwiftUI

/// Holds a conversation's scroll state where SwiftUI doesn't watch it.
@MainActor final class ScrollTracker {
    #if os(macOS)
        // Three screens of earlier messages kept ready above: they come in a few at a time.
        var state = ConversationScrollState(reach: 3)
        /// The chat has been on screen long enough to build what it doesn't show yet.
        var hasDrawn = false
    #else
        var state = ConversationScrollState()
    #endif
    /// Earlier messages to add in a moment (`addEarlier`).
    var earlierSoon: Task<Void, Never>?
    /// A jump waiting for its message to be laid out: a chat just opened, or history just loaded.
    var pendingJump: Int?
    /// A message just jumped to, to show once more after the next layout.
    var jumpShown: Int?
    /// A jump is moving the scroll view now.
    var isShowing = false
    /// Where the NEW line is drawn, and the row it should be above.
    let newLine = NewLineSpot()
    var newLineRow: Int?
    /// The NEW line and whether a reply is being written, as last drawn.
    var newLineValue: NewLine?
    var running = false
    /// Whether you typed since the chat opened at its NEW line (`LineOpening.Ask`).
    var untouched: @MainActor () -> Bool = { true }
    #if os(iOS)
        /// The app went to the background, and the line it had then.
        var wasAway = false
        var lineWhenAway: NewLine?
    #endif
    #if os(macOS)
        let link = TranscriptScrollLink()
        var chromeQueued = false
        var earlierQueued = false
        /// When earlier messages were last built, on the system's clock.
        var built: TimeInterval = 0
        /// Stops waiting for earlier messages that changed no height (`addEarlier`).
        var addedSoon: Task<Void, Never>?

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
        /// From one lot of spare messages to the next.
        nonisolated static let buildPause: TimeInterval = 0.1
    #endif
}

#if os(macOS)
    /// When the keyboard or the mouse was last used in the app, on the system's clock.
    @MainActor enum LastInput {
        private static var monitor: Any?

        private(set) static var time: TimeInterval = 0

        /// Starts watching, if it isn't yet.
        static func watch() {
            guard monitor == nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(
                matching: [
                    .keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .mouseMoved,
                    .scrollWheel,
                ]
            ) { event in
                MainActor.assumeIsolated { time = event.timestamp }
                return event
            }
        }
    }
#endif
