#if os(macOS)
    import AppKit
    import SwiftUI

    /// A view whose own area, under the window's toolbar, is the title bar's empty space: a
    /// double-click there does what System Settings says a title bar's does.
    @MainActor protocol TitleBarBackground: NSView {}

    /// The windows without a title bar (the main one, a chat's own) reach the top with our views,
    /// and AppKit performs a title bar's double-click only on its own: the toolbar's items, so the
    /// sidebar's part of the strip worked and the chat's didn't. A double-click on our empty space
    /// there does it too. AppKit can take a click there to drag the window before the view hears
    /// of it, so this watches the app's clicks as they arrive.
    @MainActor enum TitleBarDoubleClick {
        /// System Settings › Desktop & Dock › "Double-click a window's title bar to".
        enum Action: Equatable {
            case zoom, minimize, nothing

            /// `AppleActionOnDoubleClick`, which AppKit defaults to `Maximize`. Fill is `Fill`,
            /// zoomed here: AppKit has no public call for it, and it's the same frame unless tiled
            /// windows have margins. AppKit no longer reads `AppleMiniaturizeOnDoubleClick`, and
            /// zooms for a value it doesn't know.
            init(setting: String?) {
                switch setting {
                case "Minimize": self = .minimize
                case "None": self = .nothing
                default: self = .zoom
                }
            }
        }

        private static var monitor: Any?

        /// Starts watching, once for the app.
        static func watch() {
            guard monitor == nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { event in
                let handled = MainActor.assumeIsolated { perform(event) }
                return handled ? nil : event
            }
        }

        /// Whether a click at `point` (in the window's coordinates) lands on the title bar's
        /// empty space: in the strip a title bar and toolbar take, on a `TitleBarBackground`
        /// rather than a button, a field or text drawn over it. Not in full screen, where the
        /// title bar is the menu bar's.
        static func isEmptyTitleBar(_ point: NSPoint, in window: NSWindow) -> Bool {
            guard window.styleMask.contains(.fullSizeContentView), window.titlebarAppearsTransparent,
                !window.styleMask.contains(.fullScreen), point.y >= window.contentLayoutRect.maxY,
                let frame = window.contentView?.superview
            else { return false }
            return frame.hitTest(point) is TitleBarBackground
        }

        private static func perform(_ event: NSEvent) -> Bool {
            guard event.clickCount == 2, let window = event.window,
                isEmptyTitleBar(event.locationInWindow, in: window)
            else { return false }
            switch Action(setting: UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick")) {
            case .zoom where window.styleMask.contains(.resizable):
                // Back to the earlier frame when it's zoomed already.
                window.zoom(nil)
            case .minimize where window.styleMask.contains(.miniaturizable):
                window.miniaturize(nil)
            default:
                return false
            }
            return true
        }
    }

    extension View {
        /// The strip under the window's toolbar, behind this view, counts as the title bar's
        /// empty space (`TitleBarDoubleClick`).
        func titleBarBackground() -> some View {
            background(TitleBarSpace().accessibilityHidden(true))
        }
    }

    extension View {
        /// In the strip under the window's toolbar, a press here is this view's and never drags
        /// the window: there, the window server starts a drag in the window's drag region before
        /// the app hears of the click, and SwiftUI left a button's area in it.
        func keepsWindowStill() -> some View {
            background(KeepsWindowStill().accessibilityHidden(true))
        }
    }

    private struct KeepsWindowStill: NSViewRepresentable {
        func makeNSView(context: Context) -> KeepsWindowStillView { KeepsWindowStillView() }
        func updateNSView(_ view: KeepsWindowStillView, context: Context) {}
    }

    /// Leaves the window's drag region, which AppKit makes from views that can move the window,
    /// and takes no clicks itself: they go on to SwiftUI's view over it.
    final class KeepsWindowStillView: NSView {
        override var mouseDownCanMoveWindow: Bool { false }
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }

    private struct TitleBarSpace: NSViewRepresentable {
        func makeNSView(context: Context) -> TitleBarSpaceView { TitleBarSpaceView() }
        func updateNSView(_ view: TitleBarSpaceView, context: Context) {}
    }

    /// Takes clicks only in the strip: below it, they go on to SwiftUI, which drags the window by
    /// its background.
    final class TitleBarSpaceView: NSView, TitleBarBackground {
        override func hitTest(_ point: NSPoint) -> NSView? {
            guard let window, let superview,
                superview.convert(point, to: nil).y >= window.contentLayoutRect.maxY
            else { return nil }
            return super.hitTest(point)
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if window != nil { TitleBarDoubleClick.watch() }
        }
    }
#endif
