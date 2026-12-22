#if os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import UsualUI
    import os

    /// The quick message panel: floats over every app and Space without taking focus from the
    /// app you're in, and goes away when you click elsewhere or press Escape.
    @MainActor
    @Observable
    final class QuickPanelController {
        private let model: AppModel
        @ObservationIgnored private var panel: QuickPanel?
        @ObservationIgnored private var hosting: NSHostingController<FitsWindow<QuickMessageView>>?
        /// Keeps the panel within the least and most its card can be: as it opens, and as rows,
        /// files or an answer come and go.
        @ObservationIgnored private let fit = WindowFit()
        /// Opens the main window when it was closed; set by the main window.
        @ObservationIgnored var openMainWindow: () -> Void = {}
        /// Opens Settings, for the menu bar item; set by the main window.
        @ObservationIgnored var openSettings: () -> Void = {}
        /// Opens Report a Problem, for the menu bar item and the panel's errors; set by the main window.
        @ObservationIgnored var openReport: () -> Void = {}

        let keyboardShortcut = QuickMessageShortcut()
        /// Hold a key to talk to a Bot from anywhere; off until chosen in Settings.
        let pushToTalk: PushToTalkKey
        /// What you add from the screen in the panel; kept while it's closed, like what you typed.
        let screen: ScreenContext
        /// While you drag out an area the panel is out of sight but still open.
        @ObservationIgnored private var holds = 0
        @ObservationIgnored private var isOpen = false
        /// The shortcut macOS accepted, as the menu bar shows it.
        var shortcut: String? { keyboardShortcut.label }

        /// The size it asks for, which the card's least and most (`fit`) then bound.
        private static var size: NSSize {
            let zoom = Zoom.factor(for: UserDefaults.standard)
            return NSSize(width: (640 * zoom).rounded() + 80, height: (680 * zoom).rounded())
        }

        init(model: AppModel, grabber: any ScreenGrabber) {
            self.model = model
            pushToTalk = PushToTalkKey(model: model)
            screen = ScreenContext(grabber: grabber)
            keyboardShortcut.action = { [weak self] in self?.toggle() }
            if let grabber = grabber as? MacScreenGrabber {
                grabber.hold = { [weak self] in self?.hold() }
                grabber.release = { [weak self] in self?.release() }
            }
            Self.log.notice("Quick message shortcut: \(self.shortcut ?? "none", privacy: .public)")
            #if DEBUG
                // USUALBOT_SHOW_QUICK_PANEL=1 opens the panel shortly after launch, for screenshots.
                if ProcessInfo.processInfo.environment["USUALBOT_SHOW_QUICK_PANEL"] == "1" {
                    FileHandle.standardError.write(Data("Quick message shortcut: \(shortcut ?? "none")\n".utf8))
                    Task { [weak self] in
                        try? await Task.sleep(for: .seconds(6))
                        self?.show()
                    }
                }
            #endif
        }

        private static let log = Logger(subsystem: "UsualBot", category: "quick-message")

        var isVisible: Bool { panel?.isVisible == true }

        func toggle() {
            if isVisible { close() } else { show() }
        }

        /// Asks to unlock first while Settings › Privacy's lock is closed, and opens once you're in.
        func show() {
            // Before the panel (or the unlock prompt) is in front, so it's the window you were in.
            screen.panelOpening()
            let lock = model.lock
            lock.refresh()
            guard lock.isLocked else { return reveal() }
            Task { [weak self] in
                if await lock.unlock() { self?.reveal() }
            }
        }

        private func reveal() {
            isOpen = true
            let panel = self.panel ?? makePanel()
            hosting?.rootView = FitsWindow(view(shownAt: .now), fit: fit)
            // Laid out before it's in, so it opens at the size its card allows, the zoom
            // included; nothing else is laying out here.
            panel.contentView?.layoutSubtreeIfNeeded()
            fit.fitNow()
            place(panel)
            // The shortcut fires while another app is active: order the panel in regardless,
            // then take the keyboard without activating Usual Bot.
            panel.orderFrontRegardless()
            panel.makeKey()
            model.setPanelOpen(true)
            Diagnostics.sheet("quick_panel", open: true)
        }

        func close() {
            isOpen = false
            panel?.orderOut(nil)
            model.setPanelOpen(false)
            Diagnostics.sheet("quick_panel", open: false)
            QuickMessageView.panelClosed()
            // Used from another app, the lock's time away starts again from here.
            if !NSApp.isActive { model.lock.restartAway() }
        }

        /// Brings the main window forward, opening it again if it was closed.
        func showMainWindow() {
            NSApp.activate()
            if let window = NSApp.windows.first(where: { $0.identifier?.rawValue.hasPrefix("main") == true }) {
                window.makeKeyAndOrderFront(nil)
            } else {
                openMainWindow()
            }
        }

        /// Report a Problem, with `code` filled in when an error asked; the panel makes way for it.
        func report(_ code: ErrorCode? = nil) {
            close()
            NSApp.activate()
            ProblemReportWindow.ask(model, code: code)
            openReport()
        }

        func openChat(_ id: Contact.ID) {
            close()
            // The main window's sidebar keeps its selection here.
            UserDefaults.standard.set(id, forKey: "selectedContact")
            showMainWindow()
        }

        private func view(shownAt: Date) -> QuickMessageView {
            QuickMessageView(
                model: model, shownAt: shownAt, screen: screen, openChat: { [weak self] in self?.openChat($0) },
                close: { [weak self] in self?.close() },
                reportProblem: { [weak self] code in self?.report(code) })
        }

        private func makePanel() -> QuickPanel {
            let panel = QuickPanel(
                contentRect: NSRect(origin: .zero, size: Self.size), styleMask: [.nonactivatingPanel, .borderless],
                backing: .buffered, defer: false)
            panel.isFloatingPanel = true
            panel.level = .floating
            panel.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
            panel.hidesOnDeactivate = false
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = false
            let hosting = NSHostingController(rootView: FitsWindow(view(shownAt: .now), fit: fit))
            hosting.sizingOptions = []
            // Kept alive by `self.hosting`; its view sits inside a plain content view.
            panel.holdHostingView(hosting.view, size: Self.size)
            // Its own size kept within what the card allows, from its top-left corner, which
            // `place` set: what AppKit did when SwiftUI gave the window its least and most.
            fit.apply = { [weak panel] extent in
                guard let panel else { return }
                let old = panel.frame
                let size = extent.clamp(Self.size)
                panel.setHostedFrame(
                    NSRect(
                        x: old.minX, y: old.maxY - size.height, width: size.width, height: size.height)
                )
            }
            panel.onResignKey = { [weak self] in
                guard let self, self.holds == 0 else { return }
                self.close()
            }
            panel.onKeyEquivalent = { [weak self] in self?.screenShortcut($0) ?? false }
            self.panel = panel
            self.hosting = hosting
            return panel
        }

        /// ⌥⌘1, ⌥⌘2 and ⌥⌘3, as the panel's menu shows them. The panel answers them itself: a
        /// closed SwiftUI menu's shortcuts may not fire.
        private func screenShortcut(_ event: NSEvent) -> Bool {
            guard event.modifierFlags.intersection(.deviceIndependentFlagsMask) == [.command, .option],
                let grab = ScreenGrab.forKey(event.charactersIgnoringModifiers)
            else { return false }
            if grab != .area, screen.frontAppName == nil { return true }
            Task { await screen.add(grab) }
            return true
        }

        private func hold() {
            holds += 1
            panel?.orderOut(nil)
        }

        /// Back in front, with the keyboard, unless it was closed meanwhile.
        private func release() {
            holds = max(0, holds - 1)
            guard holds == 0, isOpen, let panel else { return }
            panel.orderFrontRegardless()
            panel.makeKey()
        }

        /// Centred on the screen with the pointer, a little above the middle, like Spotlight.
        private func place(_ panel: NSPanel) {
            let mouse = NSEvent.mouseLocation
            guard let screen = NSScreen.screens.first(where: { $0.frame.contains(mouse) }) ?? NSScreen.main else {
                return
            }
            let area = screen.visibleFrame
            panel.setFrameTopLeftPoint(
                NSPoint(x: area.midX - Self.size.width / 2, y: area.maxY - area.height * 0.16))
        }
    }

    /// A borderless panel that takes the keyboard, closes on Escape and when you click elsewhere.
    final class QuickPanel: NSPanel {
        var onResignKey: () -> Void = {}
        var onKeyEquivalent: (NSEvent) -> Bool = { _ in false }

        override var canBecomeKey: Bool { true }

        override func performKeyEquivalent(with event: NSEvent) -> Bool {
            onKeyEquivalent(event) || super.performKeyEquivalent(with: event)
        }

        override func cancelOperation(_ sender: Any?) {
            orderOut(nil)
        }

        override func resignKey() {
            super.resignKey()
            onResignKey()
        }
    }

    extension View {
        /// Lets the quick panel reopen the main window after it was closed.
        func providesMainWindow(to controller: QuickPanelController) -> some View {
            modifier(ProvidesMainWindow(controller: controller))
        }
    }

    private struct ProvidesMainWindow: ViewModifier {
        let controller: QuickPanelController
        @Environment(\.openWindow) private var openWindow
        @Environment(\.openSettings) private var openSettings

        func body(content: Content) -> some View {
            content.onAppear {
                let openWindow = openWindow
                controller.openMainWindow = { openWindow(id: "main") }
                let openSettings = openSettings
                controller.openSettings = { openSettings() }
                controller.openReport = { openWindow(id: ProblemReportWindow.id) }
                #if DEBUG
                    // USUALBOT_WINDOW_WIDTH=560 opens the window that wide, for screenshots of the
                    // narrow layout.
                    if let width = ProcessInfo.processInfo.environment["USUALBOT_WINDOW_WIDTH"].flatMap(Double.init) {
                        Task {
                            try? await Task.sleep(for: .seconds(1))
                            guard
                                let window = NSApp.windows.first(where: {
                                    $0.identifier?.rawValue.hasPrefix("main") == true
                                })
                            else { return }
                            var frame = window.frame
                            frame.size.width = width
                            window.setFrame(frame, display: true)
                        }
                    }
                #endif
            }
        }
    }
#endif
