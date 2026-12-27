import HermesKit
import SwiftUI

/// The iPhone swipe-to-reply numbers (`SwipeToReply` in `MessageSwipes`), named here for the Mac.
/// Travel and the arrow grow with the window's zoom; the spring does not.
enum SwipeToReplyLook {
    /// How far the row goes before it resists, and lifting past it replies.
    static let reach: CGFloat = 56
    static let arrowSize: CGFloat = 15
    static let arrowFrame: CGFloat = 32
    static let springDuration: Double = 0.3
    static let springBounce: Double = 0.2
    static let reduceMotionDuration: Double = 0.15

    /// A pull past `limit` goes on at a quarter of the fingers' pace.
    static func resisted(_ distance: CGFloat, limit: CGFloat) -> CGFloat {
        guard distance > limit else { return max(0, distance) }
        return limit + (distance - limit) / 4
    }
}

extension TranscriptItem {
    /// What a swipe can reply to: someone's words, not a tool's.
    var swipesToReply: Bool {
        switch content {
        case .user, .assistant, .member: true
        default: false
        }
    }

    /// iPhone: also a routine's report and a background task's result, which look like the Bot's
    /// own bubbles and have Reply in their menu. A swipe on one did nothing.
    var swipesToReplyOnPhone: Bool {
        switch content {
        case .routine, .background: true
        default: swipesToReply
        }
    }
}

/// iPhone's sideways swipes in a conversation (`SidewaysPan`), decided without UIKit so the tests,
/// which run on the Mac, can check them.
enum PhoneSwipe {
    enum Direction { case left, right }

    /// Sideways over vertical: steeper than about 34° from the horizontal is scrolling.
    static let ratio: CGFloat = 1.5

    enum Outcome: Equatable {
        case begins
        /// A table or code block under the finger scrolls this way itself.
        case scroller
        /// More up or down than sideways.
        case angle
        /// Sideways, the other way.
        case direction
    }

    static func outcome(velocity: CGPoint, direction: Direction, scrollerTakes: Bool) -> Outcome {
        if scrollerTakes { return .scroller }
        guard abs(velocity.x) > abs(velocity.y) * ratio else { return .angle }
        return (direction == .right ? velocity.x > 0 : velocity.x < 0) ? .begins : .direction
    }

    /// Whether a sideways scroller under the finger keeps the swipe. To the right, only while it can
    /// scroll back towards its leading edge, as on the Mac (`TimeSwipe.hasRoom`): at that edge a
    /// table's whole width replied to nothing. To the left (the times), whenever it's wider than it
    /// shows.
    static func scrollerTakes(
        _ direction: Direction, contentWidth: CGFloat, width: CGFloat, offset: CGFloat, leadingInset: CGFloat = 0
    ) -> Bool {
        guard contentWidth > width + 1 else { return false }
        return direction == .left || offset > -leadingInset + 1
    }

    /// The conversation's scrolling and iOS's swipe back from anywhere in the chat wait to see
    /// whether a touch is a sideways swipe. The swipe back from the screen's edge doesn't, and two
    /// sideways swipes never wait on each other.
    static func waits(otherIsPan: Bool, otherIsScreenEdge: Bool, otherIsSideways: Bool) -> Bool {
        otherIsPan && !otherIsScreenEdge && !otherIsSideways
    }
}

#if os(macOS)
    import AppKit

    /// Mac: a two-finger swipe to the right over one message. Only that row reads `pull`.
    @MainActor @Observable
    final class ReplySwipe {
        /// The message the fingers took, from the swipe's start until its spring back ends.
        var itemID: Int?
        /// How far that row has moved, rubber-banded past `reach`.
        var pull: CGFloat = 0
        /// How far the arrow has come in: 0 to 1. With Reduce Motion this grows and the row stays.
        var progress: CGFloat = 0
        var armed = false
        var reach: CGFloat = SwipeToReplyLook.reach
        /// Where each replyable row sits, in the conversation scroll view's coordinates.
        @ObservationIgnored private var frames: [Int: CGRect] = [:]
        @ObservationIgnored private var replies: [Int: () -> Void] = [:]
        @ObservationIgnored private var springs = 0
        @ObservationIgnored private var felt = false

        func place(_ id: Int, frame: CGRect, reply: @escaping () -> Void) {
            frames[id] = frame
            replies[id] = reply
        }

        func remove(_ id: Int) {
            frames[id] = nil
            replies[id] = nil
        }

        /// The replyable message under `point`, in `view`'s coordinates.
        func message(at point: CGPoint, in view: NSView) -> Int? {
            frames.first { _, frame in
                let inView = view.convert(frame, from: nil)
                return inView.contains(point)
            }?.key
        }

        func begin(_ id: Int) {
            springs += 1
            itemID = id
            pull = 0
            progress = 0
            armed = false
            felt = false
        }

        func show(_ distance: CGFloat, pastReach: Bool) {
            let reduce = Self.reduceMotion
            progress = min(1, (reach > 0 ? distance / reach : 0))
            if reduce {
                pull = 0
            } else {
                pull = distance
            }
            if pastReach, !felt {
                felt = true
                NSHapticFeedbackManager.defaultPerformer.perform(.alignment, performanceTime: .now)
            }
            armed = pastReach
        }

        func finish(commit: Bool) {
            if commit, let id = itemID { replies[id]?() }
            springBack()
        }

        func cancel() {
            springBack()
        }

        private func springBack() {
            springs += 1
            let spring = springs
            let reduce = Self.reduceMotion
            guard pull > 0 || progress > 0 else {
                clear()
                return
            }
            withAnimation(
                reduce
                    ? .easeOut(duration: SwipeToReplyLook.reduceMotionDuration)
                    : .spring(duration: SwipeToReplyLook.springDuration, bounce: SwipeToReplyLook.springBounce)
            ) {
                pull = 0
                progress = 0
                armed = false
            } completion: { [weak self] in
                guard let self, self.springs == spring else { return }
                self.clear()
            }
        }

        private func clear() {
            itemID = nil
            pull = 0
            progress = 0
            armed = false
            felt = false
        }

        #if DEBUG
            nonisolated(unsafe) static var reduceMotionForTests: Bool?
        #endif

        private static var reduceMotion: Bool {
            #if DEBUG
                if let reduceMotionForTests { return reduceMotionForTests }
            #endif
            return NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        }
    }

    /// Registers a replyable Mac row and slides it with a swipe to the right.
    struct ReplySwipeIfAble: ViewModifier {
        let item: TranscriptItem
        let actions: MessageActions?
        @Environment(ReplySwipe.self) private var swipe: ReplySwipe?

        func body(content: Content) -> some View {
            if let actions, item.swipesToReply, let swipe {
                content
                    .modifier(ReplySlide(itemID: item.id, swipe: swipe))
                    .background {
                        ReplyHit(id: item.id, swipe: swipe) { actions.reply(item) }
                    }
            } else {
                content
            }
        }
    }

    /// Only the row being swiped reads the pull, so other rows' bodies stay still.
    private struct ReplySlide: ViewModifier {
        let itemID: Int
        let swipe: ReplySwipe
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        @Environment(\.windowZoom) private var zoom

        func body(content: Content) -> some View {
            if swipe.itemID == itemID {
                let pull = swipe.pull
                let progress = swipe.progress
                let armed = swipe.armed
                content
                    .offset(x: pull)
                    .background(alignment: .leading) {
                        if progress > 0 {
                            let size = Theme.zoomed(SwipeToReplyLook.arrowFrame, for: zoom)
                            Image(systemName: "arrowshape.turn.up.left")
                                .zoomedFont(size: SwipeToReplyLook.arrowSize, weight: .semibold)
                                .foregroundStyle(armed ? Theme.ink : Theme.secondaryInk)
                                .zoomedFrame(width: SwipeToReplyLook.arrowFrame, height: SwipeToReplyLook.arrowFrame)
                                .scaleEffect(0.6 + 0.4 * progress)
                                .opacity(progress)
                                .offset(x: (reduceMotion ? 0 : pull) / 2 - size / 2)
                                .accessibilityHidden(true)
                        }
                    }
            } else {
                content
            }
        }
    }

    /// The row's rectangle in the window, for the swipe to hit-test.
    private struct ReplyHit: NSViewRepresentable {
        let id: Int
        let swipe: ReplySwipe
        let reply: () -> Void

        func makeNSView(context: Context) -> HitView {
            let view = HitView()
            view.id = id
            view.swipe = swipe
            view.reply = reply
            return view
        }

        func updateNSView(_ view: HitView, context: Context) {
            if view.id != id { view.swipe?.remove(view.id) }
            view.id = id
            view.swipe = swipe
            view.reply = reply
            view.report()
        }

        static func dismantleNSView(_ view: HitView, coordinator: ()) {
            view.swipe?.remove(view.id)
        }

        final class HitView: NSView {
            var id = 0
            weak var swipe: ReplySwipe?
            var reply: () -> Void = {}

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            override func layout() {
                super.layout()
                report()
            }

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                report()
            }

            func report() {
                guard window != nil else { return }
                swipe?.place(id, frame: convert(bounds, to: nil), reply: reply)
            }
        }
    }
#endif
