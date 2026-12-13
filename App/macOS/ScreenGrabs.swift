#if os(macOS)
    import AppKit
    import ApplicationServices
    import ImageIO
    import ScreenCaptureKit
    import UniformTypeIdentifiers
    import UsualUI

    /// Takes from the screen for the ⌥Space panel, only when you ask: pictures through
    /// ScreenCaptureKit (Screen Recording), the selected text through the Accessibility API. Both
    /// work in the App Sandbox once you allow them; neither needs an entitlement. Pictures stay in
    /// memory until they're sent.
    @MainActor final class MacScreenGrabber: ScreenGrabber {
        /// Set by the panel: keeps it open, out of sight, while you drag out an area.
        var hold: () -> Void = {}
        var release: () -> Void = {}

        private var frontApp: NSRunningApplication?
        private var frontWindowID: CGWindowID?
        /// The last app other than Usual Bot to come forward: what the panel means by "front" when
        /// it opens over Usual Bot's own window, or from a `usualbot://` link that brought it forward.
        private var lastOtherApp: NSRunningApplication?
        private var activations: NSObjectProtocol?

        var frontAppName: String? { frontApp?.localizedName }

        init() {
            lastOtherApp = Self.other(NSWorkspace.shared.frontmostApplication)
            activations = NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
            ) { [weak self] note in
                let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
                let pid = app?.processIdentifier
                MainActor.assumeIsolated {
                    guard let self, let pid else { return }
                    if let other = Self.other(NSRunningApplication(processIdentifier: pid)) {
                        self.lastOtherApp = other
                    }
                }
            }
        }

        func noteFrontApp() {
            let front = NSWorkspace.shared.frontmostApplication
            let app = Self.other(front) ?? lastOtherApp.flatMap { $0.isTerminated ? nil : $0 }
            frontApp = app
            frontWindowID = app.flatMap { Self.frontWindow(of: $0.processIdentifier) }
        }

        /// `app`, unless it's Usual Bot itself.
        private static func other(_ app: NSRunningApplication?) -> NSRunningApplication? {
            guard let app, app.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return nil }
            return app
        }

        /// The app's frontmost normal window. Window numbers and owners don't need Screen Recording.
        private static func frontWindow(of pid: pid_t) -> CGWindowID? {
            guard
                let windows = CGWindowListCopyWindowInfo(
                    [.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
            else { return nil }
            // Front to back; layer 0 is ordinary windows, not menus or the menu bar.
            let window = windows.first {
                ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid
                    && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0
            }
            return (window?[kCGWindowNumber as String] as? NSNumber)?.uint32Value
        }

        // MARK: - Permissions

        func access(_ permission: ScreenPermission) -> ScreenAccess {
            let granted =
                switch permission {
                case .screenRecording: CGPreflightScreenCaptureAccess()
                case .accessibility: AXIsProcessTrusted()
                }
            if granted { return .granted }
            // macOS says only yes or no; whether it has asked is ours to remember.
            return UserDefaults.standard.bool(forKey: Self.askedKey(permission)) ? .denied : .notAsked
        }

        func requestAccess(_ permission: ScreenPermission) async -> Bool {
            UserDefaults.standard.set(true, forKey: Self.askedKey(permission))
            switch permission {
            case .screenRecording:
                return CGRequestScreenCaptureAccess()
            case .accessibility:
                // `kAXTrustedCheckOptionPrompt`'s value; the constant is a global `var`, which
                // Swift 6 won't read from here.
                return AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
            }
        }

        func openPrivacySettings(_ permission: ScreenPermission) {
            let pane =
                switch permission {
                case .screenRecording: "Privacy_ScreenCapture"
                case .accessibility: "Privacy_Accessibility"
                }
            guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(pane)") else {
                return
            }
            NSWorkspace.shared.open(url)
        }

        private static func askedKey(_ permission: ScreenPermission) -> String {
            switch permission {
            case .screenRecording: "screenContext.askedScreenRecording"
            case .accessibility: "screenContext.askedAccessibility"
            }
        }

        // MARK: - Grabbing

        func grab(_ grab: ScreenGrab) async throws -> ScreenClip? {
            switch grab {
            case .frontWindow:
                guard let id = frontWindowID, let name = frontAppName else {
                    throw ScreenGrabFailure(String(localized: "No window was in front when the panel opened."))
                }
                guard let picture = try await Self.windowPicture(id) else {
                    throw ScreenGrabFailure(
                        String(
                            localized:
                                "\(name)'s window closed or moved to another Space. Open the panel over it again."
                        ))
                }
                return ScreenClip(.picture(picture), source: name)
            case .area:
                hold()
                let rect = await AreaPicker.pick()
                release()
                guard let rect else { return nil }
                guard let picture = try await Self.areaPicture(rect) else {
                    throw ScreenGrabFailure(String(localized: "That area isn't on a screen Usual Bot can see."))
                }
                return ScreenClip(.picture(picture), source: nil)
            case .selectedText:
                let text = try selectedText()
                return ScreenClip(.text(text), source: frontAppName)
            }
        }

        /// Reads the selection of the focused element in the app that was in front. Nothing is
        /// typed into that app, and its clipboard is left alone.
        private func selectedText() throws -> String {
            guard let app = frontApp, let name = frontAppName else {
                throw ScreenGrabFailure(String(localized: "No app was in front when the panel opened."))
            }
            let nothing = ScreenGrabFailure(
                String(
                    localized:
                        "Nothing is selected in \(name), or \(name) doesn't share its selection. Select some text there, or add a picture instead."
                ))
            // These run on the main thread: a busy app gets a second, not macOS's default six.
            let element = AXUIElementCreateApplication(app.processIdentifier)
            AXUIElementSetMessagingTimeout(element, 1)
            var focused: CFTypeRef?
            guard
                AXUIElementCopyAttributeValue(element, kAXFocusedUIElementAttribute as CFString, &focused)
                    == .success,
                let focused, CFGetTypeID(focused) == AXUIElementGetTypeID()
            else { throw nothing }
            let field = unsafeDowncast(focused, to: AXUIElement.self)
            AXUIElementSetMessagingTimeout(field, 1)
            var selected: CFTypeRef?
            guard
                AXUIElementCopyAttributeValue(field, kAXSelectedTextAttribute as CFString, &selected) == .success,
                let text = selected as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            else { throw nothing }
            return text
        }

        /// Pictures are cut down to this on their longest side: enough to read a screen of text,
        /// and well under the gateway's limits.
        private nonisolated static let maxPixels: CGFloat = 2560

        /// Just the window, so the panel and anything over it aren't in the picture. `nil` when
        /// it's gone.
        private nonisolated static func windowPicture(_ id: CGWindowID) async throws -> Data? {
            let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
            guard let window = content.windows.first(where: { $0.windowID == id }) else { return nil }
            let filter = SCContentFilter(desktopIndependentWindow: window)
            return try await picture(filter, area: nil)
        }

        /// `rect` in display coordinates (from the top left of the main screen), on the screen it
        /// covers most. Usual Bot's own windows are left out.
        private nonisolated static func areaPicture(_ rect: CGRect) async throws -> Data? {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            func overlap(_ display: SCDisplay) -> CGFloat {
                let shared = display.frame.intersection(rect)
                return shared.isNull ? 0 : shared.width * shared.height
            }
            guard let display = content.displays.max(by: { overlap($0) < overlap($1) }), overlap(display) > 0 else {
                return nil
            }
            let own = content.applications.filter { $0.processID == ProcessInfo.processInfo.processIdentifier }
            let filter = SCContentFilter(display: display, excludingApplications: own, exceptingWindows: [])
            let area = rect.intersection(display.frame).offsetBy(dx: -display.frame.minX, dy: -display.frame.minY)
            return try await picture(filter, area: area)
        }

        private nonisolated static func picture(_ filter: SCContentFilter, area: CGRect?) async throws -> Data {
            let size = area?.size ?? filter.contentRect.size
            let scale = CGFloat(filter.pointPixelScale)
            let fit = min(1, maxPixels / max(1, max(size.width, size.height) * scale))
            let configuration = SCStreamConfiguration()
            configuration.width = max(1, Int((size.width * scale * fit).rounded()))
            configuration.height = max(1, Int((size.height * scale * fit).rounded()))
            if let area { configuration.sourceRect = area }
            configuration.showsCursor = false
            configuration.ignoreShadowsSingleWindow = true
            let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
            let data = NSMutableData()
            guard
                let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil)
            else { throw ScreenGrabFailure(String(localized: "The picture couldn't be saved as PNG.")) }
            CGImageDestinationAddImage(destination, image, nil)
            guard CGImageDestinationFinalize(destination) else {
                throw ScreenGrabFailure(String(localized: "The picture couldn't be saved as PNG."))
            }
            return data as Data
        }
    }
#endif
