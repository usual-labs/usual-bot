#if os(macOS)
    import AppKit
    import QuartzCore
    import SwiftUI
    import Testing

    @testable import UsualUI

    /// The Mac's side panel: the chat beside it slides as one picture, the chats kept out of sight
    /// keep their width until the slide is over, and the conversation stays as wide as the chat.
    @MainActor struct SidePanelSlideTests {
        @Test func theChatStartsWhereItWasAndEndsInPlace() {
            let opening = { SlideClock.offset(openness: $0, presented: true, distance: 195) }
            let closing = { SlideClock.offset(openness: $0, presented: false, distance: 195) }
            #expect(opening(0) == 195)
            #expect(opening(1) == 0)
            #expect(closing(1) == -195)
            #expect(closing(0) == 0)
            // Turned back halfway, the chat is where it was: its width moved the column as far
            // the other way.
            #expect(opening(0.5) - closing(0.5) == 195)
        }

        /// The name sits at the pane's leading edge, which a panel opening at the other side doesn't
        /// move: however far the messages slide, the name stays where it is the whole way.
        @Test func theNameStaysAtThePanesEdgeHoweverFarTheMessagesSlide() {
            for messages: CGFloat in [0, 80, 195] {
                for opens in [true, false] {
                    let clock = SlideClock(presented: !opens, duration: 0.4)
                    clock.panelDistance = 390
                    clock.chatDistance = messages
                    let now = CACurrentMediaTime()
                    clock.turn(to: opens, at: now)
                    clock.startSlide(at: now)
                    for time in [now, now + 0.1, now + 0.2, now + 1] {
                        #expect(clock.chatOffset(at: time) + clock.leadingEdgeOffset(at: time) == 0)
                    }
                }
            }
        }

        @Test func theSlideWaitsForTheFrameThatTurnedThenArrives() async {
            let clock = SlideClock(presented: false, duration: 0.4)
            clock.panelDistance = 390
            clock.chatDistance = 195
            let now = CACurrentMediaTime()
            clock.turn(to: true, at: now)
            // Laid out open already, everything still where it was.
            #expect(clock.panelOffset(at: now + 1) == 390)
            #expect(clock.chatOffset(at: now + 1) == 195)
            // The name is held back as far as the messages moved.
            #expect(clock.leadingEdgeOffset(at: now + 1) == -195)
            clock.begin()
            #expect(clock.isSliding)
            await waitFor { clock.progress(at: CACurrentMediaTime()) > 0 }
            let later = CACurrentMediaTime() + 1
            #expect(clock.panelOffset(at: later) == 0)
            #expect(clock.chatOffset(at: later) == 0)
            clock.finish()
            #expect(!clock.isSliding)
            #expect(clock.openness(at: now) == 1)
        }

        @Test func theFrameAfterTheTurnsHasAlreadyMoved() {
            let clock = SlideClock(presented: false, duration: 0.4)
            clock.turn(to: true, at: 10)
            // The turn's frame is done at 20: the next frame, however soon, has moved by a frame
            // of the curve. Started at 20, it read about no time and drew where the turn's had.
            clock.startAfterTurn(at: 20)
            let frame = CGFloat(SlideClock.curve.value(at: SlideClock.frameInterval / 0.4))
            #expect(abs(clock.progress(at: 20) - frame) < 0.0001)
            #expect(frame > 0.01)
        }

        @Test func theSlideEndsFromItsOwnStart() {
            let clock = SlideClock(presented: false, duration: 0.4)
            #expect(clock.remaining(at: 0) == nil)
            clock.turn(to: true, at: 10)
            // Not started yet, however long since the turn: all of it still to go.
            #expect(clock.remaining(at: 30) == 0.4)
            clock.startSlide(at: 30)
            #expect(abs(clock.remaining(at: 30.1)! - 0.3) < 0.0001)
            #expect(clock.remaining(at: 31) == 0)
        }

        @Test func closingTheMessageBoxBesideThePanelKeepsItsCaret() {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 800, height: 400), styleMask: [.titled], backing: .buffered,
                defer: false)
            let root = NSView(frame: NSRect(x: 0, y: 0, width: 800, height: 400))
            window.contentView = root
            let panel = NSView(frame: NSRect(x: 500, y: 0, width: 300, height: 400))
            let inside = NSView(frame: NSRect(x: 520, y: 20, width: 200, height: 22))
            let reaching = NSView(frame: NSRect(x: 100, y: 20, width: 600, height: 22))
            for view in [panel, inside, reaching] { root.addSubview(view) }
            #expect(LetsGoOfFocus.holds(inside, panel: panel))
            #expect(!LetsGoOfFocus.holds(reaching, panel: panel))
        }

        @Test func turningBackMidwayStartsFromWhereItIs() {
            let clock = SlideClock(presented: false, duration: 0.4)
            clock.panelDistance = 390
            let now = CACurrentMediaTime()
            clock.turn(to: true, at: now)
            // Started at a known time, so "midway" doesn't depend on how soon this test runs again.
            clock.startSlide(at: now)
            let midway = now + 0.1
            let open = clock.openness(at: midway)
            #expect(open > 0 && open < 1)
            clock.turn(to: false, at: midway)
            #expect(abs(clock.openness(at: midway) - open) < 0.001)
        }

        @Test func reduceMotionGoesStraightThere() {
            let clock = SlideClock(presented: false, duration: 0.4)
            clock.panelDistance = 390
            let now = CACurrentMediaTime()
            clock.turn(to: true, at: now, animated: false)
            clock.begin()
            #expect(!clock.isSliding)
            #expect(clock.panelOffset(at: now) == 0)
        }

        @Test func aClosedKeptPanelIsInert() async {
            let toggle = PanelToggle()
            let log = PanelLog()
            let host = Host(KeptPanelHost(toggle: toggle, log: log))
            toggle.open = true
            await log.until { $0.polling && $0.shown == true }
            #expect(log.enabled == true)

            toggle.open = false
            // The poll's cancellation lands a turn after the update that hides the panel.
            await log.until { $0.shown == false && !$0.polling }
            #expect(log.enabled == false)

            toggle.open = true
            await log.until { $0.shown == true && $0.polling }
            #expect(log.enabled == true)
            withExtendedLifetime(host) {}
        }

        @Test func aWideChatsColumnMovesHalfThePanel() {
            #expect(SidePanelMotion.columnShift(whole: 1520, panel: 390, column: 960) == 195)
        }

        @Test func aChatNarrowerThanTheColumnDoesntMove() {
            #expect(SidePanelMotion.columnShift(whole: 750, panel: 390, column: 960) == 0)
        }

        @Test func aColumnThatNarrowsMovesOnlyUntilItFills() {
            // 1200 wide: the column starts 120 in; 810 wide, it fills the chat inside its margins.
            #expect(SidePanelMotion.columnShift(whole: 1200, panel: 390, column: 960) == 120 - ThreadPane.contentMargin)
        }

        @Test func aHiddenChatKeepsItsWidthUntilReleased() {
            let held = Widths()
            let pane = HoldingPane(widths: held)
            pane.hold = PanelHold(width: 500, released: 0)
            let host = Host(pane)
            #expect(held.shown == 300)
            #expect(held.hidden == [500, 500])
            #expect(held.pane == 300)

            pane.hold = PanelHold(width: 500, released: 1)
            host.settle()
            #expect(held.hidden == [300, 500])

            pane.hold = nil
            host.settle()
            #expect(held.hidden == [300, 300])
        }

        @Test func aRowWiderThanTheConversationLeavesItsColumnWhereItIs() {
            let widths = Widths()
            let host = Host(
                WholePixelStack(spacing: 0, scale: 2) {
                    Color.clear.frame(width: 100, height: 10)
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .named("column")).minX
                        } action: {
                            widths.shown = $0
                        }
                    Color.clear.frame(width: 450, height: 10)
                }
                .onGeometryChange(for: CGFloat.self, of: \.size.width) { widths.pane = $0 }
                .frame(width: 300)
                .coordinateSpace(.named("column")))
            _ = host
            #expect(widths.pane == 300)
            #expect(widths.shown == 0)
        }

        @Test func theNamePillsStripNeverDragsTheWindow() {
            let view = KeepsWindowStillView(frame: NSRect(x: 0, y: 0, width: 100, height: 30))
            #expect(!view.mouseDownCanMoveWindow)
            // The click itself goes on to SwiftUI's button over it.
            #expect(view.hitTest(NSPoint(x: 50, y: 15)) == nil)
        }

        /// Waits for `done` with the main queue free: the slide starts from a block queued there.
        /// No deadline, for the reason `PanelLog.until` gives.
        private func waitFor(_ done: () -> Bool) async {
            while !done() {
                // sleep-ok: polls, so the main queue can run what the panel queued.
                try? await Task.sleep(for: .milliseconds(10))
            }
        }

        // MARK: - Hosting

        @MainActor @Observable final class PanelToggle {
            var open = false
        }

        @MainActor final class PanelLog {
            var enabled: Bool? { didSet { heard() } }
            var shown: Bool? { didSet { heard() } }
            /// A page's poll, running until it's let go of.
            var polling = false { didSet { heard() } }
            private var waits: [(done: (PanelLog) -> Bool, then: CheckedContinuation<Void, Never>)] = []

            /// Returns once the panel's content has said `done`, however long the main actor takes to
            /// get there. A full run shares it with every other suite: a 10 ms sleep in a wait came
            /// back 9 s late, and a ten-second deadline failed a panel that was right (CI and
            /// locally, 21 December 2026).
            func until(_ done: @escaping (PanelLog) -> Bool) async {
                if done(self) { return }
                await withCheckedContinuation { waits.append((done, $0)) }
            }

            private func heard() {
                let ready = waits.filter { $0.done(self) }
                waits.removeAll { $0.done(self) }
                for wait in ready { wait.then.resume() }
            }
        }

        /// A chat with a kept panel whose content reports what it hears.
        struct KeptPanelHost: View {
            let toggle: PanelToggle
            let log: PanelLog

            var body: some View {
                Color.clear
                    .sidePanel(
                        isPresented: toggle.open, widthKey: "SidePanelSlideTests.width", idealWidth: 200,
                        widthRange: 200...300, closeTitle: "Close", keepsBuilt: true
                    ) {
                    } panel: {
                        Probe(log: log)
                    }
                    .frame(width: 800, height: 400)
            }
        }

        struct Probe: View {
            let log: PanelLog
            @Environment(\.isEnabled) private var enabled
            @Environment(\.sidePanelShown) private var shown

            var body: some View {
                Color.clear
                    .onChange(of: enabled, initial: true) { log.enabled = enabled }
                    .onChange(of: shown, initial: true) { log.shown = shown }
                    .task(id: shown) {
                        guard shown else { return }
                        log.polling = true
                        // sleep-ok: stands in for a page's poll, which runs until it's cancelled.
                        try? await Task.sleep(for: .seconds(60))
                        log.polling = false
                    }
            }
        }

        @MainActor final class Widths {
            var shown: CGFloat = -1
            var hidden: [CGFloat] = [-1, -1]
            var pane: CGFloat = -1
        }

        @MainActor @Observable final class HoldingPane {
            var hold: PanelHold?
            @ObservationIgnored let widths: Widths

            init(widths: Widths) { self.widths = widths }
        }

        /// A pane 300 wide with one chat on screen and two kept out of sight.
        struct Pane: View {
            let pane: HoldingPane

            var body: some View {
                ZStack {
                    HeldWidth(chat: "shown", order: nil) { measured { pane.widths.shown = $0 } }
                    ForEach(0..<2, id: \.self) { index in
                        HeldWidth(chat: "kept \(index)", order: index) { measured { pane.widths.hidden[index] = $0 } }
                    }
                }
                .onGeometryChange(for: CGFloat.self, of: \.size.width) { pane.widths.pane = $0 }
                .environment(\.panelHold, pane.hold)
                .frame(width: 300, height: 200)
            }

            private func measured(_ width: @escaping (CGFloat) -> Void) -> some View {
                Color.clear.onGeometryChange(for: CGFloat.self, of: \.size.width) { width($0) }
            }
        }

        /// A window off screen, laid out until it settles.
        @MainActor final class Host {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled], backing: .buffered,
                defer: false)

            init(_ pane: HoldingPane) {
                window.isReleasedWhenClosed = false
                window.contentView = NSHostingView(rootView: Pane(pane: pane))
                settle()
            }

            init(_ view: some View) {
                window.isReleasedWhenClosed = false
                window.contentView = NSHostingView(rootView: view)
                settle()
            }

            func settle() {
                for _ in 0..<6 {
                    window.contentView?.layoutSubtreeIfNeeded()
                    RunLoop.main.run(until: Date().addingTimeInterval(0.01))
                }
            }
        }
    }
#endif
