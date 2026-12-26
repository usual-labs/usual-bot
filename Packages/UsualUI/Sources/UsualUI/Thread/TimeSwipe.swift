import CoreGraphics

/// What a two-finger swipe over a Mac conversation is, decided from the trackpad's scroll events
/// as they come (`TimeSwipe`). One that starts sideways (at least `ratio` times the vertical over
/// its first `decideAfter` points) and to the left shows each message's time, following the
/// fingers up to `cap`, until they lift. To the right over a message that can be replied to, that
/// row follows the fingers (`ReplySwipe`). Anything else is the conversation's, or the sideways
/// content's under the fingers: once decided, a swipe stays what it is.
struct SidewaysSwipe: Equatable {
    static let ratio: CGFloat = 1.5
    /// How far the fingers go, both ways together, before the swipe is decided: a single event's
    /// few points say little about which way a hand is going.
    static let decideAfter: CGFloat = 4

    enum Phase: Equatable {
        /// No swipe begun here; or the last one scrolled.
        case idle
        /// Begun, and too short to tell yet.
        case deciding
        /// The conversation's (or the sideways content's), to its end.
        case scrolling
        case revealing
        /// This row follows a swipe to the right, to reply.
        case replying
        /// The fingers lifted from a reveal or a reply: its coasting is swallowed too.
        case released
    }

    /// What to do with the event just given.
    enum Outcome: Equatable {
        /// Kept until the swipe is decided.
        case hold
        /// AppKit's, after any events held.
        case pass
        /// Shows the times, the bubbles this far to the left.
        case reveal(CGFloat)
        /// This row this far to the right, rubber-banded past the threshold.
        case reply(CGFloat)
        /// Back to no times.
        case release
        /// The fingers lifted from a reply: commit if past the threshold, then spring back.
        case finishReply
        /// Part of a reveal or a reply: taken and dropped.
        case swallow
    }

    /// A zoom can change it mid-swipe (`TimeSwipe.cap`).
    var cap: CGFloat
    /// How far a reply swipe goes before it resists: the iPhone's reach, zoomed.
    var reach: CGFloat = SwipeToReplyLook.reach
    private(set) var phase = Phase.idle
    /// The fingers' travel since the start, negative to the left and up.
    private var x: CGFloat = 0
    private var y: CGFloat = 0
    /// Whether what's under the fingers scrolls sideways for a swipe to the left: a code block,
    /// a table or its card, sources or attachments with more to show that way.
    private var contentTakesLeft = false
    /// The same, for a swipe to the right: room towards the leading edge.
    private var contentTakesRight = false
    /// A message that can be replied to is under the fingers.
    private var canReply = false

    init(cap: CGFloat) { self.cap = cap }

    /// The fingers moved on the trackpad and a swipe began.
    mutating func began(contentTakesLeft: Bool, contentTakesRight: Bool = false, canReply: Bool = false) {
        phase = .deciding
        x = 0
        y = 0
        self.contentTakesLeft = contentTakesLeft
        self.contentTakesRight = contentTakesRight
        self.canReply = canReply
    }

    /// The fingers moved this far, in points, negative to the left and up.
    mutating func moved(x dx: CGFloat, y dy: CGFloat) -> Outcome {
        switch phase {
        case .idle, .scrolling, .released:
            return .pass
        case .revealing:
            x += dx
            return .reveal(distance)
        case .replying:
            x += dx
            return .reply(replyDistance)
        case .deciding:
            x += dx
            y += dy
            guard abs(x) + abs(y) >= Self.decideAfter else { return .hold }
            if abs(x) >= Self.ratio * abs(y), x < 0, !contentTakesLeft {
                phase = .revealing
                return .reveal(distance)
            }
            if abs(x) >= Self.ratio * abs(y), x > 0, canReply, !contentTakesRight {
                phase = .replying
                return .reply(replyDistance)
            }
            phase = .scrolling
            return .pass
        }
    }

    /// The fingers lifted, or the system took the swipe.
    mutating func ended() -> Outcome {
        switch phase {
        case .revealing:
            phase = .released
            return .release
        case .replying:
            phase = .released
            return .finishReply
        case .deciding:
            // Too short to be anything but the conversation's.
            phase = .scrolling
            return .pass
        case .idle, .scrolling, .released:
            return .pass
        }
    }

    /// The conversation coasting after the fingers lifted.
    func coasting() -> Outcome { phase == .released ? .swallow : .pass }

    /// Stops wherever it was, as the chat goes out of sight.
    mutating func cancel() -> Outcome {
        let was = phase
        phase = .idle
        if was == .revealing { return .release }
        if was == .replying { return .finishReply }
        return .pass
    }

    /// How far the bubbles move: with the fingers, to the left only, no further than the cap.
    var distance: CGFloat { min(max(-x, 0), cap) }

    /// How far this row moves: with the fingers, to the right only, then a quarter pace past the reach.
    var replyDistance: CGFloat { SwipeToReplyLook.resisted(max(x, 0), limit: reach) }

    /// Whether the fingers have gone far enough that lifting replies.
    var replyPastReach: Bool { x >= reach }
}

#if os(macOS)
    import AppKit
    import SwiftUI

    extension EnvironmentValues {
        /// The picture or table viewer is over the window, and takes its scrolling.
        @Entry var viewerCoversWindow = false
    }

    /// The scroll view under a Mac conversation (`TranscriptScrollView`), with the swipe for the
    /// times in front of AppKit's scrolling. Its own class, so the swipe's hooks sit apart from the
    /// conversation's scrolling: the subclass's wheel goes first (`TranscriptWheel`), and only a
    /// trackpad's or a Magic Mouse's phased events, which the wheel leaves alone, get here.
    class TimeSwipeScrollView: NSScrollView {
        /// A trackpad's two-finger swipe: left shows the times, right over a message replies.
        private(set) lazy var times = TimeSwipe(view: self)

        override func scrollWheel(with event: NSEvent) {
            if !times.take(event, passOn: { appKit($0) }) { appKit(event) }
        }

        private func appKit(_ event: NSEvent) {
            #if DEBUG
                times.handedOn?(event)
            #endif
            super.scrollWheel(with: event)
        }

        /// A chat kept out of sight (`TranscriptScrollView.shown`) keeps no times open.
        override var isHidden: Bool {
            didSet { if isHidden { times.cancel() } }
        }

        override func viewWillMove(toWindow newWindow: NSWindow?) {
            if newWindow !== window { times.cancel() }
            super.viewWillMove(toWindow: newWindow)
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            times.watch(window)
        }
    }

    /// Mac: a two-finger swipe to the left over the conversation slides your bubbles left and shows
    /// each message's time at the column's right edge, while the fingers are down. A trackpad's
    /// scroll events reach the conversation's scroll view (`TranscriptScrollView`) before AppKit
    /// scrolls with them; those of a swipe still being decided are held, and handed on as they
    /// were once it's the conversation's.
    @MainActor final class TimeSwipe: NSObject {
        private weak var view: NSView?
        private var swipe = SidewaysSwipe(cap: 64)
        private var held: [NSEvent] = []
        /// Held events put back in the queue for AppKit (`act`). Those AppKit's tracking doesn't
        /// take come back here, and go straight on: decided once, never again.
        private var replayed: [NSEvent] = []
        #if DEBUG
            /// Each event as it reaches AppKit through this view, and AppKit's live scroll, for tests.
            var handedOn: ((NSEvent) -> Void)?
            var liveScroll: ((Bool) -> Void)?
        #endif
        /// Which spring back is running, so an older one ending doesn't close a newer reveal.
        private var springs = 0
        private var resignObserver: NSObjectProtocol?
        /// AppKit is scrolling the conversation with a gesture of its own, from the fingers' first
        /// move to the end of its coasting: AppKit's own word for it, the live scroll it announces
        /// (`NSScrollView.willStartLiveScrollNotification` to `didEndLiveScrollNotification`).
        /// Whichever way its events came, through `take` or AppKit's own tracking, AppKit says.
        private(set) var appKitScrolling = false {
            didSet {
                #if DEBUG
                    liveScroll?(appKitScrolling)
                #endif
            }
        }
        var reveal: TimeReveal? {
            didSet {
                // The cap may have come first, at a zoom: the reveal is as wide as it.
                reveal?.width = cap
                if forced { open() }
            }
        }
        /// Mac: the row a swipe to the right follows, and the reply it sets on lift.
        var replySwipe: ReplySwipe? {
            didSet { replySwipe?.reach = swipe.reach }
        }
        /// How far the bubbles go: the reveal's width, with the window's zoom.
        var cap: CGFloat = 64 {
            didSet {
                guard cap != oldValue else { return }
                reveal?.width = cap
                // A zoom while the fingers hold the times open: the new zoom's room, at once.
                swipe.cap = cap
                if swipe.phase == .revealing { show(swipe.distance) }
                if forced { open() }
            }
        }
        /// Debug: open from the start and never closed (`-demo-times`), for screenshots.
        var forced = false

        init(view: NSView) {
            self.view = view
            super.init()
            #if DEBUG
                forced = ProcessInfo.processInfo.arguments.contains("-demo-times")
            #endif
            let center = NotificationCenter.default
            center.addObserver(
                self, selector: #selector(liveScrollStarted), name: NSScrollView.willStartLiveScrollNotification,
                object: view)
            center.addObserver(
                self, selector: #selector(liveScrollEnded), name: NSScrollView.didEndLiveScrollNotification,
                object: view)
        }

        @objc private func liveScrollStarted() { appKitScrolling = true }
        @objc private func liveScrollEnded() { appKitScrolling = false }

        /// Something over the whole window, the picture or table viewer, takes its scrolling, so
        /// a swipe's end would never come: no times, nothing held, as when the window resigns.
        var covered = false {
            didSet { if covered { cancel() } }
        }

        /// A window that stops being key may not hear a swipe's end: its times go.
        func watch(_ window: NSWindow?) {
            if let resignObserver { NotificationCenter.default.removeObserver(resignObserver) }
            resignObserver = window.map {
                NotificationCenter.default.addObserver(
                    forName: NSWindow.didResignKeyNotification, object: $0, queue: nil
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.cancel() }
                }
            }
        }

        /// A scroll event on its way to the conversation. `true` when the swipe took it, or handed
        /// it on with those held before it (`passOn`, and the event queue).
        func take(_ event: NSEvent, passOn: (NSEvent) -> Void) -> Bool {
            // A mouse's wheel has no phases, and is the conversation's.
            guard reveal != nil || replySwipe != nil, event.type == .scrollWheel, event.hasPreciseScrollingDeltas
            else { return false }
            // The queue hands back a copy: the same event by its time and what it says.
            if let index = replayed.firstIndex(where: { Self.same($0, event) }) {
                replayed.removeFirst(index + 1)
                return false
            }
            if !event.momentumPhase.isEmpty { return act(swipe.coasting(), event, passOn) }
            let phase = event.phase
            guard !phase.isEmpty else { return false }
            // AppKit tracks a gesture from its first event, `mayBegin` (fingers resting), and takes
            // the rest from the event queue itself: none would come here. So that's held with the
            // rest until the swipe is decided; but fingers resting on a conversation AppKit is
            // still coasting stop it, and that's AppKit's at once.
            if phase.contains(.mayBegin) {
                guard !appKitScrolling else { return false }
                start(event)
                held = [event]
                return true
            }
            if phase.contains(.began), !(swipe.phase == .deciding && held.first?.phase == .mayBegin) {
                start(event)
            }
            if phase.contains(.ended) || phase.contains(.cancelled) { return act(swipe.ended(), event, passOn) }
            // Which way the fingers went: the deltas are the content's, which natural scrolling turns.
            let turn: CGFloat = event.isDirectionInvertedFromDevice ? 1 : -1
            return act(swipe.moved(x: event.scrollingDeltaX * turn, y: event.scrollingDeltaY * turn), event, passOn)
        }

        private static func same(_ one: NSEvent, _ other: NSEvent) -> Bool {
            one.timestamp == other.timestamp && one.phase == other.phase && one.momentumPhase == other.momentumPhase
                && one.scrollingDeltaX == other.scrollingDeltaX && one.scrollingDeltaY == other.scrollingDeltaY
        }

        /// A new gesture: the last one's times go, if its end was lost.
        private func start(_ event: NSEvent) {
            if reveal?.isOpen == true, !forced { close(animated: false) }
            held = []
            replayed = []
            swipe = SidewaysSwipe(cap: cap)
            swipe.reach = replySwipe?.reach ?? SwipeToReplyLook.reach
            let target = replyTarget(event)
            swipe.began(
                contentTakesLeft: contentTakesLeft(event), contentTakesRight: contentTakesRight(event),
                canReply: target != nil)
            if let target { replySwipe?.begin(target) }
        }

        /// The chat went out of sight, or its window lost the swipe: no times, and nothing held.
        func cancel() {
            held = []
            replayed = []
            // AppKit's end of a live scroll can go missing then (`TranscriptScrollView` ends its
            // own here too); kept, resting fingers would be AppKit's until the next scroll ends.
            appKitScrolling = false
            let cancelled = swipe.cancel()
            if cancelled == .release || reveal?.isOpen == true, !forced { close(animated: false) }
            if cancelled == .finishReply || replySwipe?.itemID != nil { replySwipe?.cancel() }
        }

        private func act(_ outcome: SidewaysSwipe.Outcome, _ event: NSEvent, _ passOn: (NSEvent) -> Void) -> Bool {
            switch outcome {
            case .hold:
                held.append(event)
                return true
            case .pass:
                if replySwipe?.itemID != nil { replySwipe?.cancel() }
                guard let first = held.first else { return false }
                // AppKit tracks a gesture from its first event and takes the rest from the event
                // queue itself, in a loop that ends with the gesture: handed on one by one, the
                // later ones would reach it after the end. So they go back to the front of the
                // queue, this one last, and the first is handed on.
                replayed = Array(held.dropFirst()) + [event]
                for later in replayed.reversed() { NSApplication.shared.postEvent(later, atStart: true) }
                held = []
                passOn(first)
                return true
            case .reveal(let distance):
                held = []
                show(distance)
                return true
            case .reply(let distance):
                held = []
                replySwipe?.show(distance, pastReach: swipe.replyPastReach)
                return true
            case .release:
                close(animated: true)
                return true
            case .finishReply:
                replySwipe?.finish(commit: swipe.replyPastReach)
                return true
            case .swallow:
                return true
            }
        }

        #if DEBUG
            /// Tests: Reduce Motion as given, not as this Mac has it (CI's runners have it on).
            nonisolated(unsafe) static var reduceMotionForTests: Bool?
        #endif

        private static var reduceMotion: Bool {
            #if DEBUG
                if let reduceMotionForTests { return reduceMotionForTests }
            #endif
            return NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        }

        private func show(_ distance: CGFloat) {
            guard let reveal, !forced else { return }
            springs += 1
            if !reveal.isOpen { reveal.isOpen = true }
            // With Reduce Motion nothing follows the fingers: the times fade in (`RevealSlide`).
            guard Self.reduceMotion else {
                reveal.offset = distance
                return
            }
            let target = distance > 0 ? cap : 0
            if reveal.offset != target { withAnimation(.easeOut(duration: 0.15)) { reveal.offset = target } }
        }

        private func close(animated: Bool) {
            guard let reveal, !forced else { return }
            springs += 1
            let spring = springs
            guard animated, reveal.offset > 0 else {
                reveal.offset = 0
                reveal.isOpen = false
                return
            }
            // With Reduce Motion the bubbles' slide has no animation (`RevealSlide`), and the close's
            // completion never came: the times stayed open and the hover bar hidden. They close in
            // the same fade instead, and the times leave with it.
            if Self.reduceMotion {
                withAnimation(.easeOut(duration: 0.15)) {
                    reveal.offset = 0
                    reveal.isOpen = false
                }
                return
            }
            withAnimation(.spring(duration: 0.3, bounce: 0.15)) {
                reveal.offset = 0
            } completion: { [weak self] in
                guard let self, self.springs == spring else { return }
                self.reveal?.isOpen = false
            }
        }

        private func open() {
            guard let reveal else { return }
            reveal.width = cap
            reveal.offset = cap
            reveal.isOpen = true
        }

        /// Whether a view under the pointer scrolls sideways itself, with more to show the way a
        /// swipe to the left would move it.
        private func contentTakesLeft(_ event: NSEvent) -> Bool {
            contentTakes(event, towardsRightEnd: event.isDirectionInvertedFromDevice)
        }

        /// A swipe to the right: the table or code keeps it until it is at its leading edge.
        private func contentTakesRight(_ event: NSEvent) -> Bool {
            contentTakes(event, towardsRightEnd: !event.isDirectionInvertedFromDevice)
        }

        private func contentTakes(_ event: NSEvent, towardsRightEnd: Bool) -> Bool {
            guard let view, let superview = view.superview else { return false }
            var current = view.hitTest(superview.convert(event.locationInWindow, from: nil))
            // A swipe to the left moves the content left, towards its right end, with natural
            // scrolling; right, towards its left end, without.
            while let found = current, found !== view {
                if let scroll = found as? NSScrollView, let document = scroll.documentView,
                    Self.hasRoom(document: document.bounds.width, shown: scroll.documentVisibleRect, towardsRightEnd)
                {
                    return true
                }
                current = found.superview
            }
            return false
        }

        /// The replyable message under the pointer, if any.
        private func replyTarget(_ event: NSEvent) -> Int? {
            guard let view, let replySwipe else { return nil }
            let point = view.convert(event.locationInWindow, from: nil)
            return replySwipe.message(at: point, in: view)
        }

        static func hasRoom(document width: CGFloat, shown: CGRect, _ towardsRightEnd: Bool) -> Bool {
            towardsRightEnd ? shown.maxX < width - 1 : shown.minX > 1
        }
    }

    /// Mac: your bubble, slid left as the times show. Only it and the times read the reveal's
    /// offset, so a swipe's frames run nothing else.
    struct RevealSlide: ViewModifier {
        /// Your own messages move; the Bot's and a room member's stay where they are.
        let moves: Bool
        @Environment(TimeReveal.self) private var reveal: TimeReveal?
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        /// The Mac's setting, or the tests' (`TimeSwipe.reduceMotionForTests`), as the swipe reads it.
        private var reducesMotion: Bool {
            #if DEBUG
                if let given = TimeSwipe.reduceMotionForTests { return given }
            #endif
            return reduceMotion
        }

        func body(content: Content) -> some View {
            if moves, let reveal {
                content
                    .offset(x: -reveal.offset)
                    // With Reduce Motion the bubbles make way at once; the times fade.
                    .transaction { if reducesMotion { $0.animation = nil } }
            } else {
                content
            }
        }
    }

    /// Mac: a message's time at the column's right edge, level with its first line, made only
    /// while a swipe shows the times.
    struct StripTime: View {
        let date: Date
        @Environment(TimeReveal.self) private var reveal: TimeReveal?

        var body: some View {
            // Runs as the times open and close; only `Fade` follows the swipe, so the time is
            // worded once an opening.
            if let reveal, reveal.isOpen {
                let _ = reveal.countBuilt()
                Text(DateLabels.time(of: date))
                    .scaledFont(size: 11.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .monospacedDigit()
                    .fixedSize()
                    .modifier(Fade(reveal: reveal))
                    // The hover bar has the time for VoiceOver and the pointer; a swipe is for a look.
                    .accessibilityHidden(true)
                    .allowsHitTesting(false)
                    #if DEBUG
                        .background {
                            if let probe = reveal.probe {
                                Color.clear.onGeometryChange(for: CGRect.self) {
                                    $0.frame(in: .named(ConversationPointer.space))
                                } action: {
                                    probe(date, $0)
                                }
                            }
                        }
                    #endif
            }
        }
    }

    /// The times' opacity, with the swipe.
    private struct Fade: ViewModifier {
        let reveal: TimeReveal

        func body(content: Content) -> some View {
            let _ = reveal.countFaded()
            content.opacity(min(1, reveal.offset / max(reveal.width, 1)))
        }
    }

    /// Mac: what the times would overlap, such as the hover bar, isn't shown while they are.
    struct HiddenWhileRevealed<Content: View>: View {
        @ViewBuilder let content: Content
        @Environment(TimeReveal.self) private var reveal: TimeReveal?

        var body: some View {
            if reveal?.isOpen != true { content }
        }
    }
#endif
