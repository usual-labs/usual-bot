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
    /// Off unless `USUALBOT_EVENT_TESTS=1`, and run one at a time
    /// (`swift test --filter "TimeSwipeEventTests/<name>"`): once AppKit has tracked a gesture in
    /// the test process (`NSScrollingBehaviorConcurrentVBL`), the test runner ends the run with
    /// status 0 after the current test, and every test after it is skipped unseen.
    @MainActor
    @Suite(
        .serialized, .enabled(if: ProcessInfo.processInfo.environment["USUALBOT_EVENT_TESTS"] == "1"))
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
        }

        /// Where the gesture is, in the window (and, with the window at the screen's origin, on it).
        static let open = CGPoint(x: 400, y: 550)

        static func event(_ step: Step, at point: CGPoint, inverted: Bool) -> NSEvent {
            let event = CGEvent(
                scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: Int32(step.dy),
                wheel2: Int32(step.dx), wheel3: 0)!
            event.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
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

            init(reveal: Bool, startingAt offset: CGFloat = 1000) {
                window = NSWindow(
                    contentRect: NSRect(x: 0, y: 0, width: 800, height: 600), styleMask: [.borderless],
                    backing: .buffered, defer: false)
                window.isReleasedWhenClosed = false
                view = TranscriptScrollView()
                let host = NSHostingView(
                    rootView: VStack(spacing: 0) {
                        Color.clear.frame(height: 1100)
                        CodeBlock(language: "swift", code: Self.code).frame(width: 500, height: 120)
                        Color.clear.frame(height: 40)
                        TableCard(table: Self.table).frame(width: 500)
                        Color.clear.frame(maxHeight: .infinity)
                    }
                    .frame(width: 800, height: Self.height, alignment: .top))
                host.sizingOptions = []
                view.hold(host)
                window.contentView = view
                view.frame = NSRect(x: 0, y: 0, width: 800, height: 600)
                view.measured(Self.height)
                view.used(CGRect(x: 0, y: 0, width: 800, height: Self.height))
                self.reveal = reveal ? TimeReveal() : nil
                view.times.reveal = self.reveal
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
                for step in steps {
                    app.postEvent(TimeSwipeEventTests.event(step, at: point, inverted: inverted), atStart: false)
                }
                while let event = app.nextEvent(matching: .scrollWheel, until: nil, inMode: .default, dequeue: true) {
                    if let target { target(event) } else { view.scrollWheel(with: event) }
                    settle(0)
                }
                // Long enough for an overscroll to spring back.
                settle(1.2)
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

        @Test func aVerticalGestureWithSidewaysNoiseScrollsAsWithoutTheSwipe() {
            // Small first steps, which the swipe holds until it's decided, then hands on.
            let steps = Self.gesture(
                [Step(dx: -1, dy: -1), Step(dx: 0, dy: -2), Step(dx: 1, dy: -3)]
                    + (0..<20).map { Step(dx: $0 % 3 == 0 ? -1 : 0, dy: -12) },
                coast: [-10, -8, -6, -4, -2, -1])
            let (chat, twin) = both(steps)
            print("time swipe events: vertical gesture \(chat.offset) vs \(twin.offset), from 1000")
            #expect(twin.offset != 1000)
            #expect(chat.offset == twin.offset)
            #expect(chat.reveal?.isOpen == false)
            chat.close()
            twin.close()
        }

        @Test func aVerticalGestureUpPastTheTopSpringsBackAsWithoutTheSwipe() {
            let steps = Self.gesture([Step(dx: 0, dy: 3)] + (0..<30).map { _ in Step(dx: 0, dy: 20) })
            let (chat, twin) = both(steps, startingAt: 200)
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
