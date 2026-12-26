#if os(macOS)
    import AppKit
    import SwiftUI

    extension View {
        /// A panel at the chat's trailing edge on the Mac, such as a Bot's profile or a room's
        /// details. It slides in from the window's edge, has its own close button, and you can
        /// drag its leading edge to resize it. Its width is kept under `widthKey`.
        /// `keepsBuilt`: once opened, the panel stays built while it's closed, out of sight and
        /// unchanged, so opening it again shows it at once. For a panel whose content doesn't go
        /// as it closes; a file's or a routine's does, and would slide out empty.
        func sidePanel(
            isPresented: Bool, widthKey: String, idealWidth: CGFloat, widthRange: ClosedRange<CGFloat>,
            closeTitle: String.LocalizationValue, keepsBuilt: Bool = false, close: @escaping () -> Void,
            @ViewBuilder panel: () -> some View
        ) -> some View {
            modifier(
                SidePanel(
                    isPresented: isPresented, width: AppStorage(wrappedValue: Double(idealWidth), widthKey),
                    widthRange: widthRange, closeTitle: closeTitle, keepsBuilt: keepsBuilt, close: close,
                    panel: panel()))
        }
    }

    /// How a side panel and the chat beside it move.
    @MainActor enum SidePanelMotion {
        static let duration: TimeInterval = {
            #if DEBUG
                // USUALBOT_PANEL_SLOW=<times>: slower, to take stills of a slide from outside the app.
                if let slower = ProcessInfo.processInfo.environment["USUALBOT_PANEL_SLOW"].flatMap(Double.init) {
                    return 0.4 * slower
                }
            #endif
            return 0.4
        }()
        // An ease-out quartic: most of the way in the first few frames, then a long settle.
        // Measured against Grok's Mac app, whose panel follows nearly the same path
        // (`SlideClock.curve`).

        /// How far the leading edge of the chat's centred column (`column` wide at most, inside
        /// the chat's margins) moves as a panel `panel` wide takes room from a chat `whole` wide.
        static func columnShift(whole: CGFloat, panel: CGFloat, column: CGFloat) -> CGFloat {
            func leading(_ chat: CGFloat) -> CGFloat { max(ThreadPane.contentMargin, (chat - column) / 2) }
            return max(0, leading(whole) - leading(whole - panel))
        }
    }

    extension EnvironmentValues {
        /// `false` in a side panel kept built while it's closed (`keepsBuilt`).
        @Entry var sidePanelShown = true
    }

    /// The panel's content, unchanged while it's closed however its inputs change, and while it
    /// slides: each frame of the slide hands it the same value again.
    private struct WhileOpen<Content: View>: View, @MainActor Equatable {
        let open: Bool
        let frozen: Bool
        let content: Content

        var body: some View { content }

        static func == (lhs: Self, rhs: Self) -> Bool { lhs.open == rhs.open && lhs.frozen && rhs.frozen }
    }

    /// A kept panel once it has slid away: inert. Not seen, clicked, read by VoiceOver or reached
    /// by the keyboard, and its key equivalents don't act; what's in it hears `sidePanelShown`
    /// and lets go of its pages and their polling.
    private struct PutAway: ViewModifier {
        let away: Bool

        func body(content: Content) -> some View {
            content
                .disabled(away)
                .opacity(away ? 0 : 1)
                .allowsHitTesting(!away)
                .accessibilityHidden(away)
        }
    }

    /// Not SwiftUI's `.inspector`. On the Mac that's an AppKit split view: it slides at an even
    /// speed on its own curve, lays the chat out again on every frame, and froze for up to 100 ms
    /// mid-slide. Here the chat takes its new width at once and is laid out once, and then it and
    /// the panel slide together, as pictures, on a curve that starts fast and settles
    /// (`SlideClock`). With Reduce Motion they go to their places at once.
    private struct SidePanel<Panel: View>: ViewModifier {
        let isPresented: Bool
        @AppStorage var width: Double
        let widthRange: ClosedRange<CGFloat>
        let closeTitle: String.LocalizationValue
        let keepsBuilt: Bool
        let close: () -> Void
        let panel: Panel

        @State private var dragStart: Double?
        /// The panel has been opened, and stays built (`keepsBuilt`).
        @State private var built = false
        /// The chat and the panel together.
        @State private var wholeWidth: CGFloat = 0
        /// Whether the panel was open when the chats kept out of sight were last laid out
        /// (`PanelHold`).
        @State private var settled: Bool
        /// How many of those have taken the new width since.
        @State private var released = 0
        @State private var clock: SlideClock
        /// The panel as it was last open: what slides away as it closes, when what's given then
        /// is already empty (a file's panel).
        @State private var lastPanel = Unobserved<Panel?>(nil)
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        /// A side panel around this one's: a chat's file panel is inside its profile panel.
        @Environment(\.panelHold) private var outerHold
        @Environment(\.slideClock) private var outerClock

        init(
            isPresented: Bool, width: AppStorage<Double>, widthRange: ClosedRange<CGFloat>,
            closeTitle: String.LocalizationValue, keepsBuilt: Bool, close: @escaping () -> Void, panel: Panel
        ) {
            self.isPresented = isPresented
            _width = width
            self.widthRange = widthRange
            self.closeTitle = closeTitle
            self.keepsBuilt = keepsBuilt
            self.close = close
            self.panel = panel
            _settled = State(initialValue: isPresented)
            _clock = State(initialValue: SlideClock(presented: isPresented))
        }

        func body(content: Content) -> some View {
            // The chat takes its new width in this update; the slide starts from where it was.
            let _ = turn()
            let column = panelColumn
            TimelineView(.animation(paused: !clock.isSliding)) { _ in
                let now = CACurrentMediaTime()
                content
                    // No animation reaches the chat's width: animated, the whole conversation was
                    // laid out again and scrolled back to its end on every frame of the slide.
                    .animation(nil, value: isPresented)
                    .environment(\.panelHold, hold)
                    .environment(\.slideClock, childClock)
                    // An offset, not a layout: the chat moves as a picture.
                    .offset(x: clock.chatOffset(at: now))
                    .padding(.trailing, isPresented ? shownWidth : 0)
                    .overlay(alignment: .trailing) {
                        if isPresented || built || clock.isSliding {
                            // Closed and kept built, it waits just past the trailing edge.
                            column.offset(x: clock.panelOffset(at: now))
                        }
                    }
            }
            // The panel slides in over the chat's ground, not the window's own lighter grey.
            .background { Theme.pane.ignoresSafeArea() }
            .onGeometryChange(for: CGFloat.self, of: \.size.width) { wholeWidth = $0 }
            .task(id: isPresented) { await settle() }
            .onChange(of: isPresented) {
                if isPresented, keepsBuilt { built = true }
                clock.begin()
            }
            // Combined, not set: a chat has its file panel inside its profile panel, and the
            // closed one's 0 would hide the open one's width.
            .transformPreference(OpenPanelWidth.self) { $0 = max($0, isPresented ? shownWidth : 0) }
        }

        private func turn() {
            clock.panelDistance = shownWidth
            clock.chatDistance = chatShift
            clock.turn(to: isPresented, at: CACurrentMediaTime(), animated: !reduceMotion)
            if isPresented { lastPanel.value = panel }
        }

        /// Slid away, and not on its way back.
        private var away: Bool { !isPresented && !clock.isSliding }

        private var panelColumn: some View {
            // Unchanged while it's closed: a kept profile mustn't be built again for each chat
            // you go to with it closed.
            WhileOpen(
                open: isPresented, frozen: !isPresented || clock.isSliding,
                content: isPresented ? panel : lastPanel.value ?? panel
            )
            .equatable()
            .environment(\.sidePanelShown, !away)
            .frame(width: shownWidth)
            .frame(maxHeight: .infinity)
            // Content wider than the panel mustn't spill over the chat; it still reaches up
            // under the window's toolbar.
            .mask { Rectangle().ignoresSafeArea(.container, edges: .top) }
            .background { Theme.window.ignoresSafeArea() }
            .overlay(alignment: .leading) { edge }
            .overlay(alignment: .topTrailing) { closeButton }
            .modifier(PutAway(away: away))
            // Typing goes back to the message box, as when the panel went with its close.
            .background { LetsGoOfFocus(closing: !isPresented).accessibilityHidden(true) }
        }

        /// The clock what's inside reads: this panel's while it's open or sliding, or the one
        /// around it.
        private var childClock: SlideClockValue? {
            guard isPresented || clock.isSliding else { return outerClock }
            return SlideClockValue(clock: clock, presented: isPresented)
        }

        /// How far the chat's column moves as the panel opens or closes: its leading edge, as the
        /// column is centred (`Theme.columnWidth`) and narrows only once the chat is narrower.
        /// A chat narrower than the column doesn't move; its lines wrap again at once.
        private var chatShift: CGFloat {
            guard wholeWidth > 0 else { return 0 }
            return SidePanelMotion.columnShift(
                whole: wholeWidth, panel: shownWidth, column: Theme.zoomed(Theme.columnWidth, for: dynamicTypeSize))
        }

        /// While the panel slides, and a moment after, the chats kept out of sight keep the width
        /// they had. Each one laid out again at the new width cost the first frame tens of
        /// milliseconds; now they take it one at a time once the slide is over (`settle`).
        private var hold: PanelHold? {
            guard settled != isPresented, wholeWidth > 0 else { return outerHold }
            return PanelHold(width: wholeWidth - (settled ? shownWidth : 0), released: released)
        }

        /// Ends the slide, then lets the chats kept out of sight take the new width, half a
        /// second later so what you do next doesn't meet those frames. A new turn cancels it.
        private func settle() async {
            if clock.isSliding {
                // Timed from the slide's own start, which comes from a block queued after the
                // turn: timed from here, a late start snapped the slide to its end.
                while let left = clock.remaining(at: CACurrentMediaTime()), left > 0 {
                    try? await Task.sleep(for: .seconds(left + 0.02))
                    guard !Task.isCancelled else { return }
                }
                clock.finish()
            }
            guard settled != isPresented else {
                released = 0
                return
            }
            try? await Task.sleep(for: .seconds(0.5))
            for count in 1...RecentChats.limit {
                guard !Task.isCancelled else { return }
                released = count
                try? await Task.sleep(for: .milliseconds(50))
            }
            guard !Task.isCancelled else { return }
            settled = isPresented
            released = 0
        }

        /// The kept width is at actual size; the window's zoom grows it.
        private var shownWidth: CGFloat {
            Theme.zoomed(min(max(CGFloat(width), widthRange.lowerBound), widthRange.upperBound), for: dynamicTypeSize)
        }

        private var zoom: Double { Double(Zoom.factor(dynamicTypeSize)) }

        private var closeButton: some View {
            Button(action: close) { SidePanelIcon(systemName: "xmark") }
                .buttonStyle(.clickable)
                .tip(closeTitle)
                .accessibilityLabel(Text(String(localized: closeTitle)))
                .sidePanelTopRow()
        }

        /// The line between the chat and the panel, and a strip over it to drag.
        private var edge: some View {
            Rectangle()
                .fill(Theme.border)
                .frame(width: 1)
                .ignoresSafeArea(.container, edges: .top)
                .overlay {
                    Rectangle()
                        .fill(Color.primary.opacity(0.001))
                        .zoomedFrame(width: 8)
                        .pointerStyle(.frameResize(position: .leading))
                        .gesture(
                            DragGesture(minimumDistance: 1, coordinateSpace: .global)
                                .onChanged { drag in
                                    let start = dragStart ?? Double(shownWidth)
                                    dragStart = start
                                    width = min(
                                        max((start - drag.translation.width) / zoom, Double(widthRange.lowerBound)),
                                        Double(widthRange.upperBound))
                                }
                                .onEnded { _ in dragStart = nil }
                        )
                        .accessibilityHidden(true)
                }
        }
    }

    extension View {
        /// In a side panel's top row, level with the window buttons and the chat's round buttons:
        /// at the trailing edge, or just before the close button.
        func sidePanelTopRow(beforeClose: Bool = false) -> some View {
            modifier(SidePanelTopRow(beforeClose: beforeClose))
        }
    }

    private struct SidePanelTopRow: ViewModifier {
        let beforeClose: Bool
        @Zoomed private var iconSize = SidePanelIcon.size

        func body(content: Content) -> some View {
            content
                .padding(.top, 9)
                .padding(.trailing, beforeClose ? 8 + iconSize + 8 : 8)
                .ignoresSafeArea(.container, edges: .top)
        }
    }

    /// A side panel's round button: an icon in glass, as the name over the chat is.
    struct SidePanelIcon: View {
        static let size: CGFloat = 36
        let systemName: String

        var body: some View {
            Image(systemName: systemName)
                .scaledFont(size: 15, weight: .medium)
                .foregroundStyle(Theme.ink)
                .zoomedFrame(width: Self.size, height: Self.size)
                .contentShape(Circle())
                .glassEffect(.regular.interactive(), in: Circle())
        }
    }

    /// A side panel's ••• beside its close button. A menu with a drawn label takes the plain style
    /// and its own pointing hand (see known issues).
    struct SidePanelMenu<Items: View>: View {
        @ViewBuilder let items: Items

        var body: some View {
            Menu {
                items
            } label: {
                SidePanelIcon(systemName: "ellipsis")
            }
            .menuStyle(.button)
            .buttonStyle(.plain)
            .menuIndicator(.hidden)
            .fixedSize()
            .clickable()
            .tip("More", hint: false)
            .accessibilityLabel(Text("More"))
            .testFrame("more")
            .sidePanelTopRow(beforeClose: true)
        }
    }

    /// While the panel closes, gives up the keyboard if it's somewhere in the panel, so typing
    /// goes to the message box again (`typingFocuses`).
    struct LetsGoOfFocus: NSViewRepresentable {
        let closing: Bool

        func makeNSView(context: Context) -> NSView { NSView() }

        func updateNSView(_ view: NSView, context: Context) {
            guard closing, let window = view.window, let responder = window.firstResponder as? NSView,
                responder !== window.contentView, responder.window === window
            else { return }
            if Self.holds(responder, panel: view) { window.makeFirstResponder(nil) }
        }

        /// Whether the panel holds `responder`. Inside, not just over: in a window too narrow for
        /// the chat to move, the message box reaches under the panel, and closing it mustn't take
        /// the caret from there. SwiftUI's fields aren't under this view, so it goes by rect.
        static func holds(_ responder: NSView, panel: NSView) -> Bool {
            panel.convert(panel.bounds, to: nil).contains(responder.convert(responder.bounds, to: nil))
        }
    }

    /// The open side panel's width; 0 with none open. The window keeps room for it, or the panel
    /// pushes the sidebar and the chat out of the window.
    struct OpenPanelWidth: PreferenceKey {
        static let defaultValue: CGFloat = 0
        static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
    }
#endif
