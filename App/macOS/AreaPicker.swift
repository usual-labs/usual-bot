#if os(macOS)
    import AppKit

    /// Drag out a rectangle anywhere on screen; Esc, a plain click or switching apps cancels. A
    /// dimmed window over each screen, above everything, that takes the keyboard without bringing
    /// Usual Bot forward.
    @MainActor final class AreaPicker {
        private var windows: [PickerWindow] = []
        /// Another app coming forward (⌘Tab) takes the keyboard, so Esc would no longer reach here.
        private var activations: NSObjectProtocol?
        private var continuation: CheckedContinuation<CGRect?, Never>?
        private static var current: AreaPicker?

        /// The rectangle in display coordinates (points from the top left of the main screen), or
        /// `nil` when cancelled.
        static func pick() async -> CGRect? {
            current?.finish(nil)
            let picker = AreaPicker()
            current = picker
            return await withCheckedContinuation { continuation in
                picker.continuation = continuation
                picker.open()
            }
        }

        private func open() {
            for screen in NSScreen.screens {
                let window = PickerWindow(screen: screen) { [weak self] rect in self?.finish(rect) }
                window.orderFrontRegardless()
                windows.append(window)
            }
            let mouse = NSEvent.mouseLocation
            let start = windows.first { $0.frame.contains(mouse) } ?? windows.first
            guard let start else {
                finish(nil)
                return
            }
            start.makeKey()
            let own = ProcessInfo.processInfo.processIdentifier
            activations = NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
            ) { [weak self] note in
                let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
                guard app?.processIdentifier != own else { return }
                MainActor.assumeIsolated { self?.finish(nil) }
            }
            NSAccessibility.post(
                element: start, notification: .announcementRequested,
                userInfo: [
                    .announcement: String(
                        localized: "Drag to pick an area of the screen. Escape or a click cancels."),
                    .priority: NSAccessibilityPriorityLevel.high.rawValue,
                ])
        }

        /// `rect` in AppKit's screen coordinates.
        private func finish(_ rect: NSRect?) {
            guard let continuation else { return }
            self.continuation = nil
            if let activations { NSWorkspace.shared.notificationCenter.removeObserver(activations) }
            activations = nil
            for window in windows { window.orderOut(nil) }
            windows = []
            Self.current = nil
            let primaryHeight = NSScreen.screens.first?.frame.maxY ?? 0
            continuation.resume(returning: rect.map { Self.displayRect($0, primaryHeight: primaryHeight) })
        }

        /// AppKit counts up from the bottom of the main screen; displays count down from its top.
        nonisolated static func displayRect(_ rect: NSRect, primaryHeight: CGFloat) -> CGRect {
            CGRect(x: rect.minX, y: primaryHeight - rect.maxY, width: rect.width, height: rect.height)
        }
    }

    private final class PickerWindow: NSPanel {
        init(screen: NSScreen, done: @escaping (NSRect?) -> Void) {
            super.init(
                contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered,
                defer: false)
            level = .screenSaver
            isOpaque = false
            backgroundColor = .clear
            hasShadow = false
            isReleasedWhenClosed = false
            collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            let view = PickerView(done: done)
            contentView = view
            setFrame(screen.frame, display: false)
            initialFirstResponder = view
            makeFirstResponder(view)
        }

        override var canBecomeKey: Bool { true }

        override func cancelOperation(_ sender: Any?) {
            (contentView as? PickerView)?.done(nil)
        }
    }

    private final class PickerView: NSView {
        let done: (NSRect?) -> Void
        private var start: NSPoint?
        private var current: NSPoint?

        init(done: @escaping (NSRect?) -> Void) {
            self.done = done
            super.init(frame: .zero)
            setAccessibilityElement(true)
            setAccessibilityRole(.group)
            setAccessibilityLabel(String(localized: "Pick an area of the screen. Escape or a click cancels."))
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        override var acceptsFirstResponder: Bool { true }

        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

        override func resetCursorRects() {
            addCursorRect(bounds, cursor: .crosshair)
        }

        override func keyDown(with event: NSEvent) {
            // Escape.
            if event.keyCode == 53 { done(nil) } else { super.keyDown(with: event) }
        }

        override func mouseDown(with event: NSEvent) {
            start = convert(event.locationInWindow, from: nil)
            current = start
            needsDisplay = true
        }

        override func mouseDragged(with event: NSEvent) {
            current = convert(event.locationInWindow, from: nil)
            needsDisplay = true
        }

        override func mouseUp(with event: NSEvent) {
            current = convert(event.locationInWindow, from: nil)
            // A click rather than a drag cancels, like Esc.
            guard let selection, selection.width >= 4, selection.height >= 4, let window else {
                done(nil)
                return
            }
            done(window.convertToScreen(convert(selection, to: nil)))
        }

        private var selection: NSRect? {
            guard let start, let current else { return nil }
            return NSRect(
                x: min(start.x, current.x), y: min(start.y, current.y), width: abs(start.x - current.x),
                height: abs(start.y - current.y))
        }

        override func draw(_ dirtyRect: NSRect) {
            NSColor.black.withAlphaComponent(0.3).setFill()
            bounds.fill()
            if let selection {
                // All but clear, so you see what you're taking: a fully clear pixel would pass
                // the drag to the app behind.
                NSColor.black.withAlphaComponent(0.01).setFill()
                selection.fill(using: .copy)
                NSColor.white.setStroke()
                let outline = NSBezierPath(rect: selection.insetBy(dx: 0.5, dy: 0.5))
                outline.lineWidth = 1
                outline.stroke()
            } else {
                drawHint()
            }
        }

        private func drawHint() {
            let hint = String(localized: "Drag to pick an area. Esc or a click cancels.") as NSString
            let attributes: [NSAttributedString.Key: Any] = [
                .font: NSFont.systemFont(ofSize: 15, weight: .medium), .foregroundColor: NSColor.white,
            ]
            let size = hint.size(withAttributes: attributes)
            let box = NSRect(
                x: bounds.midX - size.width / 2 - 14, y: bounds.maxY * 0.82, width: size.width + 28,
                height: size.height + 14)
            NSColor.black.withAlphaComponent(0.6).setFill()
            NSBezierPath(roundedRect: box, xRadius: box.height / 2, yRadius: box.height / 2).fill()
            hint.draw(at: NSPoint(x: box.minX + 14, y: box.minY + 7), withAttributes: attributes)
        }
    }
#endif
