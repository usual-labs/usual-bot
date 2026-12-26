#if os(macOS)
    import AppKit
    import SwiftUI

    /// A conversation's scroll view on the Mac: AppKit's own, around the messages' SwiftUI views.
    ///
    /// SwiftUI's `ScrollView` moves its content from the main thread, between whatever else the
    /// window is doing, and scrolling a chat showed every other frame late. AppKit moves this
    /// one from its scrolling thread, which keeps time while the main thread is busy. What keeps
    /// it there (the known issues have the measurements):
    /// - The messages' hosting view sits inside a plain document view. As the document itself, a
    ///   hosting view scrolls from the main thread.
    /// - The hosting view takes no safe area, which it otherwise works out on every frame.
    /// - The whole conversation counts as drawn (`TranscriptDocument`).
    /// - The window leaves the pointer's cursor alone while a scroll runs.
    /// - Nothing inside asks SwiftUI what's under the pointer: no `help`, no `onHover` (`tip`,
    ///   `onPointer`), and the knob is AppKit's too (`TranscriptKnob`). Each of those made every
    ///   frame of a scroll check every message.
    /// - AppKit goes through every view inside on every frame, so a message keeps to as few
    ///   AppKit views as it can.
    struct TranscriptScroller<Content: View>: NSViewRepresentable {
        let link: TranscriptScrollLink
        /// The times a two-finger swipe shows (`TimeSwipe`), and how far it slides your bubbles.
        let reveal: TimeReveal
        let revealWidth: CGFloat
        /// The row a swipe to the right replies to (`ReplySwipe`).
        let replySwipe: ReplySwipe
        let replyReach: CGFloat
        /// The bars the conversation scrolls under: the header above, the message box below.
        let insets: EdgeInsets
        /// The header's fade, and where the bars over the conversation end, in the chat's pane
        /// (`ConversationOpening.margin`).
        var fade: HeaderFade?
        var barsEnd: CGFloat = 0
        /// Every move and resize. Called in the same pass as the change, so a move it makes in
        /// answer (`link.scroll`) lands in the frame that needed it.
        let changed: (ConversationViewport) -> Void
        let scrollingByHand: (Bool) -> Void
        /// The message a search jumped to was laid out, so `link.show(item:)` can reach it.
        let marked: () -> Void
        /// A click on the conversation.
        let clicked: () -> Void
        /// A kept chat shown again (`TranscriptScrollView.shownAgain`).
        var shownAgain: () -> Void = {}
        /// A kept chat put out of sight (`TranscriptScrollView.hiddenOutOfSight`).
        var hiddenOutOfSight: () -> Void = {}
        /// Moved by the keys or VoiceOver (`TranscriptScrollView.movedByOthers`).
        var movedByOthers: () -> Void = {}
        /// End or ⌘↓ (`TranscriptScrollView.toNewest`).
        var toNewest: () -> Void = {}
        @ViewBuilder let content: Content
        /// The conversation's environment, for the messages' own hosting view
        /// (`handsOnEnvironment`).
        @Environment(\.handedOn) private var handedOn

        func makeCoordinator() -> Coordinator { Coordinator() }

        func makeNSView(context: Context) -> TranscriptScrollView {
            let view = TranscriptScrollView()
            let host = NSHostingView(rootView: root(for: view, context))
            // Sized here (`contentHeight`): its own sizes are for no width in particular, and
            // working them out measures every message several ways.
            host.sizingOptions = []
            host.safeAreaRegions = []
            view.hold(host)
            view.anchor = link.anchor
            view.zoomStage = link.zoomStage
            // A layout that held the opening's row may change nothing the scroll view hears of.
            link.anchor.onLanding { [weak view] in
                let scrollView = view
                Task { @MainActor in scrollView?.report(always: true) }
            }
            context.coordinator.host = host
            view.times.cap = revealWidth
            view.times.reveal = reveal
            view.times.replySwipe = replySwipe
            replySwipe.reach = replyReach
            link.view = view
            return view
        }

        func updateNSView(_ view: TranscriptScrollView, context: Context) {
            view.changed = changed
            view.scrollingByHand = scrollingByHand
            view.marked = marked
            view.clicked = clicked
            view.shownAgain = shownAgain
            view.hiddenOutOfSight = hiddenOutOfSight
            view.movedByOthers = movedByOthers
            view.toNewest = toNewest
            view.times.cap = revealWidth
            view.times.replySwipe = replySwipe
            replySwipe.reach = replyReach
            view.times.covered = context.environment.viewerCoversWindow
            context.coordinator.host?.rootView = root(for: view, context)
            view.follow(context.environment.conversationSight)
            view.fade = fade
            view.barsEnd = barsEnd
            view.setInsets(top: insets.top, bottom: insets.bottom)
        }

        /// Whatever it's offered: its own fitting size would measure the conversation.
        func sizeThatFits(_ proposal: ProposedViewSize, nsView: TranscriptScrollView, context: Context) -> CGSize? {
            proposal.replacingUnspecifiedDimensions()
        }

        static func dismantleNSView(_ view: TranscriptScrollView, coordinator: Coordinator) {
            view.close()
        }

        private func root(for view: TranscriptScrollView, _ context: Context) -> Root {
            Root(
                content: content, environment: handedOn ?? context.environment, pointer: view.pointer,
                inSight: view.inSight
            ) { [weak view] in view?.measured($0) }
        }

        final class Coordinator {
            var host: NSHostingView<Root>?
        }

        /// The messages as the hosting view shows them. A hosting view starts a new environment,
        /// so the conversation's own is handed on.
        struct Root: View {
            let content: Content
            let environment: EnvironmentValues
            let pointer: ConversationPointer
            let inSight: ConversationInSight
            let measured: (CGFloat) -> Void

            var body: some View {
                // At the hosting view's top even while taller than it: it takes a new height a
                // pass after the rows, and centred in between they were put half the growth
                // higher, a jump the arrival spring drew there and back.
                TakesOfferedSize {
                    content
                        // As tall as the messages are at this width, whatever height the hosting view
                        // has now: offered that height, text truncates to fit it.
                        .fixedSize(horizontal: false, vertical: true)
                        .onGeometryChange(for: CGFloat.self, of: \.size.height) { measured($0) }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                }
                .coordinateSpace(.named(ConversationPointer.space))
                .environment(\.conversationPointer, pointer)
                .environment(\.conversationInSight, inSight)
                .environment(\.self, environment)
            }
        }
    }

    extension EnvironmentValues {
        /// The whole environment as one of its own values (`handsOnEnvironment`).
        @Entry var handedOn: EnvironmentValues? = nil
    }

    extension View {
        /// Puts the environment here into itself as one value, for a view below that hands all of
        /// it to another hosting view (`TranscriptScroller`). Read as one value, it's new whenever
        /// anything in the environment is.
        ///
        /// `@Environment(\.self)` isn't: SwiftUI gives a view a new copy only when a value the
        /// view read from the last one changes, and the views that read this one are in the other
        /// hosting view, where SwiftUI doesn't count their reading. That copy kept up with some
        /// changes and not others. VoiceOver turned on after a chat was built found no messages in
        /// it: SwiftUI makes no accessibility elements where the environment says no assistive
        /// technology is on.
        func handsOnEnvironment() -> some View {
            transformEnvironment(\.self) { $0.handedOn = $0 }
        }
    }

    /// Marks the message a search jumped to, so the scroll view can bring it to the middle. It
    /// tells the scroll view when it's laid out: the message may not have been on the page shown
    /// when the jump came.
    struct JumpMarker: NSViewRepresentable {
        let item: Int

        func makeNSView(context: Context) -> MarkerView { MarkerView() }

        func updateNSView(_ view: MarkerView, context: Context) {
            view.item = item
        }

        final class MarkerView: NSView {
            var item = -1

            override func hitTest(_ point: NSPoint) -> NSView? { nil }

            override func viewDidMoveToWindow() {
                super.viewDidMoveToWindow()
                tell()
            }

            override func setFrameSize(_ newSize: NSSize) {
                super.setFrameSize(newSize)
                tell()
            }

            private func tell() {
                guard window != nil else { return }
                var view = superview
                while let next = view, !(next is TranscriptScrollView) { view = next.superview }
                (view as? TranscriptScrollView)?.mark(self)
            }
        }
    }
#endif
