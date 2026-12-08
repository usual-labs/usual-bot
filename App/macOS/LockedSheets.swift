#if os(macOS)
    import AppKit
    import HermesKit
    import Observation
    import SwiftUI
    import UsualUI

    /// The Mac's windows cover themselves while the app is locked (`coveredWhileLocked`), but a
    /// sheet is a window of its own above its window's cover, and holds the clicks. This covers
    /// each open sheet too, with its own Unlock, and takes the keyboard from every window, so
    /// nothing typed lands behind a cover.
    @MainActor
    final class LockedSheets {
        private let lock: AppLock
        private var covers: [ObjectIdentifier: NSView] = [:]

        init(lock: AppLock) {
            self.lock = lock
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
            for window in NSApp.windows where !(window is QuickPanel) {
                window.makeFirstResponder(nil)
                guard window.sheetParent != nil, window.isVisible, let content = window.contentView,
                    covers[ObjectIdentifier(window)] == nil
                else { continue }
                let cover = NSHostingView(rootView: AppLockCover(lock: lock).appPreferences())
                cover.frame = content.bounds
                cover.autoresizingMask = [.width, .height]
                content.addSubview(cover)
                covers[ObjectIdentifier(window)] = cover
            }
        }
    }
#endif
