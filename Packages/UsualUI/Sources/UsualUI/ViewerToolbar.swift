import Foundation
import SwiftUI

/// Mac: what a click on the window's toolbar strip does while a viewer (a picture, a table)
/// covers the window. The strip is the viewer's: its items hide and a click there is a click on
/// the viewer's backdrop, not on a toolbar button under it. The traffic lights keep working, and
/// so do the viewer's own controls drawn there (`keep`, with the same near-miss band as the
/// viewer's backdrop).
enum ToolbarStrip {
    /// Whether a press at `point` is the viewer's: in the strip above `stripBottom`, on neither
    /// the traffic lights nor near a control the viewer keeps. All in the window's coordinates
    /// (origin at the bottom left).
    static func takes(_ point: CGPoint, stripBottom: CGFloat, lights: [CGRect], keep: [CGRect]) -> Bool {
        guard point.y >= stripBottom, !lights.contains(where: { $0.contains(point) }) else { return false }
        return !keep.contains { $0.insetBy(dx: -TableClick.band, dy: -TableClick.band).contains(point) }
    }

    /// A press the strip took closes the viewer on its release when it stayed put and nothing
    /// else took it (the window coming forward, a menu ending), as on the viewer's backdrop.
    static func closes(moved: CGSize, pressedAt: TimeInterval?, quietSince: TimeInterval) -> Bool {
        guard PictureClick.isSettled(pressedAt: pressedAt, quietSince: quietSince) else { return false }
        return abs(moved.width) <= PictureClick.slop && abs(moved.height) <= PictureClick.slop
    }
}

#if os(macOS)
    import AppKit

    extension View {
        /// While this view is up, the window's toolbar is the viewer's (`ToolbarStrip`): its items
        /// hide, as the scrim covers the strip, and a click there calls `click` and nothing else.
        /// `keep` is the viewer's controls in the strip, in the window's SwiftUI coordinates.
        func coversToolbar(keep: [CGRect] = [], click: @escaping () -> Void) -> some View {
            background(
                ToolbarCovering(keep: keep, click: click)
                    .frame(width: 0, height: 0)
                    .accessibilityHidden(true))
        }
    }

    private struct ToolbarCovering: NSViewRepresentable {
        let keep: [CGRect]
        let click: () -> Void

        func makeNSView(context: Context) -> ToolbarCover {
            let view = ToolbarCover()
            updateNSView(view, context: context)
            return view
        }

        func updateNSView(_ view: ToolbarCover, context: Context) {
            view.keep = keep
            view.click = click
        }

        static func dismantleNSView(_ view: ToolbarCover, coordinator: ()) { view.stop() }
    }

    /// One window's covers: the items the first cover hid, and how many covers are up. A later
    /// cover finds those items already hidden, so items come back only when the last cover
    /// stops. An item hidden before any cover opened is never in this list.
    @MainActor enum WindowToolbarCovers {
        private final class Record {
            /// Weak so a record cannot keep its window alive, and so a later window at the
            /// same address is a different object.
            weak var window: NSWindow?
            var covers = 0
            var hiddenItems: [NSToolbarItem] = []
        }

        private static var records: [ObjectIdentifier: Record] = [:]

        static func start(_ window: NSWindow) {
            let id = ObjectIdentifier(window)
            let record: Record
            // A leftover key whose window has gone, or is a different object, is a new window.
            if let existing = records[id], existing.window === window {
                record = existing
            } else {
                record = Record()
                record.window = window
                records[id] = record
            }
            if record.covers == 0 {
                record.hiddenItems = (window.toolbar?.items ?? []).filter { item in
                    // Spaces and the sidebar's tracking separator draw nothing, and hiding the
                    // separator would move the toolbar's items.
                    !item.isHidden && !(item is NSTrackingSeparatorToolbarItem)
                        && ![.space, .flexibleSpace].contains(item.itemIdentifier)
                }
                for item in record.hiddenItems { item.isHidden = true }
            }
            record.covers += 1
        }

        static func stop(_ id: ObjectIdentifier) {
            guard let record = records[id] else { return }
            record.covers -= 1
            guard record.covers == 0 else { return }
            for item in record.hiddenItems { item.isHidden = false }
            records[id] = nil
        }

        /// Tests: whether this window still has a cover record.
        static func hasRecord(for window: NSWindow) -> Bool {
            records[ObjectIdentifier(window)] != nil
        }

        /// Tests: a leftover record under this window's key, as after a window released
        /// before its cover stopped. The window on the record is already gone.
        static func plantStaleRecord(for window: NSWindow) {
            let record = Record()
            record.covers = 1
            records[ObjectIdentifier(window)] = record
        }
    }

    final class ToolbarCover: NSView {
        var keep: [CGRect] = []
        var click: () -> Void = {}
        private weak var home: NSWindow?
        /// The record key from `start`, kept so `stop` can count down after the window has gone.
        private var recordID: ObjectIdentifier?
        /// Whether this cover is counted in the window's record.
        private var covering = false
        private var monitor: Any?
        private var observers: [NSObjectProtocol] = []
        private var press: (at: TimeInterval, point: CGPoint)?
        private var quietSince: TimeInterval = 0

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let window {
                if home == nil { start(window) }
            } else {
                stop()
            }
        }

        private func start(_ window: NSWindow) {
            home = window
            recordID = ObjectIdentifier(window)
            WindowToolbarCovers.start(window)
            covering = true
            observers = [
                NSApplication.didBecomeActiveNotification, NSWindow.didBecomeKeyNotification,
                NSMenu.didEndTrackingNotification,
            ].map { name in
                NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                    MainActor.assumeIsolated { self?.quietSince = ProcessInfo.processInfo.systemUptime }
                }
            }
            monitor = NSEvent.addLocalMonitorForEvents(
                matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp, .rightMouseDown, .otherMouseDown]
            ) { [weak self] event in
                let taken = MainActor.assumeIsolated { self?.takes(event) ?? false }
                return taken ? nil : event
            }
        }

        /// Tests: the window has gone, as a weak `home` does when the window is released.
        func dropHome() { home = nil }

        func stop() {
            if covering, let id = recordID { WindowToolbarCovers.stop(id) }
            covering = false
            recordID = nil
            if let monitor { NSEvent.removeMonitor(monitor) }
            monitor = nil
            for observer in observers { NotificationCenter.default.removeObserver(observer) }
            observers = []
            home = nil
            press = nil
        }

        private func takes(_ event: NSEvent) -> Bool {
            guard let window = home, event.window === window else { return false }
            let point = event.locationInWindow
            switch event.type {
            case .leftMouseDown, .rightMouseDown, .otherMouseDown:
                let lights = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap { kind in
                    window.standardWindowButton(kind).map { button in button.convert(button.bounds, to: nil) }
                }
                guard
                    ToolbarStrip.takes(
                        point, stripBottom: window.contentLayoutRect.maxY, lights: lights, keep: keepInWindow(window))
                else {
                    press = nil
                    return false
                }
                // Taken here, the click can't bring the window forward the usual way: do that, and
                // let it close nothing (a press at 0 is never settled).
                let forward = !window.isKeyWindow || !NSApp.isActive
                if forward { window.makeKeyAndOrderFront(nil) }
                if event.type == .leftMouseDown { press = (forward ? 0 : event.timestamp, point) }
                return true
            case .leftMouseDragged:
                return press != nil
            case .leftMouseUp:
                guard let press else { return false }
                self.press = nil
                let moved = CGSize(width: point.x - press.point.x, height: point.y - press.point.y)
                if ToolbarStrip.closes(moved: moved, pressedAt: press.at, quietSince: quietSince) { click() }
                return true
            default:
                return false
            }
        }

        /// `keep`, from the content view's top-left coordinates (SwiftUI's global ones) to the
        /// window's.
        private func keepInWindow(_ window: NSWindow) -> [CGRect] {
            guard let content = window.contentView else { return [] }
            return keep.map { rect in
                let local =
                    content.isFlipped
                    ? rect
                    : CGRect(x: rect.minX, y: content.bounds.height - rect.maxY, width: rect.width, height: rect.height)
                return content.convert(local, to: nil)
            }
        }
    }
#endif
