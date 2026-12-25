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

    /// One window's covers: the items the cover is keeping hidden, and how many covers
    /// are up. A later cover finds those items already hidden, so items come back only
    /// when the last cover stops. While a cover is up, SwiftUI can show an item again or
    /// replace the toolbar's items; the record watches and hides them again. An item
    /// hidden before any cover opened, or hidden by the app while covered, stays hidden.
    @MainActor enum WindowToolbarCovers {
        private final class Record: @unchecked Sendable {
            /// Weak so a record cannot keep its window alive, and so a later window at the
            /// same address is a different object.
            weak var window: NSWindow?
            var covers = 0
            /// Items the cover hid that should show again when the last cover stops.
            var hiddenItems: [NSToolbarItem] = []
            /// What the app last asked for each item, ignoring the cover's own writes.
            var wantsHidden: [ObjectIdentifier: Bool] = [:]
            var writing = false
            var toolbarObservation: NSKeyValueObservation?
            var itemsObservation: NSKeyValueObservation?
            var itemObservations: [ObjectIdentifier: NSKeyValueObservation] = [:]
            var addObserver: NSObjectProtocol?
            weak var watchedToolbar: NSToolbar?
        }

        private static var records: [ObjectIdentifier: Record] = [:]

        static func start(_ window: NSWindow) {
            let id = ObjectIdentifier(window)
            let record: Record
            // A leftover key whose window has gone, or is a different object, is a new window.
            if let existing = records[id], existing.window === window {
                record = existing
            } else {
                if let stale = records[id] { unwatch(stale) }
                record = Record()
                record.window = window
                records[id] = record
            }
            let first = record.covers == 0
            record.covers += 1
            if first {
                watch(record, window: window)
                hideVisibleItems(on: record)
            }
        }

        static func stop(_ id: ObjectIdentifier) {
            guard let record = records[id] else { return }
            record.covers -= 1
            guard record.covers == 0 else { return }
            unwatch(record)
            restore(record)
            records[id] = nil
        }

        /// Spaces and the sidebar's tracking separator draw nothing, and hiding the
        /// separator would move the toolbar's items.
        private static func draws(_ item: NSToolbarItem) -> Bool {
            !(item is NSTrackingSeparatorToolbarItem)
                && ![.space, .flexibleSpace].contains(item.itemIdentifier)
        }

        private static func hideVisibleItems(on record: Record) {
            guard let items = record.window?.toolbar?.items else { return }
            for item in items where draws(item) {
                let itemID = ObjectIdentifier(item)
                if record.wantsHidden[itemID] == nil { record.wantsHidden[itemID] = item.isHidden }
                if item.isHidden { continue }
                hide(item, on: record)
            }
        }

        private static func hide(_ item: NSToolbarItem, on record: Record) {
            if !record.hiddenItems.contains(where: { $0 === item }) { record.hiddenItems.append(item) }
            record.writing = true
            item.isHidden = true
            record.writing = false
        }

        private static func restore(_ record: Record) {
            record.writing = true
            let current = record.window?.toolbar?.items ?? []
            for item in current where draws(item) {
                let wantsHidden = record.wantsHidden[ObjectIdentifier(item)] ?? false
                item.isHidden = wantsHidden
            }
            // Items the cover hid that SwiftUI later took off the toolbar: put their
            // hidden flag back so a reused item is not left hidden.
            for item in record.hiddenItems where !current.contains(where: { $0 === item }) {
                item.isHidden = record.wantsHidden[ObjectIdentifier(item)] ?? false
            }
            record.writing = false
            record.hiddenItems = []
            record.wantsHidden = [:]
        }

        private static func watch(_ record: Record, window: NSWindow) {
            record.toolbarObservation = window.observe(\.toolbar, options: [.new]) { window, _ in
                MainActor.assumeIsolated {
                    guard record.covers > 0 else { return }
                    watchToolbar(record, toolbar: window.toolbar)
                    hideVisibleItems(on: record)
                }
            }
            watchToolbar(record, toolbar: window.toolbar)
        }

        private static func watchToolbar(_ record: Record, toolbar: NSToolbar?) {
            if record.watchedToolbar === toolbar {
                watchItems(record, toolbar: toolbar)
                return
            }
            if let observer = record.addObserver {
                NotificationCenter.default.removeObserver(observer)
                record.addObserver = nil
            }
            record.itemsObservation = nil
            record.itemObservations = [:]
            record.watchedToolbar = toolbar
            guard let toolbar else { return }
            record.itemsObservation = toolbar.observe(\.items, options: [.new]) { toolbar, _ in
                MainActor.assumeIsolated {
                    watchItems(record, toolbar: toolbar)
                    hideVisibleItems(on: record)
                }
            }
            record.addObserver = NotificationCenter.default.addObserver(
                forName: NSToolbar.willAddItemNotification, object: toolbar, queue: nil
            ) { notification in
                let item = notification.userInfo?[NSToolbarUserInfoKey.itemKey] as? NSToolbarItem
                MainActor.assumeIsolated {
                    if let item { watchItem(record, item: item) }
                    hideVisibleItems(on: record)
                    // willAdd posts before the item is in `items`, so hide it here too.
                    if let item, draws(item), !item.isHidden {
                        record.wantsHidden[ObjectIdentifier(item)] = false
                        hide(item, on: record)
                    }
                }
            }
            watchItems(record, toolbar: toolbar)
        }

        private static func watchItems(_ record: Record, toolbar: NSToolbar?) {
            let items = toolbar?.items ?? []
            let live = Set(items.map { ObjectIdentifier($0) })
            record.itemObservations = record.itemObservations.filter { live.contains($0.key) }
            for item in items { watchItem(record, item: item) }
        }

        private static func watchItem(_ record: Record, item: NSToolbarItem) {
            let itemID = ObjectIdentifier(item)
            guard record.itemObservations[itemID] == nil else { return }
            record.itemObservations[itemID] = item.observe(\.isHidden, options: [.new]) { item, _ in
                MainActor.assumeIsolated {
                    guard !record.writing, draws(item) else { return }
                    record.wantsHidden[itemID] = item.isHidden
                    if item.isHidden {
                        record.hiddenItems.removeAll { $0 === item }
                    } else if record.covers > 0 {
                        hide(item, on: record)
                    }
                }
            }
        }

        private static func unwatch(_ record: Record) {
            record.toolbarObservation = nil
            record.itemsObservation = nil
            record.itemObservations = [:]
            if let observer = record.addObserver {
                NotificationCenter.default.removeObserver(observer)
                record.addObserver = nil
            }
            record.watchedToolbar = nil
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
