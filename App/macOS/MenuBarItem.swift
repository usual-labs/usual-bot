#if os(macOS)
    import AppKit

    /// The menu bar item: the panel, the main window, Settings and Quit, while the app runs
    /// without a window. AppKit's own. SwiftUI's `MenuBarExtra` drew itself again after every
    /// update anywhere in the app, each time inside the commit a scroll was waiting for (see
    /// the known issues).
    @MainActor
    final class MenuBarItem: NSObject, NSMenuDelegate {
        private let controller: QuickPanelController
        private var item: NSStatusItem?
        private var quickMessage: NSMenuItem?

        init(controller: QuickPanelController) {
            self.controller = controller
            super.init()
            // The menu bar takes items once the app has launched, which is after the app's own
            // `init`.
            NotificationCenter.default.addObserver(
                forName: NSApplication.didFinishLaunchingNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.show() }
            }
        }

        private func show() {
            guard item == nil else { return }
            let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
            // macOS remembers an item that was taken out of the menu bar and brings the next
            // one back hidden. The app has no setting that would show it again.
            item.isVisible = true
            // Named, or VoiceOver reads the symbol's name, "Conversation".
            let name = String(localized: "Usual Bot")
            item.button?.image = NSImage(
                systemSymbolName: "bubble.left.and.bubble.right", accessibilityDescription: name)
            item.button?.setAccessibilityLabel(name)
            let menu = NSMenu()
            menu.delegate = self
            let quickMessage = entry(String(localized: "Quick Message"), #selector(showPanel))
            menu.addItem(quickMessage)
            menu.addItem(entry(String(localized: "Open Usual Bot"), #selector(showMainWindow)))
            menu.addItem(entry(String(localized: "Settings…"), #selector(showSettings)))
            menu.addItem(.separator())
            let quit = NSMenuItem(
                title: String(localized: "Quit Usual Bot"), action: #selector(NSApplication.terminate(_:)),
                keyEquivalent: "q")
            quit.target = NSApp
            menu.addItem(quit)
            item.menu = menu
            self.item = item
            self.quickMessage = quickMessage
        }

        private func entry(_ title: String, _ action: Selector) -> NSMenuItem {
            let entry = NSMenuItem(title: title, action: action, keyEquivalent: "")
            entry.target = self
            return entry
        }

        /// The shortcut is the one macOS accepted, and Settings can change it.
        func menuNeedsUpdate(_ menu: NSMenu) {
            quickMessage?.title =
                controller.shortcut.map { String(localized: "Quick Message (\($0))") }
                ?? String(localized: "Quick Message")
        }

        @objc private func showPanel() { controller.show() }

        @objc private func showMainWindow() { controller.showMainWindow() }

        @objc private func showSettings() {
            // The menu opens while another app is in front, and Settings would open behind it.
            NSApp.activate()
            controller.openSettings()
        }
    }
#endif
