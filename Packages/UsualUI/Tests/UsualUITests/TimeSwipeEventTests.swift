#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// A trackpad's phased scroll events, made as the window server makes them and handed to the
    /// real `scrollWheel(with:)` of a conversation's scroll view through the app's event queue,
    /// never posted to the system. Each gesture also goes to a twin with no times to show, which
    /// takes `main`'s path: AppKit's.
    ///
    /// Off unless `USUALBOT_EVENT_TESTS=1`, and run one process a test (`scripts/check.sh events`):
    /// AppKit's state after a gesture it tracked, or one left hanging, stays for the process.
    @MainActor
    @Suite(
        .serialized, .enabled(if: ProcessInfo.processInfo.environment["USUALBOT_EVENT_TESTS"] == "1"),
        EventTestRun())
    struct TimeSwipeEventTests {
        enum Phase: Int64 {
            case none = 0, began = 1, changed = 2, ended = 4, cancelled = 8, mayBegin = 128
        }

        enum Momentum: Int64 {
            case none = 0, began = 1, changed = 2, ended = 3
        }

        /// One event of a gesture: the fingers' content deltas, as AppKit reports them.
        struct Step {
            var dx: CGFloat = 0
            var dy: CGFloat = 0
            var phase = Phase.changed
            var momentum = Momentum.none
            /// A trackpad's or Magic Mouse's deltas; a wheel's aren't (`hasPreciseScrollingDeltas`).
            var precise = true
        }

        /// Where the gesture is, in the window (and, with the window at the screen's origin, on it).
        static let open = CGPoint(x: 400, y: 550)

        static func event(_ step: Step, at point: CGPoint, inverted: Bool) -> NSEvent {
            let event = CGEvent(
                scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: Int32(step.dy),
                wheel2: Int32(step.dx), wheel3: 0)!
            event.setIntegerValueField(.scrollWheelEventIsContinuous, value: step.precise ? 1 : 0)
            event.setIntegerValueField(.scrollWheelEventScrollPhase, value: step.phase.rawValue)
            event.setIntegerValueField(.scrollWheelEventMomentumPhase, value: step.momentum.rawValue)
            event.setIntegerValueField(.scrollWheelEventPointDeltaAxis1, value: Int64(step.dy))
            event.setIntegerValueField(.scrollWheelEventPointDeltaAxis2, value: Int64(step.dx))
            event.setDoubleValueField(.scrollWheelEventFixedPtDeltaAxis1, value: Double(step.dy))
            event.setDoubleValueField(.scrollWheelEventFixedPtDeltaAxis2, value: Double(step.dx))
            // Natural scrolling: the field `NSEvent.isDirectionInvertedFromDevice` reads.
            event.setIntegerValueField(Self.invertedField, value: inverted ? 1 : 0)
            // The window sits at the screen's origin; the window server counts from the top.
            let screen = NSScreen.screens.first?.frame.height ?? 0
            event.location = CGPoint(x: point.x, y: screen - point.y)
            return NSEvent(cgEvent: event)!
        }

        /// `kCGScrollWheelEventIsDirectionInvertedFromDevice`, which Core Graphics doesn't name.
        static let invertedField = CGEventField(rawValue: 137)!

        /// A conversation's scroll view over SwiftUI content: room above, a code block and a table
        /// card that scroll sideways, and more below.
        @MainActor final class Chat {
            let window: NSWindow
            let view: TranscriptScrollView
            let reveal: TimeReveal?

            static let height: CGFloat = 4000
            static let code = String(repeating: "let value = compute(input, with: options) // ", count: 12)
            static let table: MarkdownTable = {
                let markdown =
                    "| " + (1...12).map { "Column \($0)" }.joined(separator: " | ") + " |\n|"
                    + String(repeating: " --- |", count: 12) + "\n| "
                    + (1...12).map { "a cell that runs on \($0)" }.joined(separator: " | ") + " |"
                for case .table(let table) in MarkdownBlock.parse(markdown) { return table }
                fatalError("no table")
            }()

            /// What reached AppKit through the view's `scrollWheel(with:)`.
            var handedOn: [NSEvent] = []

            init(reveal: Bool, startingAt offset: CGFloat = 1000, height: CGFloat = Chat.height) {
                window = NSWindow(
                    contentRect: NSRect(x: 0, y: 0, width: 800, height: 600), styleMask: [.borderless],
                    backing: .buffered, defer: false)
                window.isReleasedWhenClosed = false
                // Followed, not jumped to the cap, whatever this machine's Reduce Motion is: CI's
                // runners have it on.
                TimeSwipe.reduceMotionForTests = false
                view = TranscriptScrollView()
                let host = NSHostingView(
                    rootView: VStack(spacing: 0) {
                        Color.clear.frame(height: 1100)
                        CodeBlock(language: "swift", code: Self.code).frame(width: 500, height: 120)
                        Color.clear.frame(height: 40)
                        TableCard(table: Self.table).frame(width: 500)
                        Color.clear.frame(maxHeight: .infinity)
                    }
                    .frame(width: 800, height: height, alignment: .top))
                host.sizingOptions = []
                view.hold(host)
                window.contentView = view
                view.frame = NSRect(x: 0, y: 0, width: 800, height: 600)
                view.measured(height)
                view.used(CGRect(x: 0, y: 0, width: 800, height: height))
                self.reveal = reveal ? TimeReveal() : nil
                view.times.reveal = self.reveal
                view.times.handedOn = { [unowned self] in self.handedOn.append($0) }
                settle()
                view.scroll(toOffset: offset)
                settle()
            }

            var offset: CGFloat { view.contentView.bounds.minY }
            func settle(_ seconds: TimeInterval = 0.05) {
                let end = Date().addingTimeInterval(seconds)
                repeat {
                    window.contentView?.layoutSubtreeIfNeeded()
                    _ = RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.01))
                } while Date() < end
            }

            /// Queues the events and hands each to the scroll view as the app's event loop would, to
            /// `to` if given. AppKit takes a gesture's later events from the queue itself, once it
            /// tracks it.
            func send(
                _ steps: [Step], at point: CGPoint = TimeSwipeEventTests.open, inverted: Bool = true,
                to target: ((NSEvent) -> Void)? = nil
            ) {
                let app = NSApplication.shared
                Self.nested {
                    for step in steps {
                        app.postEvent(TimeSwipeEventTests.event(step, at: point, inverted: inverted), atStart: false)
                    }
                    var dispatched = 0
                    while let event = app.nextEvent(matching: .scrollWheel, until: nil, inMode: .default, dequeue: true)
                    {
                        if let target { target(event) } else { self.view.scrollWheel(with: event) }
                        self.settle(0)
                        // An event handed round and round would never end the loop.
                        dispatched += 1
                        if dispatched > 4 * steps.count + 4 {
                            Issue.record("\(dispatched) events dispatched for \(steps.count) sent")
                            break
                        }
                    }
                }
                // Long enough for an overscroll to spring back.
                settle(1.2)
            }

            /// Runs `body` inside a run of the main run loop of its own. Posting an event to the app's
            /// queue stops the run loop's current run; outside a nested run that's the test runner's
            /// own, which then ends the process with status 0 after the test, unreported, and every
            /// test after it unrun.
            static func nested(_ body: @escaping () -> Void) {
                var done = false
                let timer = CFRunLoopTimerCreateWithHandler(nil, CFAbsoluteTimeGetCurrent(), 0, 0, 0) { _ in
                    MainActor.assumeIsolated {
                        body()
                        done = true
                    }
                }
                CFRunLoopAddTimer(CFRunLoopGetMain(), timer, .defaultMode)
                while !done { _ = CFRunLoopRunInMode(.defaultMode, 0.05, false) }
                CFRunLoopTimerInvalidate(timer)
            }

            /// Where a view inside sits in the window, from its middle.
            func middle(of scroll: NSScrollView) -> CGPoint {
                let frame = scroll.convert(scroll.bounds, to: nil)
                return CGPoint(x: frame.midX, y: frame.midY)
            }

            /// The sideways scrollers inside: the code block's, then the table card's.
            var sideways: [NSScrollView] {
                func find(_ view: NSView) -> [NSScrollView] {
                    view.subviews.flatMap { sub in
                        ((sub as? NSScrollView).map { [$0] } ?? []) + find(sub)
                    }
                }
                return find(view.documentView!).filter {
                    ($0.documentView?.bounds.width ?? 0) > $0.documentVisibleRect.width + 1
                }
                .sorted { $0.convert($0.bounds, to: nil).maxY > $1.convert($1.bounds, to: nil).maxY }
            }

            func close() { window.close() }
        }

        /// Pumps both windows until each offset has left `started` and then stopped changing:
        /// the spring starts, then both come to rest. `EventTestRun` ends a hang.
        private func rest(_ chat: Chat, _ twin: Chat, from started: CGFloat) {
            var lastChat = started
            var lastTwin = started
            var chatMoved = chat.offset != started
            var twinMoved = twin.offset != started
            while !Task.isCancelled {
                chat.settle()
                twin.settle()
                if chat.offset != started { chatMoved = true }
                if twin.offset != started { twinMoved = true }
                if chatMoved, twinMoved, chat.offset == lastChat, twin.offset == lastTwin { return }
                lastChat = chat.offset
                lastTwin = twin.offset
            }
        }

        /// A gesture: may-begin, began, the steps, ended; then its coasting.
        static func gesture(_ steps: [Step], end: Phase = .ended, coast: [CGFloat] = []) -> [Step] {
            var all = [Step(phase: .mayBegin), Step(dx: steps[0].dx, dy: steps[0].dy, phase: .began)]
            all += steps.dropFirst()
            all.append(Step(phase: end))
            if !coast.isEmpty {
                all += coast.enumerated().map { index, dy in
                    Step(
                        dx: 0, dy: dy, phase: .none,
                        momentum: index == 0 ? .began : index == coast.count - 1 ? .ended : .changed)
                }
            }
            return all
        }

        /// Sends the same events to a chat with times and to its twin without.
        private func both(_ steps: [Step], startingAt offset: CGFloat = 1000) -> (Chat, Chat) {
            let chat = Chat(reveal: true, startingAt: offset)
            let twin = Chat(reveal: false, startingAt: offset)
            chat.send(steps)
            twin.send(steps)
            return (chat, twin)
        }

        // MARK: Scrolling stays AppKit's

        /// The gesture scrolls exactly as far with the swipe as without, and its coast is handed on
        /// to AppKit untouched. The offsets are compared without a made coast: whether AppKit applies
        /// one depends on the machine's timing (never on this Mac; on CI's runner once, to one of two
        /// chats given the same events), not on the swipe, which a coast never reaches here (AppKit's
        /// tracking takes it from the queue). So the coast is given to the swipe itself.
        @Test func aVerticalGestureWithSidewaysNoiseScrollsAsWithoutTheSwipe() {
            // Small first steps, which the swipe holds until it's decided, then hands on.
            let steps = Self.gesture(
                [Step(dx: -1, dy: -1), Step(dx: 0, dy: -2), Step(dx: 1, dy: -3)]
                    + (0..<20).map { Step(dx: $0 % 3 == 0 ? -1 : 0, dy: -12) })
            let (chat, twin) = both(steps)
            print("time swipe events: vertical gesture \(chat.offset) vs \(twin.offset), from 1000")
            #expect(twin.offset != 1000)
            #expect(chat.offset == twin.offset)
            #expect(chat.reveal?.isOpen == false)
            // Its coast, as AppKit's tracking would have taken it.
            let coast = Self.gesture([Step(dx: 0, dy: -1)], coast: [-10, -8, -6, -4, -2, -1]).filter {
                $0.momentum != .none
            }
            for step in coast {
                var handed = 0
                let event = Self.event(step, at: Self.open, inverted: true)
                #expect(!chat.view.times.take(event) { _ in handed += 1 })
                #expect(handed == 0)
            }
            #expect(chat.reveal?.isOpen == false)
            chat.close()
            twin.close()
        }

        @Test func aVerticalGestureUpPastTheTopSpringsBackAsWithoutTheSwipe() {
            let steps = Self.gesture([Step(dx: 0, dy: 3)] + (0..<30).map { _ in Step(dx: 0, dy: 20) })
            let started: CGFloat = 200
            let (chat, twin) = both(steps, startingAt: started)
            // `both` returns after each chat's own settle, which on a slow runner can still be
            // mid-spring: CI once read 100 vs 0. Wait until each has left the start and come to rest.
            rest(chat, twin, from: started)
            print("time swipe events: past the top \(chat.offset) vs \(twin.offset)")
            #expect(chat.offset == twin.offset)
            chat.close()
            twin.close()
        }

        @Test func aVerticalGestureDownPastTheBottomSpringsBackAsWithoutTheSwipe() {
            let steps = Self.gesture([Step(dx: 0, dy: -3)] + (0..<30).map { _ in Step(dx: 0, dy: -30) })
            let (chat, twin) = both(steps, startingAt: Chat.height - 900)
            print("time swipe events: past the bottom \(chat.offset) vs \(twin.offset)")
            #expect(chat.offset == twin.offset)
            chat.close()
            twin.close()
        }

        @Test func aVerticalGestureThatDriftsSidewaysLaterStaysAScroll() {
            let steps = Self.gesture(
                [Step(dx: 0, dy: -6)] + (0..<5).map { _ in Step(dx: 0, dy: -10) }
                    + (0..<10).map { _ in Step(dx: -15, dy: -1) })
            let (chat, twin) = both(steps)
            #expect(chat.offset == twin.offset)
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.reveal?.offset == 0)
            chat.close()
            twin.close()
        }

        // MARK: The swipe for the times

        @Test func aSwipeToTheLeftOpensFollowsToTheCapAndDoesntScroll() {
            let chat = Chat(reveal: true)
            let reveal = chat.reveal!
            let start = chat.offset
            chat.send([Step(phase: .mayBegin), Step(dx: -3, dy: 0, phase: .began)])
            // Held: too short to tell.
            #expect(reveal.isOpen == false)
            chat.send([Step(dx: -3, dy: 0)])
            #expect(reveal.isOpen)
            #expect(reveal.offset == 6)
            chat.send([Step(dx: -30, dy: 0), Step(dx: 0, dy: -40), Step(dx: -2, dy: 25)])
            #expect(reveal.offset == 38)
            #expect(chat.offset == start)
            chat.send((0..<10).map { _ in Step(dx: -20, dy: 0) })
            #expect(reveal.offset == 64)
            chat.send([Step(phase: .ended)])
            #expect(reveal.offset == 0)
            #expect(reveal.isOpen == false)
            #expect(chat.offset == start)
            chat.close()
        }

        /// With Reduce Motion nothing follows the fingers: the times open whole once the swipe is
        /// decided, and close whole.
        @Test func withReduceMotionTheTimesOpenWholeAtOnce() {
            let chat = Chat(reveal: true)
            TimeSwipe.reduceMotionForTests = true
            defer { TimeSwipe.reduceMotionForTests = false }
            let start = chat.offset
            chat.send([Step(phase: .mayBegin), Step(dx: -3, dy: 0, phase: .began)])
            #expect(chat.reveal?.isOpen == false)
            chat.send([Step(dx: -3, dy: 0)])
            #expect(chat.reveal?.isOpen == true)
            #expect(chat.reveal?.offset == 64)
            chat.send([Step(phase: .ended)])
            #expect(chat.reveal?.offset == 0)
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.offset == start)
            chat.close()
        }

        @Test func cancelledClosesItToo() {
            let chat = Chat(reveal: true)
            chat.send(Self.gesture([Step(dx: -10, dy: 0)] + [Step(dx: -10, dy: 0)], end: .cancelled))
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.reveal?.offset == 0)
            chat.close()
        }

        @Test func itsCoastingIsSwallowedAndTheNextScrollMovesFromItsFirstEvent() {
            let chat = Chat(reveal: true)
            let start = chat.offset
            chat.send(Self.gesture((0..<5).map { _ in Step(dx: -12, dy: 0) }, coast: [-8, -6, -4, -2]))
            #expect(chat.offset == start)
            // The next vertical gesture, sent to the twin from the same place too.
            let twin = Chat(reveal: false)
            let scroll = Self.gesture((0..<8).map { _ in Step(dx: 0, dy: -15) })
            chat.send(scroll)
            twin.send(scroll)
            #expect(chat.offset == twin.offset)
            #expect(chat.offset != start)
            chat.close()
            twin.close()
        }

        @Test func aNewGestureWhileTheTimesAreStillOpenClosesThemFirst() {
            let chat = Chat(reveal: true)
            // The end of this one is lost.
            chat.send([Step(phase: .mayBegin), Step(dx: -10, dy: 0, phase: .began), Step(dx: -20, dy: 0)])
            #expect(chat.reveal?.isOpen == true)
            chat.send([Step(dx: 0, dy: -8, phase: .began), Step(phase: .ended)])
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.reveal?.offset == 0)
            chat.close()
        }

        @Test func aSwipeToTheRightDoesNothing() {
            let (chat, twin) = both(Self.gesture((0..<10).map { _ in Step(dx: 12, dy: 0) }))
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.offset == twin.offset)
            chat.close()
            twin.close()
        }

        /// With natural scrolling off, AppKit's deltas are the fingers' turned round: fingers moving
        /// left give content moving right, a positive `scrollingDeltaX`.
        @Test func withNaturalScrollingOffTheFingersToTheLeftStillOpenIt() {
            let chat = Chat(reveal: true)
            chat.send(Self.gesture((0..<3).map { _ in Step(dx: 10, dy: 0) }, end: .changed), inverted: false)
            #expect(chat.reveal?.isOpen == true)
            #expect(chat.reveal?.offset == 30)
            chat.close()
        }

        /// Only a trackpad's or a Magic Mouse's phased, precise deltas can open the times: a
        /// wheel's sideways notches (no phases), and phased events without precise deltas, are
        /// AppKit's from their first event, untouched, as on `main`.
        @Test(arguments: [false, true])
        func aWheelOrAnythingNotPreciseIsAppKitsUntouched(phased: Bool) {
            let steps =
                phased
                ? Self.gesture((0..<6).map { _ in Step(dx: -12, dy: 0, precise: false) }).map {
                    var step = $0
                    step.precise = false
                    return step
                }
                : (0..<6).map { _ in Step(dx: -12, dy: 0, phase: .none, precise: false) }
            let chat = Chat(reveal: true)
            chat.send(steps)
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.reveal?.offset == 0)
            #expect(!chat.handedOn.isEmpty)
            #expect(chat.handedOn.allSatisfy { !$0.hasPreciseScrollingDeltas })
            // Each reaches AppKit once, as it came, and never through the queue again.
            #expect(chat.handedOn.count <= steps.count)
            let twin = Chat(reveal: false)
            twin.send(steps)
            #expect(chat.offset == twin.offset)
            chat.close()
            twin.close()
        }

        // MARK: Coasting, as AppKit knows it

        /// AppKit tracks a flick from its first event and takes its coasting from the queue too:
        /// not one coasting event reaches `scrollWheel(with:)`, so a flag kept from them would say
        /// "not coasting" all through it. AppKit's live scroll is what says.
        @Test func appKitTakesAFlicksCoastingItselfAndSaysWhenItsScrolling() {
            let chat = Chat(reveal: true)
            var scrolling: [Bool] = []
            chat.view.times.liveScroll = { scrolling.append($0) }
            chat.send(Self.gesture((0..<6).map { _ in Step(dx: 0, dy: -20) }, coast: [-15, -12, -9, -4]))
            print("time swipe events: a flick reached AppKit through the view as \(chat.handedOn.map(\.phase))")
            #expect(chat.handedOn.allSatisfy { $0.momentumPhase.isEmpty })
            #expect(scrolling == [true, false])
            #expect(!chat.view.times.appKitScrolling)
            chat.close()
        }

        /// While AppKit scrolls the chat (its coasting included), resting fingers are AppKit's at
        /// once, to stop it; once it says it's done, they're a possible swipe again, and the very
        /// next swipe to the left opens the times. Made events don't coast, so AppKit's word is
        /// given here as it gives it.
        @Test func restingFingersOnAChatAppKitIsScrollingAreItsAndTheNextSwipeOpens() {
            let chat = Chat(reveal: true)
            let center = NotificationCenter.default
            center.post(name: NSScrollView.willStartLiveScrollNotification, object: chat.view)
            chat.send([Step(phase: .mayBegin)])
            #expect(chat.handedOn.map(\.phase) == [.mayBegin])
            chat.send([Step(phase: .cancelled)])
            // The coast stopped.
            center.post(name: NSScrollView.didEndLiveScrollNotification, object: chat.view)
            chat.handedOn = []
            chat.send([Step(phase: .mayBegin), Step(dx: -6, dy: 0, phase: .began), Step(dx: -6, dy: 0)])
            #expect(chat.handedOn.isEmpty)
            #expect(chat.reveal?.isOpen == true)
            chat.send([Step(phase: .ended)])
            #expect(chat.reveal?.isOpen == false)
            chat.close()
        }

        /// AppKit's end of a live scroll can go missing (the chat's own scroll view ends its own
        /// then: `TranscriptScrollView.endLiveScroll`). A chat that leaves its window, or goes out
        /// of sight, mid-coast doesn't keep handing resting fingers to AppKit afterwards.
        @Test(arguments: [false, true])
        func aChatThatLeavesItsWindowOrSightMidCoastOpensOnTheNextSwipe(hides: Bool) {
            let chat = Chat(reveal: true)
            NotificationCenter.default.post(name: NSScrollView.willStartLiveScrollNotification, object: chat.view)
            #expect(chat.view.times.appKitScrolling)
            if hides {
                chat.view.isHidden = true
                chat.view.isHidden = false
            } else {
                chat.window.contentView = nil
                chat.window.contentView = chat.view
            }
            chat.settle()
            chat.handedOn = []
            chat.send([Step(phase: .mayBegin), Step(dx: -6, dy: 0, phase: .began), Step(dx: -6, dy: 0)])
            #expect(chat.handedOn.isEmpty)
            #expect(chat.reveal?.isOpen == true)
            chat.send([Step(phase: .ended)])
            chat.close()
        }

        /// A zoom (⌘+, ⌘−) while the fingers hold the times open: the bubbles make the new zoom's
        /// room at once, not the old zoom's until they lift.
        @Test func aZoomWhileTheTimesAreOpenGivesThemTheNewZoomsRoomAtOnce() {
            let chat = Chat(reveal: true)
            chat.send([Step(phase: .mayBegin), Step(dx: -40, dy: 0, phase: .began), Step(dx: -60, dy: 0)])
            #expect(chat.reveal?.offset == 64)
            chat.view.times.cap = 80
            #expect(chat.reveal?.width == 80)
            #expect(chat.reveal?.offset == 80)
            chat.view.times.cap = 50
            #expect(chat.reveal?.offset == 50)
            // The fingers go on from where they are, under the new cap.
            chat.send([Step(dx: 70, dy: 0)])
            #expect(chat.reveal?.offset == 30)
            chat.send([Step(phase: .ended)])
            chat.close()
        }

        // MARK: A chat too short to scroll

        /// A chat shorter than its view, bouncing or not: AppKit still tracks a gesture from its
        /// first event, and takes the rest itself. What reaches it through the view comes once,
        /// in order, and nothing goes round (`send` counts).
        @Test(arguments: [NSScrollView.Elasticity.none, .automatic])
        func aChatTooShortToScrollTakesEachEventOnceInOrder(bounce: NSScrollView.Elasticity) {
            let chat = Chat(reveal: true, startingAt: 0, height: 300)
            chat.view.verticalScrollElasticity = bounce
            func sent(_ steps: [Step]) -> [String] {
                steps.map { "\($0.phase) \($0.momentum) \(Int($0.dx)) \(Int($0.dy))" }
            }
            let phases: [(NSEvent.Phase, Phase)] = [
                (.mayBegin, .mayBegin), (.began, .began), (.changed, .changed), (.ended, .ended),
                (.cancelled, .cancelled),
            ]
            let momenta: [(NSEvent.Phase, Momentum)] = [(.began, .began), (.changed, .changed), (.ended, .ended)]
            func reached() -> [String] {
                chat.handedOn.map { event in
                    let phase = phases.first { $0.0 == event.phase }?.1 ?? .none
                    let momentum = momenta.first { $0.0 == event.momentumPhase }?.1 ?? .none
                    return "\(phase) \(momentum) \(Int(event.scrollingDeltaX)) \(Int(event.scrollingDeltaY))"
                }
            }
            /// Every event once, in order: all of them, or (AppKit tracking) the first few.
            func once(_ steps: [Step], _ what: String) {
                print(
                    "time swipe events: short chat, \(bounce == .none ? "no bounce" : "bounce"), \(what): \(reached())")
                let all = sent(steps)
                #expect(!reached().isEmpty)
                #expect(reached() == Array(all.prefix(reached().count)))
                #expect(Set(chat.handedOn.map(ObjectIdentifier.init)).count == chat.handedOn.count)
            }
            // A vertical gesture, its first events held and then handed on.
            let vertical = Self.gesture(
                [Step(dx: 0, dy: -1), Step(dx: 0, dy: -2)] + (0..<5).map { _ in Step(dx: 0, dy: -10) })
            chat.send(vertical)
            once(vertical, "vertical")
            #expect(chat.reveal?.isOpen == false)
            // A swipe to the left: the times', none of it AppKit's.
            chat.handedOn = []
            chat.send(Self.gesture((0..<5).map { _ in Step(dx: -12, dy: 0) }))
            #expect(chat.handedOn.isEmpty)
            #expect(chat.reveal?.isOpen == false)
            // A nudge under the deciding distance: AppKit's when the fingers lift.
            chat.handedOn = []
            let nudge = Self.gesture([Step(dx: 0, dy: -1), Step(dx: 0, dy: -1)])
            chat.send(nudge)
            once(nudge, "nudge")
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.offset == 0)
            chat.close()
        }

        /// Where AppKit doesn't track a gesture, the events put back in the queue come back
        /// through the view: each goes on once, in order, and the swipe isn't decided again. Here
        /// "AppKit" is a list that tracks nothing.
        @Test func whereAppKitDoesntTrackEventsPutBackComeBackOnceAndArentDecidedAgain() {
            let view = NSView(frame: NSRect(x: 0, y: 0, width: 800, height: 600))
            let times = TimeSwipe(view: view)
            times.reveal = TimeReveal()
            var appKit: [NSEvent] = []
            var taken = 0
            // Held until 4 points: may-begin, began and the first change; handed on at the second.
            let steps = Self.gesture([
                Step(dx: 0, dy: -1), Step(dx: 0, dy: -2), Step(dx: 0, dy: -10), Step(dx: 0, dy: -10),
            ])
            let app = NSApplication.shared
            Chat.nested {
                for step in steps { app.postEvent(Self.event(step, at: Self.open, inverted: true), atStart: false) }
                while let event = app.nextEvent(matching: .scrollWheel, until: nil, inMode: .default, dequeue: true) {
                    taken += 1
                    if !times.take(event, passOn: { appKit.append($0) }) { appKit.append(event) }
                    if taken > 3 * steps.count { break }
                }
            }
            let dy = appKit.map { Int($0.scrollingDeltaY) }
            print(
                "time swipe events: AppKit tracking nothing got \(appKit.map(\.phase.rawValue)) \(dy), \(taken) taken")
            #expect(appKit.map(\.phase) == [.mayBegin, .began, .changed, .changed, .changed, .ended])
            #expect(dy == [0, -1, -2, -10, -10, 0])
            // The three put back come round once: sent, and the may-begin's three after it.
            #expect(taken == steps.count + 3)
        }

        // MARK: Something over the window

        /// The picture or table viewer opening over the window takes its scrolling: open times
        /// close, and events held for a swipe being decided are dropped, as when the window resigns.
        @Test func aViewerOverTheWindowClosesTheTimesAndDropsWhatsHeld() {
            let chat = Chat(reveal: true)
            chat.send([Step(phase: .mayBegin), Step(dx: -10, dy: 0, phase: .began), Step(dx: -10, dy: 0)])
            #expect(chat.reveal?.isOpen == true)
            chat.view.times.covered = true
            #expect(chat.reveal?.isOpen == false)
            #expect(chat.reveal?.offset == 0)
            chat.view.times.covered = false
            // Held: too short to tell; then covered.
            chat.handedOn = []
            chat.send([Step(phase: .mayBegin), Step(dx: 0, dy: -1, phase: .began)])
            #expect(chat.handedOn.isEmpty)
            chat.view.times.covered = true
            chat.view.times.covered = false
            // Nothing held comes out later, with the next gesture.
            chat.send([Step(phase: .mayBegin), Step(dx: -6, dy: 0, phase: .began), Step(dx: -6, dy: 0)])
            #expect(chat.handedOn.isEmpty)
            #expect(chat.reveal?.isOpen == true)
            chat.send([Step(phase: .ended)])
            chat.close()
        }

        // MARK: Sideways content under the fingers

        @Test func overACodeBlockOrTableCardThatCanScrollThatWayTheContentKeepsTheSwipe() throws {
            let chat = Chat(reveal: true)
            let inner = chat.sideways
            print("time swipe events: sideways scrollers \(inner.map { $0.documentVisibleRect })")
            #expect(inner.count == 2)
            for scroll in inner {
                let point = chat.middle(of: scroll)
                // Handed to the conversation's scroll view, as when the inner one passes it on.
                chat.send(Self.gesture((0..<6).map { _ in Step(dx: -12, dy: 0) }), at: point)
                #expect(chat.reveal?.isOpen == false)
                #expect(chat.reveal?.offset == 0)
                // Scrolled to its right end, it has no more that way: the swipe opens the times.
                let document = try #require(scroll.documentView)
                scroll.contentView.scroll(to: NSPoint(x: document.bounds.width - scroll.contentView.bounds.width, y: 0))
                scroll.reflectScrolledClipView(scroll.contentView)
                chat.send([Step(phase: .mayBegin), Step(dx: -6, dy: 0, phase: .began), Step(dx: -6, dy: 0)], at: point)
                #expect(chat.reveal?.isOpen == true)
                chat.send([Step(phase: .ended)], at: point)
                #expect(chat.reveal?.isOpen == false)
            }
            chat.close()
        }

        /// The window's own routing, done as it does it for a scroll event: to the view under the
        /// pointer (`hitTest`), whose responder chain takes it from there. Made events have no
        /// window (`NSEvent.window` is nil, so `NSWindow.sendEvent` drops them) unless the window
        /// is on screen, which a test mustn't do. A code block or table card keeps a swipe to the
        /// left even at its end, where it bounces: over one the times don't open. A vertical
        /// gesture over one goes on to the conversation.
        @Test func throughHitTestingTheCodeBlockOrTableCardUnderTheFingersKeepsTheSwipe() throws {
            let chat = Chat(reveal: true)
            for scroll in chat.sideways {
                let point = chat.middle(of: scroll)
                let frame = try #require(chat.window.contentView?.superview)
                let under = try #require(frame.hitTest(frame.convert(point, from: nil)))
                #expect(under.enclosingScrollView === scroll)
                chat.handedOn = []
                chat.send(Self.gesture((0..<6).map { _ in Step(dx: -12, dy: 0) }), at: point) {
                    under.scrollWheel(with: $0)
                }
                print(
                    "time swipe events: through \(type(of: under)), the inner one went to \(scroll.documentVisibleRect.minX); the conversation's view got \(chat.handedOn.count)"
                )
                #expect(scroll.documentVisibleRect.minX == 72)
                #expect(chat.handedOn.isEmpty)
                #expect(chat.reveal?.isOpen == false)
                // At its right end the inner one has no more that way.
                let document = try #require(scroll.documentView)
                scroll.contentView.scroll(to: NSPoint(x: document.bounds.width - scroll.contentView.bounds.width, y: 0))
                scroll.reflectScrolledClipView(scroll.contentView)
                let end = scroll.documentVisibleRect.minX
                chat.send([Step(phase: .mayBegin), Step(dx: -6, dy: 0, phase: .began), Step(dx: -6, dy: 0)], at: point)
                {
                    under.scrollWheel(with: $0)
                }
                print(
                    "time swipe events: at its end, the inner one at \(scroll.documentVisibleRect.minX) of \(end); times open \(chat.reveal?.isOpen == true); the conversation's view got \(chat.handedOn.count)"
                )
                #expect(chat.reveal?.isOpen == false)
                #expect(chat.handedOn.isEmpty)
                chat.send([Step(phase: .ended)], at: point) { under.scrollWheel(with: $0) }
                #expect(scroll.documentVisibleRect.minX == end)
                // Up and down over it, the conversation scrolls as it does without the swipe.
                let start = chat.offset
                chat.handedOn = []
                let vertical = Self.gesture((0..<5).map { _ in Step(dx: 0, dy: -10) })
                chat.send(vertical, at: point) { under.scrollWheel(with: $0) }
                let twin = Chat(reveal: false)
                let twinUnder = twin.window.contentView?.superview.flatMap { $0.hitTest($0.convert(point, from: nil)) }
                twin.send(vertical, at: point) { twinUnder?.scrollWheel(with: $0) }
                print(
                    "time swipe events: a vertical gesture over it moved the conversation \(chat.offset - start), its twin \(twin.offset - start) ; the view got \(chat.handedOn.map(\.phase))"
                )
                #expect(chat.offset == twin.offset)
                twin.close()
                chat.view.scroll(toOffset: start)
                chat.settle()
            }
            chat.close()
        }
    }

    /// A test that hangs in AppKit's tracking (waiting for an event that never comes) ends the
    /// process, failing, instead of the run.
    struct EventTestRun: SuiteTrait, TestTrait, TestScoping {
        var isRecursive: Bool { true }

        func provideScope(
            for test: Test, testCase: Test.Case?, performing function: @Sendable () async throws -> Void
        ) async throws {
            guard testCase != nil else { return try await function() }
            let name = test.name
            let watchdog = DispatchWorkItem {
                print("TimeSwipeEventTests: \(name) hung, for 2 minutes")
                exit(3)
            }
            DispatchQueue.global().asyncAfter(deadline: .now() + 120, execute: watchdog)
            defer { watchdog.cancel() }
            try await function()
        }
    }

    /// The events the tests above make read as a trackpad's to AppKit. No AppKit tracking: on always.
    @MainActor struct TimeSwipeEventShapeTests {
        @Test func theEventsAreTheTrackpadsAsAppKitReadsThem() {
            let event = TimeSwipeEventTests.event(
                TimeSwipeEventTests.Step(dx: -6, dy: 2, phase: .began), at: TimeSwipeEventTests.open, inverted: true)
            #expect(event.type == .scrollWheel)
            #expect(event.hasPreciseScrollingDeltas)
            #expect(event.phase == .began)
            #expect(event.momentumPhase.isEmpty)
            #expect(event.scrollingDeltaX == -6)
            #expect(event.scrollingDeltaY == 2)
            #expect(event.isDirectionInvertedFromDevice)
            #expect(
                !TimeSwipeEventTests.event(TimeSwipeEventTests.Step(), at: TimeSwipeEventTests.open, inverted: false)
                    .isDirectionInvertedFromDevice)
            let coasting = TimeSwipeEventTests.event(
                TimeSwipeEventTests.Step(dy: 3, phase: .none, momentum: .changed), at: TimeSwipeEventTests.open,
                inverted: true)
            #expect(coasting.momentumPhase == .changed)
        }
    }
#endif
