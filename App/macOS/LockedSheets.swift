#if os(macOS)
    import AppKit
    import HermesKit
    import Observation
    import QuickLookUI
    import SwiftUI
    import UsualUI

    /// The Mac's windows cover themselves while the app is locked (`coveredWhileLocked`), but a
    /// sheet or a popover is a window of its own above its window's cover, and a sheet holds the
    /// clicks. This covers each, with its own Unlock, when the lock closes and whenever one shows
    /// while it's locked; closes Quick Look; and takes the keyboard from every window, so nothing
    /// typed lands behind a cover. Links wait for the unlock (`AppModel.open`), and the menu bar's
    /// commands are off (`UsualBotCommands`), so little should open meanwhile.
    @MainActor
    final class LockedSheets {
        private let lock: AppLock
        private var covers: [ObjectIdentifier: NSView] = [:]

        init(lock: AppLock) {
            self.lock = lock
            for name in [NSWindow.didBecomeKeyNotification, NSWindow.didChangeOcclusionStateNotification] {
                NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] note in
                    // Posted on the main queue, so the window is only touched there.
                    nonisolated(unsafe) let shown = note.object as? NSWindow
                    MainActor.assumeIsolated {
                        guard let self, self.lock.isLocked, let window = shown else { return }
                        self.cover(window)
                    }
                }
            }
            watch()
        }

        private func watch() {
            withObservationTracking {
                _ = lock.isLocked
            } onChange: { [weak self] in
                Task { @MainActor in
                    self?.update()
                    self?.watch()
                }
            }
        }

        private func update() {
            guard lock.isLocked else {
                for cover in covers.values { cover.removeFromSuperview() }
                covers = [:]
                return
            }
            if QLPreviewPanel.sharedPreviewPanelExists(), let panel = QLPreviewPanel.shared(), panel.isVisible {
                panel.orderOut(nil)
            }
            for window in NSApp.windows { cover(window) }
        }

        /// Sheets and popovers; the scene windows cover themselves, and the ⌥Space panel and
        /// push-to-talk's pill ask before they show.
        private func cover(_ window: NSWindow) {
            // The ⌥Space panel and push-to-talk's pill are non-activating panels.
            guard !window.styleMask.contains(.nonactivatingPanel) else { return }
            window.makeFirstResponder(nil)
            let isPopover = String(describing: type(of: window)).contains("Popover")
            guard window.sheetParent != nil || isPopover, window.isVisible, let content = window.contentView,
                covers[ObjectIdentifier(window)]?.superview == nil
            else { return }
            let cover = NSHostingView(rootView: AppLockCover(lock: lock).appPreferences())
            cover.frame = content.bounds
            cover.autoresizingMask = [.width, .height]
            content.addSubview(cover)
            covers[ObjectIdentifier(window)] = cover
        }
    }
#endif
