import SwiftUI

extension View {
    /// The app's thin, quiet scroller on any scroll view in this view (a form, a list, a
    /// `ScrollView`), in place of the system's wide one. Nothing on iPhone, whose scroll
    /// indicators are already thin.
    func thinScroller() -> some View {
        #if os(macOS)
            modifier(ThinScroller())
        #else
            self
        #endif
    }
}

#if os(macOS)
    /// For a scroll view nothing else drives: its own position, for the knob to read and move.
    private struct ThinScroller: ViewModifier {
        @State private var position = ScrollPosition()

        func body(content: Content) -> some View {
            content.scrollPosition($position).scrollKnob($position)
        }
    }

    extension View {
        /// Our own thin knob in place of the system's scroller, on a scroll view that `position`
        /// drives: the conversation and the sidebar. `dragging` hears when a drag by hand starts
        /// and ends.
        func scrollKnob(
            _ position: Binding<ScrollPosition>, hidden: Bool = false, dragging: @escaping (Bool) -> Void = { _ in }
        ) -> some View {
            modifier(ScrollKnobModifier(position: position, hidden: hidden, dragging: dragging))
        }
    }

    private struct ScrollKnobModifier: ViewModifier {
        @Binding var position: ScrollPosition
        let hidden: Bool
        let dragging: (Bool) -> Void
        @State private var knob = ScrollKnobModel()
        /// The newest geometry, kept quietly while the conversation is out of sight: telling the
        /// knob updates the whole window there and then, and a switch moves every kept chat's.
        @State private var latest = Unobserved(ScrollKnobGeometry())
        @Environment(\.conversationSight) private var sight
        private var shown: Bool { sight.isShown }

        func body(content: Content) -> some View {
            content
                // `.never`: `.hidden` still shows the system's scroller when a mouse is connected.
                .scrollIndicators(.never)
                .onScrollGeometryChange(for: ScrollKnobGeometry.self, of: ScrollKnobGeometry.init) {
                    latest.value = $1
                    if shown { knob.geometry = $1 }
                }
                .onChange(of: shown) {
                    if shown, knob.geometry != latest.value { knob.geometry = latest.value }
                }
                .overlay {
                    if !hidden { ScrollKnob(model: knob, scroll: scroll(to:), dragging: dragging) }
                }
        }

        private func scroll(to y: CGFloat) {
            var transaction = Transaction()
            transaction.disablesAnimations = true
            withTransaction(transaction) { position.scrollTo(y: y) }
        }
    }

    /// Where a scroll view is scrolled to, for its scroll knob. Kept in an object so a scroll
    /// redraws only the knob, not the content.
    @Observable final class ScrollKnobModel {
        var geometry = ScrollKnobGeometry()
    }

    /// The scroll view's own frame already stops at the bars pinned over it (the chat's bars, the
    /// sidebar's footer), so its container is the part you see, and the knob's track is the whole
    /// frame.
    struct ScrollKnobGeometry: Equatable {
        var contentHeight: CGFloat = 0
        var visibleHeight: CGFloat = 0
        /// From the top of the content, as `ScrollPosition.scrollTo(y:)` takes it.
        var offset: CGFloat = 0

        init() {}

        init(_ geometry: ScrollGeometry) {
            contentHeight = geometry.contentSize.height
            visibleHeight = geometry.containerSize.height
            offset = geometry.contentOffset.y + geometry.contentInsets.top
        }

        /// A conversation's, which AppKit scrolls (`TranscriptScroller`).
        init(_ viewport: ConversationViewport) {
            contentHeight = viewport.contentHeight
            visibleHeight = viewport.height
            offset = viewport.offset
        }

        var maxOffset: CGFloat { max(contentHeight - visibleHeight, 0) }
    }

    /// A thin, quiet knob at a scroll view's trailing edge, as in Grok's Mac app. The system's
    /// scroller is the wide, bright one whenever a mouse is connected, and SwiftUI can't restyle
    /// it. Drag the knob to scroll; it widens under the pointer.
    struct ScrollKnob: View {
        let model: ScrollKnobModel
        /// At rest it's barely there over a conversation. A text field's says more: it's the only
        /// sign of text out of sight.
        var idleOpacity = 0.06
        /// Today's conversation knob: 5 pt at rest, 8 under the pointer, `Theme.ink`.
        var restWidth: CGFloat = 5
        var activeWidth: CGFloat = 8
        var activeOpacity: CGFloat = 0.25
        var fill: Color = Theme.ink
        var trailingInset: CGFloat = 1
        var trackMargin: CGFloat = 4
        /// When false the knob is not drawn, even if the text overflows.
        var visible = true
        /// Scrolls to an offset from the top of the content.
        let scroll: (CGFloat) -> Void
        /// A drag is a scroll by hand: the conversation stops following its end.
        let dragging: (Bool) -> Void

        @State private var hovering = false
        @State private var dragStart: CGFloat?

        private static let minLength: CGFloat = 36

        var body: some View {
            let g = model.geometry
            GeometryReader { proxy in
                if visible, g.maxOffset > 1, g.visibleHeight > 0, g.contentHeight > 0 {
                    let track = max(proxy.size.height - trackMargin * 2, 0)
                    let length = min(max(track * g.visibleHeight / g.contentHeight, Self.minLength), track)
                    let travel = max(track - length, 1)
                    let progress = min(max(g.offset / g.maxOffset, 0), 1)
                    let active = hovering || dragStart != nil
                    Capsule()
                        .fill(fill.opacity(active ? activeOpacity : idleOpacity))
                        .frame(width: active ? activeWidth : restWidth, height: length)
                        // A wider strip than it draws, so it's easy to grab.
                        .frame(width: 14, height: length)
                        .contentShape(Rectangle())
                        .onHover { hovering = $0 }
                        .gesture(
                            DragGesture(minimumDistance: 0, coordinateSpace: .global)
                                .onChanged { drag in
                                    if dragStart == nil {
                                        dragStart = progress
                                        dragging(true)
                                    }
                                    let to = min(max((dragStart ?? 0) + drag.translation.height / travel, 0), 1)
                                    scroll(to * g.maxOffset)
                                }
                                .onEnded { _ in
                                    dragStart = nil
                                    dragging(false)
                                }
                        )
                        .animation(.easeOut(duration: 0.15), value: active)
                        .offset(y: trackMargin + travel * progress)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                        .padding(.trailing, trailingInset)
                }
            }
            // VoiceOver scrolls the conversation itself.
            .accessibilityHidden(true)
        }
    }
#endif
