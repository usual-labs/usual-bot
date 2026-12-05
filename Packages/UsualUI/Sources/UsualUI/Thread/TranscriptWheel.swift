#if os(macOS)
    import AppKit

    /// Scrolls a conversation for a mouse's wheel, in place of AppKit.
    ///
    /// A wheel's events come with no start and no end, unlike a trackpad's, so AppKit treats each
    /// as a scroll of its own. It looks for the view under the pointer, through every SwiftUI
    /// view in the window and every message; it moves the conversation there and then, whenever
    /// in the display's refresh the event came; and SwiftUI then works out again where every
    /// message can be clicked and which part of the window drags it. A wheel that sends small
    /// steps sixty times a second (a mouse with smooth scrolling) showed every other frame late,
    /// and one that sends notches moved the conversation a jump at a time.
    ///
    /// So only the first event of a turn goes AppKit's way, which is how the conversation learns
    /// the wheel is over it. It takes the rest as they arrive (`WheelLatch`), adds them up, and
    /// moves once a display refresh. The scroll view is where a move goes at once; what's drawn
    /// gets there over a moment (`Glide`), which the window server works out at each of its
    /// refreshes. A move made from the main thread reaches the screen a refresh sooner or later
    /// depending on how long the window's own work took that time, so drawn as it's made, a
    /// steady turn showed two steps in one refresh and none in the next. A trackpad's and a Magic
    /// Mouse's scrolls stay AppKit's, which moves those from its scrolling thread.
    ///
    /// A wheel's events reach the main thread only, which takes none while it builds earlier
    /// messages: the conversation stood still for those refreshes and then jumped. So a steady
    /// turn's next moves are made before that work starts (`carryOn`, `WheelAhead`), and the
    /// window server shows them on time.
    @MainActor final class TranscriptWheel: NSObject {
        private weak var view: TranscriptScrollView?
        private var turn: Turn?
        private var link: CADisplayLink?

        private struct Turn {
            /// Where the pointer was in the window when the turn began.
            let place: NSPoint
            /// When the last event taken was made, on the events' clock, which is Core
            /// Animation's too.
            var last: TimeInterval
            var glide: WheelGlide
            var pace = WheelPace()
            var ahead = WheelAhead()
            var clock = RefreshClock()
            /// The display refresh the last move was made for.
            var shown: CFTimeInterval?
            /// When the display link last called.
            var ticked: TimeInterval?
        }

        /// A turn is over this long after its last event.
        private static let pause: TimeInterval = 0.2
        /// How far the pointer may drift in a turn, in points, before it may be over something
        /// else: a hand turning a wheel moves the mouse a little.
        private static let slop: CGFloat = 10
        /// How far ahead a steady turn's moves are made: longer than building a few messages
        /// takes. A turn that stops meanwhile is carried on until the main thread is back.
        private static let carried: TimeInterval = 0.2
        /// A wheel that has sent nothing for this long has stopped.
        private static let stopped: TimeInterval = 0.05
        /// The last event taken is newer than this while the main thread keeps up with the wheel.
        private static let current: TimeInterval = 0.025
        /// An event waits its turn while the main thread is busy, so the last one taken says
        /// little just after. How much longer than usual a wheel may seem to have stopped
        /// before it's taken to have: by then its events have had their turn.
        private static let patience: TimeInterval = 3
        /// A change made this long before a refresh is in time for it.
        private static let margin: TimeInterval = 0.004
        /// A refresh's callback comes within this of the refresh, when the main thread is free.
        private static let prompt: TimeInterval = 0.002

        init(view: TranscriptScrollView) {
            self.view = view
        }

        /// Whether an event is a wheel's and scrolls up or down. One that scrolls sideways may be
        /// for something inside a message.
        private static func isWheel(_ event: NSEvent) -> Bool {
            event.type == .scrollWheel && event.phase.isEmpty && event.momentumPhase.isEmpty
                && abs(event.scrollingDeltaY) >= abs(event.scrollingDeltaX)
        }

        /// AppKit sent the conversation a scroll. `false` when it's AppKit's to make.
        func routed(_ event: NSEvent) -> Bool {
            guard let view, view.shown, Self.isWheel(event) else {
                end()
                return false
            }
            if turn == nil { begin(with: event, in: view) }
            add(event, in: view)
            return true
        }

        /// A scroll on its way to the window during a turn. `true` when the conversation took it.
        fileprivate func arriving(_ event: NSEvent) -> Bool {
            guard let view, let turn, view.shown, event.window === view.window, Self.isWheel(event),
                event.timestamp - turn.last < Self.pause,
                abs(event.locationInWindow.x - turn.place.x) <= Self.slop,
                abs(event.locationInWindow.y - turn.place.y) <= Self.slop
            else {
                end()
                return false
            }
            add(event, in: view)
            return true
        }

        /// Something else moved the conversation, as when earlier messages come in above. The
        /// turn goes on from there.
        func moved(by distance: CGFloat) {
            turn?.glide.shift(by: distance)
        }

        /// The conversation's messages were laid out again: what a turn was carried on for
        /// (`carryOn`) has been built.
        func built() {
            turn?.ahead.cameIn()
        }

        /// Stops where the conversation is: a click or a key may be about to change what's under
        /// the pointer.
        func end() {
            guard let turn else { return }
            if let view {
                let now = CACurrentMediaTime()
                drop(from: turn.clock.next(after: now + Self.margin), at: now, in: view)
            }
            self.turn = nil
            link?.invalidate()
            link = nil
            WheelLatch.release(self)
            view?.endLiveScroll()
        }

        private func begin(with event: NSEvent, in view: TranscriptScrollView) {
            turn = Turn(
                place: event.locationInWindow, last: event.timestamp, glide: WheelGlide(at: view.viewport.offset))
            WheelLatch.hold(self)
            view.startLiveScroll()
            let link = view.displayLink(target: self, selector: #selector(refresh(_:)))
            link.add(to: .main, forMode: .common)
            self.link = link
        }

        private func add(_ event: NSEvent, in view: TranscriptScrollView) {
            guard var turn else { return }
            let before = turn.last
            turn.last = max(turn.last, event.timestamp)
            // A wheel's notches count lines, which AppKit scrolls its `verticalLineScroll` each;
            // a wheel with smooth scrolling counts points.
            let notches = !event.hasPreciseScrollingDeltas
            let distance = -event.scrollingDeltaY * (notches ? view.verticalLineScroll : 1)
            // With Reduce Motion a notch is a jump, as it was.
            let still = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
            turn.pace.add(distance, at: event.timestamp)
            if turn.ahead.opposes(distance) {
                // Turned back: it isn't carried on the old way.
                self.turn = turn
                let now = CACurrentMediaTime()
                drop(from: turn.clock.next(after: now + Self.margin), at: now, in: view)
                guard let dropped = self.turn else { return }
                turn = dropped
            }
            turn.glide.ask(
                turn.ahead.take(distance, since: before, at: event.timestamp), at: event.timestamp,
                over: notches ? (still ? 0 : WheelGlide.notch) : WheelGlide.step)
            self.turn = turn
        }

        @objc private func refresh(_ link: CADisplayLink) {
            guard let view, var turn else { return }
            let now = CACurrentMediaTime()
            turn.clock.hear(next: link.targetTimestamp, length: link.targetTimestamp - link.timestamp)
            // The main thread was held since the last refresh, so events may be waiting.
            let held = turn.ticked.map { now - $0 > 1.5 * turn.clock.length } ?? false
            turn.ticked = now
            let target = turn.clock.next(after: now)
            // The moves made ahead for this refresh and the next stay. They're for the events
            // those would have had, and the next one's callback doesn't always come: one due
            // while the main thread is busy can be left out.
            let soon = max(turn.clock.next(after: now + Self.margin), target + 2 * turn.clock.length)
            turn.shown = target
            turn.ahead.forget(before: soon)
            self.turn = turn
            if Self.takesOver(turn, at: now, held: held) {
                drop(from: soon, at: now, in: view)
                guard let dropped = self.turn else { return }
                turn = dropped
            }
            // A refresh shows what the wheel asked for up to the one before it. A callback that
            // comes late has some of the next refresh's events too, which wait for it: shown
            // now, that refresh would move twice as far and the one after not at all.
            let range = 0...view.viewport.end
            turn.glide.admit(until: target - turn.clock.length + Self.prompt, within: range)
            let offset = turn.glide.advance(within: range)
            let last = turn.last
            // Kept before the move: the conversation may answer it with a move of its own (`moved`).
            self.turn = turn
            // After the moves made ahead that are staying.
            let refresh = max(target, turn.ahead.reached + turn.clock.length)
            view.place(offset, glide: Glide(next: refresh, refresh: turn.clock.length, over: turn.glide.time))
            if Self.isQuiet(since: last, at: now, for: Self.pause, held: held) { end() }
        }

        /// Whether the wheel has sent nothing for `limit` seconds, going by the last event taken.
        /// Just after the main thread was `held` its events may not have been taken yet.
        private static func isQuiet(
            since last: TimeInterval, at now: TimeInterval, for limit: TimeInterval, held: Bool
        ) -> Bool {
            now - last > (held ? limit * patience : limit)
        }

        // MARK: While the main thread is busy

        /// The main thread is about to be busy for longer than a refresh. A steady turn goes on
        /// as it was meanwhile: its moves for the next refreshes are made now, at the pace its
        /// events have kept, and sent to the window server at once. The events that come in late
        /// then ask for what was shown already (`WheelAhead.take`), and the moves still to come
        /// when the main thread is back are taken back (`takesOver`).
        func carryOn() {
            guard let view, var turn, let shown = turn.shown else { return }
            let now = CACurrentMediaTime()
            let length = turn.clock.length
            // A turn being carried on already may have events waiting: it gets longer to show
            // it hasn't stopped. A refresh's own callback takes the moves back when it has.
            let turning = !Self.isQuiet(since: turn.last, at: now, for: Self.stopped, held: !turn.ahead.moves.isEmpty)
            guard turning, turn.glide.time > 0, let step = turn.pace.step(over: length) else { return }
            // Moves made at another pace are made again.
            if !turn.ahead.keeps(step) {
                drop(from: turn.clock.next(after: now + Self.margin), at: now, in: view)
                guard let dropped = self.turn else { return }
                turn = dropped
            }
            // The first refresh nothing has made a move for, or will: the one after the last
            // callback's, and after the last made ahead.
            var refresh = max(
                shown + length, turn.clock.next(after: now),
                (turn.ahead.moves.last?.refresh ?? turn.ahead.reached) + length)
            // What the wheel has asked for since the last move is part of the first made here.
            let asked = turn.glide.rest()
            while refresh < now + Self.carried {
                let range = 0...view.viewport.end
                let from = turn.glide.position
                turn.glide.turn(by: step, over: turn.glide.time, within: range)
                let offset = turn.glide.advance(within: range)
                // At the conversation's end there's nowhere to go on to.
                guard offset != from else { break }
                let move = turn.ahead.plan(offset - from, at: step, for: refresh, lasting: length, now: now)
                self.turn = turn
                view.place(offset, glide: Glide(next: refresh, refresh: length, over: turn.glide.time), key: move.key)
                guard let placed = self.turn else { return }
                turn = placed
                refresh += length
            }
            turn.glide.turn(by: turn.ahead.cover(asked), over: turn.glide.time, within: 0...view.viewport.end)
            self.turn = turn
            // Now: left to the end of this pass, they'd reach the window server after the work
            // they're for.
            CATransaction.flush()
        }

        /// Whether the moves made ahead from here on can go: the wheel has stopped, or the work
        /// they were made for is done and the main thread is taking the wheel's events as
        /// they're made again. That work comes in parts, with a refresh's callback between them.
        private static func takesOver(_ turn: Turn, at now: TimeInterval, held: Bool) -> Bool {
            guard !turn.ahead.moves.isEmpty else { return false }
            if isQuiet(since: turn.last, at: now, for: stopped, held: held) { return true }
            let waits = turn.ahead.waits && now - turn.ahead.made < carried
            return !waits && now - turn.last < current
        }

        /// Takes back the moves made ahead for `refresh` and later, none of which has begun to
        /// show: the conversation goes back to where the ones before leave it.
        private func drop(from refresh: CFTimeInterval, at now: TimeInterval, in view: TranscriptScrollView) {
            guard var turn else { return }
            let taken = turn.ahead.drop(from: refresh, lasting: turn.clock.length)
            guard !taken.dropped.isEmpty else { return }
            turn.glide.shift(by: -taken.back)
            // What the wheel asked for beyond the moves left is for the refresh after them.
            turn.glide.ask(taken.extra, at: now, over: turn.glide.time)
            self.turn = turn
            view.drop(taken.dropped.map(\.key))
            view.place(turn.glide.position)
        }
    }

    /// Hands a turning wheel's events to its conversation as they arrive, before AppKit looks for
    /// the view under the pointer. A click or a key ends the turn.
    @MainActor private enum WheelLatch {
        private static weak var wheel: TranscriptWheel?
        private static var monitor: Any?

        static func hold(_ wheel: TranscriptWheel) {
            self.wheel = wheel
            guard monitor == nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(
                matching: [.scrollWheel, .leftMouseDown, .rightMouseDown, .otherMouseDown, .keyDown]
            ) { event in
                MainActor.assumeIsolated { takes(event) } ? nil : event
            }
        }

        /// `true` when the turn's conversation took the event.
        private static func takes(_ event: NSEvent) -> Bool {
            guard let wheel else { return false }
            if event.type == .scrollWheel { return wheel.arriving(event) }
            wheel.end()
            return false
        }

        static func release(_ wheel: TranscriptWheel) {
            guard self.wheel === wheel else { return }
            self.wheel = nil
            if let monitor { NSEvent.removeMonitor(monitor) }
            monitor = nil
        }
    }
#endif
