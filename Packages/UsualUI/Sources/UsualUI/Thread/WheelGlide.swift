#if os(macOS)
    import Foundation

    /// Where a wheel's turns take a conversation, and how long it takes to show each move.
    struct WheelGlide: Equatable {
        /// Where the conversation was last put, from the content's top. Not on whole pixels: the
        /// scroll view shows the nearest.
        private(set) var position: CGFloat
        private(set) var target: CGFloat
        /// How long the move to `target` takes to show, in seconds.
        private(set) var time: CGFloat = 0
        /// What the wheel has asked for that no refresh has taken up yet (`admit`).
        private var asked: [Ask] = []

        private struct Ask: Equatable {
            var time: TimeInterval
            var distance: CGFloat
        }

        /// For a wheel that sends its own small steps: long enough to even out steps that reach
        /// the screen two in one refresh and none in the next, short enough to keep up with
        /// the hand.
        static let step: CGFloat = 0.1
        /// For a wheel's notch, which eases in as a browser's does.
        static let notch: CGFloat = 0.16

        init(at offset: CGFloat) {
            position = offset
            target = offset
        }

        var isSettled: Bool { position == target && asked.isEmpty }

        /// The wheel asked for `distance` more at `time`, shown over `over` seconds.
        mutating func ask(_ distance: CGFloat, at time: TimeInterval, over: CGFloat) {
            self.time = over
            if distance != 0 { asked.append(Ask(time: time, distance: distance)) }
        }

        /// Takes up what the wheel asked for up to `time`.
        mutating func admit(until time: TimeInterval, within range: ClosedRange<CGFloat>) {
            let due = asked.prefix { $0.time <= time }
            asked.removeFirst(due.count)
            turn(by: due.reduce(0) { $0 + $1.distance }, over: self.time, within: range)
        }

        mutating func turn(by distance: CGFloat, over time: CGFloat, within range: ClosedRange<CGFloat>) {
            target = min(max(target + distance, range.lowerBound), range.upperBound)
            self.time = time
        }

        mutating func shift(by distance: CGFloat) {
            position += distance
            target += distance
        }

        /// Moves on to where the turns so far lead, and says where that is. The range is asked
        /// again: the conversation can get longer or shorter during a turn.
        mutating func advance(within range: ClosedRange<CGFloat>) -> CGFloat {
            target = min(max(target, range.lowerBound), range.upperBound)
            position = target
            return position
        }

        /// Gives up what the wheel has asked for beyond where the conversation is, and says how
        /// far that was.
        mutating func rest() -> CGFloat {
            defer {
                target = position
                asked = []
            }
            return asked.reduce(target - position) { $0 + $1.distance }
        }
    }

    /// How fast a wheel is being turned, from its events of the last moments.
    struct WheelPace: Equatable {
        private struct Event: Equatable {
            var time: TimeInterval
            var distance: CGFloat
        }

        /// The events of the last moments and the one before them: an event says how far the
        /// wheel turned since the one before it, however many the system made into one while
        /// they waited.
        private var events: [Event] = []
        /// How far back its events count: a few refreshes.
        static let span: TimeInterval = 0.07
        /// The least time they must cover to say how fast: two made in the same instant would
        /// say any speed.
        static let least: TimeInterval = 0.02
        /// The most: over longer than this the wheel stopped in between.
        static let most: TimeInterval = 0.2

        mutating func add(_ distance: CGFloat, at time: TimeInterval) {
            events.append(Event(time: time, distance: distance))
            while events.count > 2, time - events[1].time > Self.span { events.removeFirst() }
        }

        /// How far a steady turn goes in `length` seconds. `nil` for one that isn't steady: a
        /// notch or two, or a turn that changed direction, which may as well stop where it is.
        func step(over length: TimeInterval) -> CGFloat? {
            guard events.count >= 3, let first = events.first, let last = events.last else { return nil }
            let time = last.time - first.time
            let turned = events.dropFirst().reduce(0) { $0 + $1.distance }
            guard time >= Self.least, time <= Self.most, turned != 0,
                events.dropFirst().allSatisfy({ $0.distance != 0 && ($0.distance > 0) == (turned > 0) })
            else { return nil }
            return turned * length / time
        }
    }

    /// A steady turn's moves made before its events came, for the refreshes the main thread is
    /// busy through, and what the wheel owes for them: the events that arrive late ask for what
    /// was shown already.
    struct WheelAhead: Equatable {
        struct Move: Equatable {
            /// The display refresh it was made for, in place of the move made then.
            var refresh: CFTimeInterval
            var distance: CGFloat
            /// Names its animation, to take it back.
            var key: String
        }

        /// The moves made ahead that can still be taken back.
        private(set) var moves: [Move] = []
        /// The last refresh a move made ahead was left to show for; 0 with none.
        private(set) var reached: CFTimeInterval = 0
        /// How far the conversation has been shown ahead of what the wheel's events asked for.
        private(set) var owed: CGFloat = 0
        /// The pace they were made at: how far a refresh.
        private(set) var step: CGFloat = 0
        /// When the last of them were made.
        private(set) var made: TimeInterval = 0
        /// The work they were made for is still to come.
        private(set) var waits = false
        /// Events made up to then are the ones the moves stood for.
        private var covers: TimeInterval = 0
        private var count = 0

        /// Whether the moves still to come suit a turn at this pace: there are none, or they
        /// were made within a tenth of it.
        func keeps(_ step: CGFloat) -> Bool {
            moves.isEmpty || abs(step - self.step) <= abs(self.step) / 10
        }

        /// Whether an event turns back on the moves made ahead.
        func opposes(_ distance: CGFloat) -> Bool {
            guard let last = moves.last, distance != 0 else { return false }
            return (distance > 0) != (last.distance > 0)
        }

        /// Makes the move for `refresh` ahead, at the pace `step`. A refresh lasts `length`.
        mutating func plan(
            _ distance: CGFloat, at step: CGFloat, for refresh: CFTimeInterval, lasting length: CFTimeInterval,
            now: TimeInterval
        ) -> Move {
            // Owed the other way is from a turn since turned back.
            if owed != 0, (owed > 0) != (distance > 0) { owed = 0 }
            count += 1
            let move = Move(refresh: refresh, distance: distance, key: "wheel.ahead.\(count)")
            moves.append(move)
            owed += distance
            self.step = step
            made = now
            waits = true
            // A refresh's move is for the events made up to the refresh before it.
            covers = refresh - length
            return move
        }

        /// The work the moves were made for is done.
        mutating func cameIn() {
            waits = false
        }

        /// The moves for refreshes before `refresh` are on their way: nothing more to do for them.
        mutating func forget(before refresh: CFTimeInterval) {
            let first = moves.firstIndex { $0.refresh >= refresh - Self.hair } ?? moves.count
            guard first > 0 else { return }
            reached = max(reached, moves[first - 1].refresh)
            moves.removeFirst(first)
        }

        /// Takes back the moves for `refresh` and later: they're `dropped`, and the conversation
        /// goes `back` that far. The events taken as shown ahead may by then have asked for more
        /// than is left shown, which is `extra`.
        mutating func drop(
            from refresh: CFTimeInterval, lasting length: CFTimeInterval
        ) -> (dropped: [Move], back: CGFloat, extra: CGFloat) {
            let dropped = moves.filter { $0.refresh >= refresh - Self.hair }
            guard !dropped.isEmpty else { return ([], 0, 0) }
            moves.removeAll { $0.refresh >= refresh - Self.hair }
            let back = dropped.reduce(0) { $0 + $1.distance }
            owed -= back
            covers = min(covers, refresh - 2 * length)
            var extra: CGFloat = 0
            if owed != 0, (owed > 0) != (back > 0) {
                extra = -owed
                owed = 0
            }
            return (dropped, back, extra)
        }

        /// What's left of what an event asks for, after what was shown ahead for it. The event
        /// stands for the wheel's turning `since` the one before it. A turn that slowed or
        /// stopped meanwhile was carried on further than it asked and stays there: what the
        /// wheel turns after the moves' time is its own again.
        mutating func take(_ distance: CGFloat, since before: TimeInterval, at time: TimeInterval) -> CGFloat {
            guard owed != 0 else { return distance }
            guard time > covers else { return cover(distance) }
            // The part of it turned by then.
            let part = before < covers && time > before ? distance * (covers - before) / (time - before) : 0
            let rest = cover(part) + distance - part
            owed = 0
            return rest
        }

        /// What's left of what the wheel asked for before the moves were made, which they
        /// began with.
        mutating func cover(_ distance: CGFloat) -> CGFloat {
            guard owed != 0, distance != 0, (distance > 0) == (owed > 0) else { return distance }
            let shown = abs(distance) < abs(owed) ? distance : owed
            owed -= shown
            return distance - shown
        }

        /// Two refresh times closer than this are the same refresh: each is counted on from
        /// whichever one a move was last made for.
        private static let hair: CFTimeInterval = 0.001
    }

    /// When the display refreshes, as a display link's callbacks say. A callback that comes late,
    /// after the main thread was busy, gives times that aren't the display's: one in eight did
    /// in a scroll through history, by up to half a refresh, and a move shown from such a time
    /// lands a refresh early or late. So a callback's times count when they fit the refreshes
    /// heard so far, or when the next callback fits them.
    struct RefreshClock: Equatable {
        /// A refresh the display made or is about to.
        private var refresh: CFTimeInterval = 0
        /// How long one lasts; 0 until a callback is heard.
        private(set) var length: CFTimeInterval = 0
        /// The last callback's refresh, when it didn't fit.
        private var stray: CFTimeInterval?

        /// Times within this of each other are the same refresh.
        static let slack: CFTimeInterval = 0.0005

        /// A callback gave `next` as the display's next refresh, and `length` as how long one lasts.
        mutating func hear(next: CFTimeInterval, length: CFTimeInterval) {
            guard length > 0 else { return }
            if self.length == 0 || abs(length - self.length) > Self.slack {
                // A display with another rhythm: its refreshes are counted from here.
                self.length = length
                refresh = next
                stray = nil
            } else if fits(next, refresh) {
                refresh = next
                stray = nil
            } else if let stray, fits(next, stray) {
                refresh = next
                self.stray = nil
            } else {
                stray = next
            }
        }

        private func fits(_ time: CFTimeInterval, _ other: CFTimeInterval) -> Bool {
            let refreshes = (time - other) / length
            return abs(refreshes - refreshes.rounded()) * length < Self.slack
        }

        /// The first refresh after `time`.
        func next(after time: CFTimeInterval) -> CFTimeInterval {
            guard length > 0 else { return time }
            return refresh + (((time - refresh) / length).rounded(.down) + 1) * length
        }
    }

    /// How a move the scroll view has made is shown: a part at each of the display's refreshes.
    struct Glide: Equatable {
        /// When the showing begins, on Core Animation's clock: half a refresh before the
        /// display's next, so each refresh falls in the middle of a part. Nothing of the move
        /// shows before then.
        var start: CFTimeInterval
        /// How long a refresh lasts.
        var refresh: CFTimeInterval
        /// How many refreshes pass before the first part shows.
        var wait: Int
        /// The share of the move still to show at each refresh from then on, the first being all of it.
        var left: [CGFloat]

        /// How many refreshes the showing takes.
        var refreshes: Int { wait + left.count - 1 }
        /// When all of the move shows.
        var end: CFTimeInterval { start + Double(refreshes) * refresh }

        /// A move made for the refresh `next`, which it eases out from over `time`.
        init(next: CFTimeInterval, refresh: CFTimeInterval, over time: CGFloat) {
            self.refresh = refresh
            start = next - refresh / 2
            // A sixtieth of a second before the first part: the main thread's work for a
            // refresh can end after that refresh's own deadline, and the move then reaches
            // the screen at the next one, where this has it start.
            wait = max(Int((1 / 60 / refresh).rounded()), 1)
            let steps = max(Int((time / refresh).rounded()), 1)
            left = (0..<steps).map {
                let rest = 1 - CGFloat($0) / CGFloat(steps)
                return rest * rest
            }
        }
    }
#endif
