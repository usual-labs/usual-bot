#if os(macOS)
    import AppKit
    import OSLog
    import SwiftUI

    /// The Mac viewer's clicks, menu, zoom buttons, keys and scrolling.
    extension PictureViewer {
        nonisolated static let stageSpace = "pictureStage"

        /// How far past the buttons a click still counts as theirs: up through the bar's top
        /// padding, out through its trailing one, and a little below. Not to the leading side,
        /// where the stretch before the name is backdrop.
        static let buttonRowOutset = EdgeInsets(
            top: barInset.top, leading: 0, bottom: 8, trailing: barInset.trailing)
        static let buttonRowInset = EdgeInsets(
            top: -buttonRowOutset.top, leading: -buttonRowOutset.leading,
            bottom: -buttonRowOutset.bottom, trailing: -buttonRowOutset.trailing)

        /// Now, as `NSEvent.timestamp` counts.
        static var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

        /// Where the picture shows now, zoom and pan included. While it loads with no small copy
        /// to show, the whole room it will fill, so a click on the spinner doesn't close; `nil`
        /// when it failed (the "Try Again" box is kept instead).
        func pictureFrame(in size: CGSize) -> CGRect? {
            guard let pixels = shown?.pixels ?? placeholder?.pixels else {
                return problem == nil ? PictureLayout.room(in: size, margin: Self.margin) : nil
            }
            let fitted = PictureLayout.fitted(pixels, in: size, margin: Self.margin)
            return PictureLayout.shown(fitted, in: size, scale: zoom.scale * pinch, offset: position)
        }

        /// Something the viewer put up (the share picker, the Save panel) is open: a click on the
        /// backdrop only dismisses it.
        var isCovered: Bool { sharePicker.isShowing || saving }

        /// A press that moves pans a zoomed picture; one that stays put is a click, which closes
        /// the viewer when it's beside the picture (`PictureClick`). It closes on the press's
        /// release, without waiting to see if a second click follows.
        func clicking(in size: CGSize) -> some Gesture {
            DragGesture(minimumDistance: 0)
                .updating($drag) { value, drag, _ in drag = value.translation }
                .onChanged { _ in
                    // Taken afresh at every mouse-down, so a press whose gesture was cancelled (a
                    // Control-click that opened the menu, ⌘Tab mid-press) can't stand for the next.
                    let event = NSApp.currentEvent
                    if event?.type == .leftMouseDown || press == nil {
                        press = (event?.timestamp ?? Self.now, event?.clickCount ?? 1)
                    }
                }
                .onEnded { value in
                    let began = press
                    press = nil
                    let moved = value.translation
                    if zoom.isZoomed, max(abs(moved.width), abs(moved.height)) > PictureClick.slop {
                        zoom.move(by: moved, in: size)
                        return
                    }
                    let keep = pictureFrame(in: size) ?? problemFrame
                    let settled =
                        began.map {
                            $0.count == 1 && PictureClick.isSettled(pressedAt: $0.at, quietSince: quietSince)
                        } ?? false
                    let outcome = PictureClick.outcome(
                        at: value.startLocation, keep: keep, isZoomed: zoom.isZoomed, moved: moved,
                        settled: settled, covered: isCovered)
                    if outcome == .close { close() }
                }
        }

        // MARK: - Menu and buttons

        @ViewBuilder var menuItems: some View {
            ForEach(PictureMenu.entries(loaded: shown != nil, inChat: current.itemID != nil), id: \.item) { entry in
                switch entry.item {
                case .copy: Button("Copy", systemImage: "doc.on.doc") { run(.copy) }.disabled(!entry.isEnabled)
                case .saveAs:
                    Button("Save As", systemImage: "square.and.arrow.down") { run(.saveAs) }
                        .disabled(!entry.isEnabled)
                case .share:
                    if entry.isEnabled, let file = shown?.file {
                        ShareLink(item: file) { Label("Share", systemImage: "square.and.arrow.up") }
                    } else {
                        Button("Share", systemImage: "square.and.arrow.up") {}.disabled(true)
                    }
                case .openInPreview:
                    Button("Open in Preview", systemImage: "eye") { run(.openInPreview) }
                        .disabled(!entry.isEnabled || shown?.file == nil)
                case .showInChat: Button("Show in Chat", systemImage: "text.bubble") { run(.showInChat) }
                }
            }
        }

        @ViewBuilder var zoomButtons: some View {
            PictureViewerButton(title: "Zoom Out", systemImage: "minus.magnifyingglass", shortcut: TipShortcut("-")) {
                zoomOut()
            }
            .disabled(!zoom.canZoomOut)
            PictureViewerButton(title: "Zoom In", systemImage: "plus.magnifyingglass", shortcut: TipShortcut("+")) {
                zoomIn()
            }
            .disabled(!zoom.canZoomIn)
        }

        func zoomIn() { withAnimation(.smooth(duration: 0.15)) { zoom.zoomIn() } }

        func zoomOut() { withAnimation(.smooth(duration: 0.15)) { zoom.zoomOut() } }

        /// Previous and next at the sides; on iPhone you swipe.
        var stepButtons: some View {
            HStack {
                PictureViewerButton(
                    title: "Previous Picture", systemImage: "chevron.left",
                    shortcut: TipShortcut(.leftArrow, modifiers: []),
                    tipShown: index > 0
                ) { step(-1) }
                .opacity(index > 0 ? 1 : 0)
                .disabled(index == 0)
                // Hidden, its place is backdrop: a click there closes.
                .allowsHitTesting(index > 0)
                Spacer()
                PictureViewerButton(
                    title: "Next Picture", systemImage: "chevron.right",
                    shortcut: TipShortcut(.rightArrow, modifiers: []),
                    tipShown: index < pictures.count - 1
                ) { step(1) }
                .opacity(index < pictures.count - 1 ? 1 : 0)
                .disabled(index >= pictures.count - 1)
                .allowsHitTesting(index < pictures.count - 1)
            }
            .padding(.horizontal, 16)
        }

        // MARK: - Keys and scrolling

        /// ← and → move, Esc closes, ⌘+ (or ⌘=), ⌘− and ⌘0 zoom, ⌘C copies the picture. Taken
        /// before the window's own keys, so the chat behind doesn't scroll or zoom. Every other key
        /// without ⌘ stops here, so nothing under the viewer is typed into; ⌘ keys go on to the menus.
        func key(_ event: NSEvent) -> Bool {
            let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
            guard modifiers.contains(.command) else {
                if modifiers.isEmpty {
                    switch event.keyCode {
                    case 123: step(-1)
                    case 124: step(1)
                    case 53: close()
                    default: break
                    }
                }
                return true
            }
            guard modifiers.subtracting(.shift) == .command else { return false }
            switch event.shortcutCharacters {
            case "=", "+": zoomIn()
            case "-": zoomOut()
            case "0": withAnimation(.smooth(duration: 0.15)) { zoom = PictureZoom() }
            case "c" where modifiers == .command: run(.copy)
            default: return false
            }
            return true
        }

        /// As in Preview: with ⌘ held a scroll zooms; zoomed in, a scroll moves the picture. The
        /// chat behind never scrolls while the viewer is open.
        func scroll(_ event: NSEvent) -> Bool {
            // A mouse wheel's notch is a line; a trackpad's deltas are points.
            let lines: CGFloat = event.hasPreciseScrollingDeltas ? 1 : 10
            let delta = CGSize(width: event.scrollingDeltaX * lines, height: event.scrollingDeltaY * lines)
            if event.modifierFlags.contains(.command) {
                zoom.set(zoom.scale * exp(delta.height / 200))
            } else if zoom.isZoomed {
                zoom.move(by: delta, in: stageFrame.size)
            }
            return true
        }

        #if DEBUG
            /// Where the picture sits, once it's loaded, for clicks made from outside the app.
            func logPictureFrame() {
                // A demo launched in the background has no key window.
                let window = NSApp.keyWindow ?? NSApp.windows.first { $0.isVisible && $0.canBecomeMain }
                guard let rect = pictureFrame(in: stageFrame.size), let window else { return }
                let screen = window.screen ?? NSScreen.main
                // Screen points from the top left, as `cliclick` and `screencapture -R` count.
                let top = (screen?.frame.maxY ?? 0) - window.frame.maxY
                let onScreen = rect.offsetBy(
                    dx: window.frame.minX + stageFrame.minX, dy: top + stageFrame.minY)
                Self.log.notice(
                    """
                    Picture viewer: the picture fills \(Self.describe(rect), privacy: .public) \
                    of \(Int(stageFrame.width))×\(Int(stageFrame.height)); on screen from the top left \
                    \(Self.describe(onScreen), privacy: .public)
                    """)
            }

            private static func describe(_ rect: CGRect) -> String {
                "x \(Int(rect.minX)) y \(Int(rect.minY)) w \(Int(rect.width)) h \(Int(rect.height))"
            }

            private static let log = Logger(subsystem: "UsualBot", category: "picture")
        #endif
    }

    extension View {
        /// Keeps `quietSince` at the last moment a click could have been taken by something other
        /// than the viewer: the app or a window coming forward, or a menu (the right-click menu,
        /// the share picker) closing.
        func watchesForStolenClicks(_ quietSince: Binding<TimeInterval>) -> some View {
            let now = { quietSince.wrappedValue = ProcessInfo.processInfo.systemUptime }
            return
                self
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) {
                    _ in now()
                }
                .onReceive(NotificationCenter.default.publisher(for: NSWindow.didBecomeKeyNotification)) { _ in now() }
                .onReceive(NotificationCenter.default.publisher(for: NSMenu.didEndTrackingNotification)) { _ in now() }
        }
    }

    /// The open picture's zoom, for View › Zoom In, Zoom Out and Actual Size while it shows.
    struct PictureZoomCommand {
        let zoom: Binding<PictureZoom>
    }

    extension FocusedValues {
        @Entry var pictureZoom: PictureZoomCommand?
    }

    /// The picture's name, hidden from VoiceOver. This view is the name's frame.
    struct PictureNamePlace: NSViewRepresentable {
        func makeNSView(context: Context) -> NSView {
            let view = NSView()
            view.identifier = NSUserInterfaceItemIdentifier("picture-viewer-name")
            view.setAccessibilityElement(false)
            return view
        }

        func updateNSView(_ view: NSView, context: Context) {}
    }
#endif
