#if os(macOS)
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
        /// An ease-out quartic: most of the way in the first few frames, then a long settle.
        /// Measured against Grok's Mac app, whose panel follows nearly the same path.
        static var curve: Animation { .timingCurve(0.25, 1, 0.5, 1, duration: duration) }

        /// How far the leading edge of the chat's centred column (`column` wide at most, inside
        /// the chat's margins) moves as a panel `panel` wide takes room from a chat `whole` wide.
        static func columnShift(whole: CGFloat, panel: CGFloat, column: CGFloat) -> CGFloat {
            func leading(_ chat: CGFloat) -> CGFloat { max(ThreadPane.contentMargin, (chat - column) / 2) }
            return max(0, leading(whole) - leading(whole - panel))
        }
    }

    /// Moves the chat beside a side panel from where it was laid out before the panel opened or
    /// closed to where it is now. `progress` runs from 0 to 1 as the panel opens and back as it
    /// closes; the chat already has its new width, so it starts `distance` from its place.
    struct PanelSlide: GeometryEffect {
        var progress: CGFloat
        let opening: Bool
        let distance: CGFloat

        var animatableData: CGFloat {
            get { progress }
            set { progress = newValue }
        }

        var offset: CGFloat { opening ? distance * (1 - progress) : -distance * progress }

        func effectValue(size: CGSize) -> ProjectionTransform {
            ProjectionTransform(CGAffineTransform(translationX: offset, y: 0))
        }
    }

    extension EnvironmentValues {
        /// `false` in a side panel kept built while it's closed (`keepsBuilt`).
        @Entry var sidePanelShown = true
    }

    /// Its content while the panel is open; closed, it stays as it was, however its inputs change.
    private struct WhileOpen<Content: View>: View, @MainActor Equatable {
        let open: Bool
        let content: Content

        var body: some View { content }

        static func == (lhs: Self, rhs: Self) -> Bool { !lhs.open && !rhs.open }
    }

    /// A kept panel once it has slid away: not seen, clicked or read by VoiceOver.
    private struct PutAway: ViewModifier {
        let away: Bool

        func body(content: Content) -> some View {
            content
                .opacity(away ? 0 : 1)
                .allowsHitTesting(!away)
                .accessibilityHidden(away)
        }
    }

    /// Not SwiftUI's `.inspector`. On the Mac that's an AppKit split view: it slides at an even
    /// speed on its own curve, lays the chat out again on every frame, and froze for up to 100 ms
    /// mid-slide. Here the chat takes its new width at once and is laid out once, and then it and
    /// the panel slide together, as pictures, on a curve that starts fast and settles.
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
        @Environment(\.dynamicTypeSize) private var dynamicTypeSize
        /// A side panel around this one's: a chat's file panel is inside its profile panel.
        @Environment(\.panelHold) private var outerHold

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
        }

        func body(content: Content) -> some View {
            content
                // The chat takes its new width at once. Animated, the whole conversation was laid
                // out again and scrolled back to its end on every frame of the slide.
                .animation(nil, value: isPresented)
                .environment(\.panelHold, hold)
                // Then it moves from where it was to where it now is, with the panel: an offset,
                // not a layout. Outside the chat, so its own `nil` animation doesn't stop it.
                .modifier(PanelSlide(progress: isPresented ? 1 : 0, opening: isPresented, distance: chatShift))
                .animation(SidePanelMotion.curve, value: isPresented)
                // Not animated: the chat's width.
                .padding(.trailing, isPresented ? shownWidth : 0)
                .overlay(alignment: .trailing) {
                    Group {
                        if isPresented || built {
                            panelColumn
                                // Kept built: closed, it waits just past the trailing edge.
                                .offset(x: isPresented ? 0 : shownWidth)
                                .modifier(PutAway(away: !isPresented && settled == isPresented))
                                .transition(.move(edge: .trailing))
                        }
                    }
                    // On the panel's container: attached to the transition alone, the animation
                    // never ran, and the panel appeared and went at once.
                    .animation(SidePanelMotion.curve, value: isPresented)
                }
                // The panel slides in over the chat's ground, not the window's own lighter grey.
                .background { Theme.pane.ignoresSafeArea() }
                .onGeometryChange(for: CGFloat.self, of: \.size.width) { wholeWidth = $0 }
                .task(id: isPresented) { await settle() }
                .onChange(of: isPresented) { if isPresented, keepsBuilt { built = true } }
                // Combined, not set: a chat has its file panel inside its profile panel, and the
                // closed one's 0 would hide the open one's width.
                .transformPreference(OpenPanelWidth.self) { $0 = max($0, isPresented ? shownWidth : 0) }
        }

        private var panelColumn: some View {
            // Unchanged while it's closed: a kept profile mustn't be built again for each chat
            // you go to with it closed.
            WhileOpen(open: isPresented, content: panel)
                .equatable()
                .environment(\.sidePanelShown, isPresented)
                .frame(width: shownWidth)
                .frame(maxHeight: .infinity)
                // Content wider than the panel mustn't spill over the chat; it still reaches up
                // under the window's toolbar.
                .mask { Rectangle().ignoresSafeArea(.container, edges: .top) }
                .background { Theme.window.ignoresSafeArea() }
                .overlay(alignment: .leading) { edge }
                .overlay(alignment: .topTrailing) { closeButton }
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

        private func settle() async {
            guard settled != isPresented else {
                released = 0
                return
            }
            try? await Task.sleep(for: .seconds(SidePanelMotion.duration + 0.05))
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

    /// A side panel's round button: an icon in glass, as the chat's Browser and Computer buttons.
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

    /// The open side panel's width; 0 with none open. The window keeps room for it, or the panel
    /// pushes the sidebar and the chat out of the window.
    struct OpenPanelWidth: PreferenceKey {
        static let defaultValue: CGFloat = 0
        static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
    }
#endif
