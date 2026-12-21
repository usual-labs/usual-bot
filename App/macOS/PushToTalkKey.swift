#if os(macOS)
    import AppKit
    import Carbon.HIToolbox
    import HermesKit
    import Observation
    import SwiftUI
    import UsualUI

    /// Push-to-talk's key on the Mac: off until you choose one in Settings, which is when Input
    /// Monitoring is asked for. Holding it a moment starts listening (`PushToTalk`), letting go
    /// sends, and Esc, another key or a click while it's down cancels, so the key still works in
    /// shortcuts. A floating pill shows what's heard.
    @MainActor
    @Observable
    final class PushToTalkKey {
        let talk: PushToTalk
        private(set) var key: HoldKey.Key?
        /// Input Monitoring is on, as last checked.
        private(set) var isAllowed = HoldKey.isAllowed
        /// The key is chosen and macOS lets the app watch it.
        var isWatching: Bool { watcher != nil }

        @ObservationIgnored private let model: AppModel
        @ObservationIgnored private let defaults: UserDefaults
        @ObservationIgnored private var watcher: HoldKey?
        @ObservationIgnored private var arming: Task<Void, Never>?
        @ObservationIgnored private var pill: PillPanel?
        private static let keyKey = "pushToTalkKey"
        /// Held at least this long it's push-to-talk; shorter is a tap of the key, or the start
        /// of a shortcut. The microphone stays off meanwhile.
        private static let holdDelay: Duration = .milliseconds(200)
        /// Right ⌥ is often held a moment before a letter, for "@" or "€" on many layouts.
        private static let optionHoldDelay: Duration = .milliseconds(400)

        init(model: AppModel, defaults: UserDefaults = .standard) {
            self.model = model
            self.defaults = defaults
            talk = PushToTalk(model: model, defaults: defaults)
            key = defaults.string(forKey: Self.keyKey).flatMap(HoldKey.Key.init(rawValue:))
            talk.phaseChanged = { [weak self] phase in self?.showPill(for: phase) }
            watch()
            // Input Monitoring is granted in System Settings, then you come back.
            NotificationCenter.default.addObserver(
                forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.refresh() }
            }
            #if DEBUG
                // USUALBOT_SHOW_PUSH_TO_TALK=1 shows the pill with made-up words, for screenshots.
                if ProcessInfo.processInfo.environment["USUALBOT_SHOW_PUSH_TO_TALK"] == "1" {
                    Task { [weak self] in
                        try? await Task.sleep(for: .seconds(6))
                        guard let self else { return }
                        let name = PushToTalk.recipients(in: model).first { $0.kind == .agent }?.name ?? "Forge"
                        talk.showSample(words: "Can you move tomorrow's standup to ten and tell the team?", to: name)
                    }
                }
            #endif
        }

        /// Bots and rooms to send to, for Settings.
        var recipients: [Contact] { PushToTalk.recipients(in: model) }

        /// Chooses the key, or turns push-to-talk off with `nil`. Choosing asks for Input
        /// Monitoring the first time.
        func choose(_ key: HoldKey.Key?) {
            self.key = key
            defaults.set(key?.rawValue, forKey: Self.keyKey)
            if key != nil, !HoldKey.isAllowed { HoldKey.requestAccess() }
            watch()
        }

        /// Checks Input Monitoring again and starts watching if it's now on.
        func refresh() {
            isAllowed = HoldKey.isAllowed
            if key != nil, watcher == nil { watch() }
        }

        /// Opens System Settings › Privacy & Security › Input Monitoring.
        func openSystemSettings() {
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent") {
                NSWorkspace.shared.open(url)
            }
        }

        private func watch() {
            watcher?.stop()
            watcher = nil
            arming?.cancel()
            talk.cancel()
            isAllowed = HoldKey.isAllowed
            guard let key else { return }
            watcher = HoldKey(key) { [weak self] event in self?.handle(event) }
        }

        private func handle(_ event: HoldKey.Event) {
            switch event {
            case .down:
                arming?.cancel()
                // While a password field or Secure Keyboard Entry has the keyboard, a key pressed
                // with this one may never reach the tap, so letting go could send what it heard.
                guard !IsSecureEventInputEnabled() else { return }
                let delay = key == .rightOption ? Self.optionHoldDelay : Self.holdDelay
                arming = Task { [weak self] in
                    try? await Task.sleep(for: delay)
                    guard !Task.isCancelled, let self, !IsSecureEventInputEnabled() else { return }
                    arming = nil
                    // Settings › Privacy's lock: like ⌥Space, it asks to unlock instead, and
                    // the next hold talks.
                    model.lock.refresh()
                    guard !model.lock.isLocked else {
                        await model.lock.unlock()
                        return
                    }
                    talk.begin()
                }
            case .up:
                if let arming {
                    arming.cancel()
                    self.arming = nil
                } else {
                    talk.release()
                }
            case .other:
                // Esc, or the key was part of a shortcut or a click: nothing is sent. A message
                // already let go of is still on its way, and a shortcut now leaves it be.
                arming?.cancel()
                arming = nil
                if talk.phase == .listening { talk.cancel() }
            }
        }

        private func showPill(for phase: PushToTalk.Phase) {
            if phase == .idle {
                pill?.hide()
                return
            }
            let pill = self.pill ?? PillPanel(talk: talk, keyName: key?.shortLabel ?? "")
            self.pill = pill
            pill.keyName = key?.shortLabel ?? ""
            pill.show()
        }
    }

    /// The pill's window: floats over every app and Space near the bottom of the screen with the
    /// pointer, takes no clicks and never the keyboard.
    @MainActor
    private final class PillPanel {
        private let panel: NSPanel
        private let hosting: NSHostingController<FitsWindow<PushToTalkPill>>
        /// Keeps the window's size within the least and most the pill can be, from its top-left
        /// corner.
        private let fit: WindowFit
        private let talk: PushToTalk
        var keyName: String {
            didSet {
                if keyName != oldValue {
                    hosting.rootView = FitsWindow(PushToTalkPill(talk: talk, keyName: keyName), fit: fit)
                }
            }
        }
        private static let size = NSSize(width: 480, height: 120)

        init(talk: PushToTalk, keyName: String) {
            self.talk = talk
            self.keyName = keyName
            let fit = WindowFit()
            self.fit = fit
            hosting = NSHostingController(rootView: FitsWindow(PushToTalkPill(talk: talk, keyName: keyName), fit: fit))
            hosting.sizingOptions = []
            // Borderless and non-activating, it can't take the keyboard from the app you're in.
            panel = NSPanel(
                contentRect: NSRect(origin: .zero, size: Self.size), styleMask: [.nonactivatingPanel, .borderless],
                backing: .buffered, defer: false)
            panel.isFloatingPanel = true
            panel.level = .statusBar
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
            panel.hidesOnDeactivate = false
            panel.ignoresMouseEvents = true
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.hasShadow = false
            panel.holdHostingView(hosting.view, size: Self.size)
            // Weak: the panel holds the pill's view, which holds `fit`.
            fit.apply = { [weak panel] extent in
                guard let panel else { return }
                let old = panel.frame
                let size = extent.clamp(Self.size)
                panel.setHostedFrame(
                    NSRect(x: old.minX, y: old.maxY - size.height, width: size.width, height: size.height))
            }
        }

        /// Placed when it appears, then left where it is until it goes.
        func show() {
            guard !panel.isVisible else { return }
            let mouse = NSEvent.mouseLocation
            if let screen = NSScreen.screens.first(where: { $0.frame.contains(mouse) }) ?? NSScreen.main {
                let area = screen.visibleFrame
                // Where its top was when SwiftUI sized the window: 60 pt up, for a pill 120 tall.
                panel.setFrameTopLeftPoint(
                    NSPoint(x: area.midX - Self.size.width / 2, y: area.minY + 60 + Self.size.height))
            }
            // At the pill's own size from the start: nothing else is laying out here.
            panel.contentView?.layoutSubtreeIfNeeded()
            fit.flush()
            panel.orderFrontRegardless()
        }

        func hide() {
            panel.orderOut(nil)
        }
    }
#endif
