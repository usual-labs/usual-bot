#if os(macOS)
    import AppKit
    import SwiftUI

    /// One side panel's slide, read on every frame by everything that moves with it: the chat,
    /// the panel, and the name held still at the chat's leading edge (`staysAtPaneLeadingEdge`).
    /// Each works out where it is from the same start and the same curve, so nothing drifts. With
    /// SwiftUI animations instead, what was in the header's bar started its own later than the
    /// chat's, and the panel's glass buttons didn't show mid-slide.
    @MainActor @Observable final class SlideClock {
        /// Counts the slides that have ended, so what reads `isSliding` hears the end. The start
        /// needs no signal: `turn` runs in the body that turns, so its frames start in that same
        /// update, without a second one.
        private var arrivals = 0
        /// Whether the panel is open, or opening: the chat is laid out for this already.
        @ObservationIgnored private(set) var presented: Bool
        /// How far the panel moves (its width), and how far the chat's column does.
        @ObservationIgnored var panelDistance: CGFloat = 0
        @ObservationIgnored var chatDistance: CGFloat = 0
        /// Progress towards `presented` when the slide began; above 0 when it turned back midway.
        @ObservationIgnored private var from: CGFloat = 1
        /// When the slide began: just after the frame that laid the chat out at its new width, so
        /// that frame's work isn't counted as time already slid.
        @ObservationIgnored private var start: CFTimeInterval?
        /// Turned, and not yet arrived.
        @ObservationIgnored private var pending = false
        @ObservationIgnored let duration: TimeInterval
        #if DEBUG
            /// The bench has heard of this slide's first step.
            @ObservationIgnored private var moved = false
        #endif

        init(presented: Bool, duration: TimeInterval = SidePanelMotion.duration) {
            self.presented = presented
            self.duration = duration
        }

        /// The panel opens or closes. The chat takes its new layout now, so the slide starts from
        /// where things look at `time`: the place it was in, or halfway if it turns back. Idempotent,
        /// so a view's body can call it.
        func turn(to presented: Bool, at time: CFTimeInterval, animated: Bool = true) {
            guard presented != self.presented else { return }
            let openness = openness(at: time)
            self.presented = presented
            start = nil
            guard animated else {
                pending = false
                from = 1
                return
            }
            pending = true
            from = presented ? openness : 1 - openness
            #if DEBUG
                moved = false
                SlideTrace.mark?("turn", time)
            #endif
        }

        /// Starts the frames, once the one that turned has been drawn.
        func begin() {
            guard pending else { return }
            DispatchQueue.main.async { [self] in startAfterTurn(at: CACurrentMediaTime()) }
        }

        /// The turn's frame is done at `time`. Starts the slide a frame back: started at `time`,
        /// the next frame read about no time slid and drew where the turn's had, so nothing moved
        /// until the one after. One frame of the curve at most ahead of a slide that starts as the
        /// turn's frame ends.
        func startAfterTurn(at time: CFTimeInterval) {
            startSlide(at: time - Self.frameInterval)
        }

        /// The shortest time between two frames on the main screen.
        static var frameInterval: CFTimeInterval { frameInterval(screen: NSScreen.main?.minimumRefreshInterval) }

        /// A screen's interval, or 60 Hz's when there's none or it makes no sense: a Mac's screen
        /// said 0 for a moment once (December 2026), and the first frame didn't move.
        static func frameInterval(screen interval: CFTimeInterval?) -> CFTimeInterval {
            guard let interval, interval.isFinite, interval > 0, interval <= 1.0 / 10 else { return 1.0 / 60 }
            return interval
        }

        /// Starts the slide's time at `time`, if it's turned and not started yet.
        func startSlide(at time: CFTimeInterval) {
            guard pending, start == nil else { return }
            start = time
            #if DEBUG
                SlideTrace.mark?("start", CACurrentMediaTime())
            #endif
        }

        /// The slide is over; what reads the clock stops ticking.
        func finish() {
            pending = false
            start = nil
            from = 1
            arrivals += 1
        }

        /// Whether it's still on its way (and a moment after, until `finish`); what reads the clock
        /// ticks only then.
        var isSliding: Bool {
            _ = arrivals
            return pending
        }

        /// How long the slide has left at `time`: all of it while it hasn't started, nil when
        /// it isn't sliding.
        func remaining(at time: CFTimeInterval) -> TimeInterval? {
            guard pending else { return nil }
            guard let start else { return duration }
            return max(0, start + duration - time)
        }

        /// The slide's time has started.
        var hasStarted: Bool { start != nil }

        /// How far towards `presented` things are at `time`, 0 to 1.
        func progress(at time: CFTimeInterval) -> CGFloat {
            guard pending else { return 1 }
            guard let start else { return from }
            let elapsed = min(1, max(0, (time - start) / duration))
            #if DEBUG
                if elapsed > 0, !moved {
                    moved = true
                    SlideTrace.mark?("moved", time)
                }
            #endif
            return from + (1 - from) * CGFloat(Self.curve.value(at: elapsed))
        }

        /// How open the panel looks at `time`: 0 closed, 1 open.
        func openness(at time: CFTimeInterval) -> CGFloat {
            let progress = progress(at: time)
            return presented ? progress : 1 - progress
        }

        /// The panel's offset from its open place.
        func panelOffset(at time: CFTimeInterval) -> CGFloat {
            panelDistance * (1 - openness(at: time))
        }

        /// The chat's offset from where it's laid out: it starts where it was before the turn.
        func chatOffset(at time: CFTimeInterval) -> CGFloat {
            Self.offset(openness: openness(at: time), presented: presented, distance: chatDistance)
        }

        /// What sits at the pane's leading edge stays there: the chat moves as a picture, and this
        /// takes it back the same way. The pane's leading edge doesn't move as a panel opens.
        func leadingEdgeOffset(at time: CFTimeInterval) -> CGFloat {
            -chatOffset(at: time)
        }

        /// Laid out for an open panel, a view `distance` further while it's closed; laid out for
        /// a closed one, `distance` back while it's open.
        nonisolated static func offset(openness: CGFloat, presented: Bool, distance: CGFloat) -> CGFloat {
            presented ? distance * (1 - openness) : -distance * openness
        }

        /// `SidePanelMotion.curve`'s path.
        static let curve = UnitCurve.bezier(
            startControlPoint: UnitPoint(x: 0.25, y: 1), endControlPoint: UnitPoint(x: 0.5, y: 1))
    }

    /// The clock that drives a view's frames, and whether its chat is laid out for an open panel:
    /// equal while that's unchanged, so a view reading it hears the turn in the update that makes
    /// it.
    #if DEBUG
        /// For `USUALBOT_PANEL_BENCH`: when a slide turned, when its time started, and when an
        /// offset was first worked out past where it started ("turn", "start", "moved").
        public enum SlideTrace {
            @MainActor public static var mark: ((String, CFTimeInterval) -> Void)?
        }
    #endif

    struct SlideClockValue: Equatable {
        let clock: SlideClock
        let presented: Bool

        static func == (lhs: Self, rhs: Self) -> Bool { lhs.clock === rhs.clock && lhs.presented == rhs.presented }
    }

    extension EnvironmentValues {
        @Entry var slideClock: SlideClockValue? = nil
    }

    extension View {
        /// At the chat pane's leading edge: stays put while a side panel slides the chat beside it.
        func staysAtPaneLeadingEdge() -> some View {
            modifier(StaysAtPaneLeadingEdge())
        }
    }

    private struct StaysAtPaneLeadingEdge: ViewModifier {
        @Environment(\.slideClock) private var slide

        func body(content: Content) -> some View {
            let clock = slide?.clock
            TimelineView(.animation(paused: clock?.isSliding != true)) { _ in
                content.offset(x: clock?.leadingEdgeOffset(at: CACurrentMediaTime()) ?? 0)
            }
        }
    }

    /// The header's hairline, from the pane's leading edge to the panel's while the chat under it
    /// slides: moved with the chat alone, it left a gap at one end for the slide's length.
    struct SlidingHairline: View {
        @Environment(\.slideClock) private var slide

        var body: some View {
            let clock = slide?.clock
            TimelineView(.animation(paused: clock?.isSliding != true)) { _ in
                let moved = clock?.chatOffset(at: CACurrentMediaTime()) ?? 0
                let sliding = clock?.isSliding == true
                Theme.border.frame(maxWidth: .infinity).frame(height: 1)
                    // The trailing end runs on under the panel; past the window it isn't drawn.
                    .padding(.leading, -max(0, moved))
                    .padding(.trailing, sliding ? -(clock?.panelDistance ?? 0) : 0)
            }
            .allowsHitTesting(false)
        }
    }
#endif
