#if DEBUG && os(macOS)
    import AppKit
    import HermesKit
    import SwiftUI
    import UsualUI

    /// `USUALBOT_DIAGNOSTICS_LOOK=<folder>`, with the demo: records diagnostics, opens three chats,
    /// types and scrolls, holds the main thread 300 ms once (a stall to see), marks the moment,
    /// exports the zip to `<folder>`, draws Settings' Diagnostics section there light and dark, then
    /// turns recording off, deletes what it recorded, puts the open chat back and quits.
    ///
    /// Keys and the wheel go into the app's own event queue, so its monitors see them as they
    /// would a person's; the Mac's pointer and focus stay untouched. The app isn't in front, so the
    /// keys reach no field: only their count is recorded, which is all diagnostics keep anyway.
    @MainActor enum DiagnosticsLook {
        static func startIfAsked(model: AppModel) {
            guard let path = ProcessInfo.processInfo.environment["USUALBOT_DIAGNOSTICS_LOOK"], !path.isEmpty else {
                return
            }
            let folder = URL(filePath: path, directoryHint: .isDirectory)
            // Read before the demo settles: the settings file is shared with other Debug builds.
            let stored = UserDefaults.standard.string(forKey: AppModel.selectedContactKey)
            Task {
                try? await Task.sleep(for: .seconds(4))
                await run(model: model, folder: folder, stored: stored)
            }
        }

        private static func run(model: AppModel, folder: URL, stored: String?) async {
            let defaults = UserDefaults.standard
            let wasRecording = Diagnostics.isRecording
            Diagnostics.setRecording(true)
            let agents = model.contacts.filter { $0.kind == .agent }.map(\.id)
            for id in ["atlas", "forge", "scribe"].filter(agents.contains) {
                model.requestedContactID = id
                try? await Task.sleep(for: .seconds(2))
            }
            for index in 0..<40 {
                post(key: index.isMultiple(of: 6) ? " " : "a")
                try? await Task.sleep(for: .milliseconds(60))
            }
            try? await Task.sleep(for: .seconds(2.5))
            for _ in 0..<3 {
                for _ in 0..<90 {
                    postWheel(12)
                    try? await Task.sleep(for: .milliseconds(8))
                }
                try? await Task.sleep(for: .milliseconds(700))
            }
            // A stall made on purpose, to show its line.
            holdMainThread()
            try? await Task.sleep(for: .seconds(1))
            model.markSlowMoment()
            try? await Task.sleep(for: .seconds(2))
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let usage = Diagnostics.usage()
            let exported = (try? Diagnostics.export(to: folder))?.lastPathComponent ?? "failed"
            for dark in [false, true] { await still(usage: usage, dark: dark, to: folder) }
            let note = folder.appending(path: "look.txt")
            try? "exported \(exported)\n".write(to: note, atomically: true, encoding: .utf8)
            if !wasRecording {
                Diagnostics.setRecording(false)
                Diagnostics.deleteAll()
            }
            try? await Task.sleep(for: .seconds(1))
            // Last, so the chat switches above can't write over it.
            if let stored { defaults.set(stored, forKey: AppModel.selectedContactKey) }
            defaults.synchronize()
            NSApp.terminate(nil)
        }

        /// Busy, not asleep, for 300 ms: what a slow layout does to the main thread.
        private static func holdMainThread() {
            let end = ContinuousClock.now + .milliseconds(300)
            while ContinuousClock.now < end {}
        }

        private static var window: NSWindow? {
            NSApp.windows.first { $0.identifier?.rawValue.hasPrefix("main") == true && $0.isVisible }
        }

        private static func post(key: String) {
            guard let window else { return }
            let event = NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: window.windowNumber, context: nil, characters: key, charactersIgnoringModifiers: key,
                isARepeat: false, keyCode: 0)
            if let event { NSApp.postEvent(event, atStart: false) }
        }

        /// A wheel's smooth scroll over the middle of the conversation, upwards.
        private static func postWheel(_ dy: Int32) {
            guard let window,
                let cg = CGEvent(
                    scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: dy, wheel2: 0, wheel3: 0)
            else { return }
            let frame = window.frame
            cg.location = CGPoint(
                x: frame.minX + frame.width * 0.7, y: (NSScreen.screens.first?.frame.height ?? 0) - frame.midY)
            cg.setIntegerValueField(.mouseEventWindowUnderMousePointer, value: Int64(window.windowNumber))
            cg.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
            cg.setIntegerValueField(.scrollWheelEventPointDeltaAxis1, value: Int64(dy))
            cg.timestamp = clock_gettime_nsec_np(CLOCK_UPTIME_RAW)
            if let event = NSEvent(cgEvent: cg) { NSApp.postEvent(event, atStart: false) }
        }

        /// The section in a window of its own, off screen, in `dark` or light: the window's own
        /// appearance, not the Mac's. Its form is AppKit's, which `ImageRenderer` draws blank.
        private static func still(usage: Diagnostics.Usage, dark: Bool, to folder: URL) async {
            let suite = "DiagnosticsLook.\(UUID().uuidString)"
            guard let settings = UserDefaults(suiteName: suite) else { return }
            defer { settings.removePersistentDomain(forName: suite) }
            settings.set(true, forKey: Diagnostics.recordKey)
            let window = NSWindow(
                contentRect: NSRect(x: -10_000, y: -10_000, width: 640, height: 380), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            window.contentView = NSHostingView(
                rootView: DiagnosticsUI.settingsSection(usage: usage).defaultAppStorage(settings))
            window.orderBack(nil)
            try? await Task.sleep(for: .milliseconds(600))
            guard let view = window.contentView, let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds)
            else { return }
            view.cacheDisplay(in: view.bounds, to: rep)
            window.orderOut(nil)
            guard let png = rep.representation(using: .png, properties: [:]) else { return }
            try? png.write(to: folder.appending(path: "settings-diagnostics-\(dark ? "dark" : "light").png"))
        }
    }
#endif
