import HermesKit
import SwiftUI

extension EnvironmentValues {
    /// Opens the Bot's page or the room's details: an iPhone conversation flicked left does.
    @Entry var showConversationDetails: (() -> Void)?
}

/// How far the conversation is pulled left to show the times: by a finger on iPhone, by two on a
/// Mac's trackpad (`TimeSwipe`).
@MainActor @Observable
final class TimeReveal {
    var offset: CGFloat = 0
    /// How far the pull goes before it resists (iPhone) or stops (Mac): room for a time.
    var width: CGFloat = 64
    /// Mac: the times are built, from a swipe's start until its spring back has ended. Rows read
    /// this, which changes twice a swipe, and only the times and your bubbles read `offset`.
    var isOpen = false
    #if DEBUG
        /// Tests: where each time is laid out, by the message's date.
        @ObservationIgnored var probe: ((Date, CGRect) -> Void)?
        /// Tests: how many times were worded (`StripTime`), and faded with a step of the swipe.
        @ObservationIgnored private(set) var built = 0
        @ObservationIgnored private(set) var faded = 0
    #endif

    func countBuilt() {
        #if DEBUG
            built += 1
        #endif
    }

    func countFaded() {
        #if DEBUG
            faded += 1
        #endif
    }
}

#if os(iOS)
    import UIKit

    // iPhone's sideways swipes in a conversation, as in Grok's app: a message pulled right is
    // replied to; the conversation pulled left shows when each message was sent, and flicked left
    // opens the Bot's page or the room's details.

    /// Moves the conversation with the pull. Its own view, so only it and the times follow each
    /// step of the swipe, not every message.
    struct RevealShift: ViewModifier {
        let reveal: TimeReveal

        func body(content: Content) -> some View {
            content.offset(x: -reveal.offset)
        }
    }

    /// A message's time, just past the conversation's right edge, which the pull brings into view.
    struct RevealedTime: View {
        let date: Date
        @Environment(TimeReveal.self) private var reveal: TimeReveal?

        var body: some View {
            if let reveal {
                Text(DateLabels.time(of: date))
                    .scaledFont(size: 11.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .monospacedDigit()
                    .fixedSize()
                    // On a wide iPad the margin is on screen, so the time fades in rather than
                    // waiting there.
                    .opacity(min(1, reveal.offset / max(reveal.width, 1)))
                    // A box with no width at the row's edge, which the time runs out of to the
                    // right: past the margin, off screen until the pull.
                    .frame(width: 0, alignment: .leading)
                    .offset(x: ThreadPane.contentMargin)
                    // The menu says when a message was sent; VoiceOver can't pull.
                    .accessibilityHidden(true)
                    .allowsHitTesting(false)
            }
        }
    }

    /// A pull past `limit` goes on at a quarter of the finger's pace.
    func resisted(_ distance: CGFloat, limit: CGFloat) -> CGFloat {
        guard distance > limit else { return max(0, distance) }
        return limit + (distance - limit) / 4
    }

    /// A pan that starts only sideways, in one direction. A UIKit recognizer, because a SwiftUI
    /// drag inside a scroll view either stops it scrolling or runs alongside it; this one makes the
    /// scrolling wait only until it's clear the finger is going sideways.
    struct SidewaysPan: UIGestureRecognizerRepresentable {
        typealias Direction = PhoneSwipe.Direction

        let direction: Direction
        /// The finger's sideways distance, negative to the left.
        var changed: (CGFloat) -> Void
        /// Its distance and speed as it lifts; both zero if the swipe was cancelled.
        var ended: (_ translation: CGFloat, _ velocity: CGFloat) -> Void

        func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

        func makeUIGestureRecognizer(context: Context) -> Recognizer {
            let pan = Recognizer()
            pan.delegate = context.coordinator
            pan.maximumNumberOfTouches = 1
            context.coordinator.direction = direction
            return pan
        }

        func updateUIGestureRecognizer(_ recognizer: Recognizer, context: Context) {
            context.coordinator.direction = direction
        }

        func handleUIGestureRecognizerAction(_ recognizer: Recognizer, context: Context) {
            switch recognizer.state {
            case .began, .changed:
                changed(recognizer.translation(in: recognizer.view).x)
            case .ended:
                ended(recognizer.translation(in: recognizer.view).x, recognizer.velocity(in: recognizer.view).x)
            case .cancelled, .failed:
                ended(0, 0)
            default:
                break
            }
        }

        /// Its own class, so two of them never wait on each other.
        final class Recognizer: UIPanGestureRecognizer {}

        final class Coordinator: NSObject, UIGestureRecognizerDelegate {
            var direction = Direction.right
            /// The innermost view under the finger that scrolls sideways itself: a wide table or
            /// code block. Asked when the swipe would begin, as it may have moved since.
            private weak var scroller: UIScrollView?

            func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
                var view = touch.view
                scroller = nil
                while let current = view {
                    if let scroll = current as? UIScrollView, scroll.contentSize.width > scroll.bounds.width + 1 {
                        scroller = scroll
                        break
                    }
                    view = current.superview
                }
                return true
            }

            func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
                guard let pan = recognizer as? UIPanGestureRecognizer else { return false }
                let velocity = pan.velocity(in: pan.view)
                let takes = scroller.map {
                    PhoneSwipe.scrollerTakes(
                        direction, contentWidth: $0.contentSize.width, width: $0.bounds.width,
                        offset: $0.contentOffset.x, leadingInset: $0.adjustedContentInset.left)
                }
                let outcome = PhoneSwipe.outcome(
                    velocity: velocity, direction: direction, scrollerTakes: takes ?? false)
                return outcome == .begins
            }

            func gestureRecognizer(
                _ recognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer
            ) -> Bool {
                PhoneSwipe.waits(
                    otherIsPan: other is UIPanGestureRecognizer,
                    otherIsScreenEdge: other is UIScreenEdgePanGestureRecognizer,
                    otherIsSideways: other is Recognizer)
            }
        }
    }

    /// A message pulled right far enough is replied to: an arrow shows behind it, and a tap of the
    /// haptics says letting go will reply.
    struct SwipeToReply: ViewModifier {
        let reply: () -> Void
        @State private var pull: CGFloat = 0
        @State private var armed = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        static let reach: CGFloat = 56

        func body(content: Content) -> some View {
            content
                .offset(x: pull)
                // The row's whole width, not only the bubble's ink: beside a short bubble a swipe
                // did nothing.
                .background { Color.clear.contentShape(Rectangle()) }
                // Behind the message, where it started: the message slides off it. Only while
                // pulled, so VoiceOver doesn't find it; Reply is among the message's actions.
                .background(alignment: .leading) {
                    if pull > 0 {
                        let progress = min(1, pull / Self.reach)
                        Image(systemName: "arrowshape.turn.up.left")
                            .zoomedFont(size: 15, weight: .semibold)
                            .foregroundStyle(armed ? Theme.ink : Theme.secondaryInk)
                            .zoomedFrame(width: 32, height: 32)
                            .scaleEffect(0.6 + 0.4 * progress)
                            .opacity(progress)
                            .offset(x: pull / 2 - 16)
                            .accessibilityHidden(true)
                    }
                }
                .gesture(
                    SidewaysPan(direction: .right) { x in
                        armed = x >= Self.reach
                        pull = resisted(x, limit: Self.reach)
                    } ended: { x, _ in
                        if x >= Self.reach { reply() }
                        armed = false
                        withAnimation(reduceMotion ? .easeOut(duration: 0.15) : .spring(duration: 0.3, bounce: 0.2)) {
                            pull = 0
                        }
                    }
                )
                .sensoryFeedback(.impact(weight: .medium), trigger: armed) { _, armed in armed }
        }
    }

    /// Swipe to reply on the messages that can be replied to, in a conversation that replies.
    struct SwipeToReplyIfAble: ViewModifier {
        let item: TranscriptItem
        let actions: MessageActions?

        func body(content: Content) -> some View {
            if let actions, item.swipesToReplyOnPhone {
                content.modifier(SwipeToReply { actions.reply(item) })
            } else {
                content
            }
        }
    }
#endif
