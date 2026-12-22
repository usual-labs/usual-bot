#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// What recording diagnostics costs the views: typing 200 characters and scrolling the long
    /// demo's Atlas (its longest chat) from its end to its start build, measure and lay out the
    /// same rows with it on as off. Counts, not timings, so a slow runner can't fail it.
    ///
    /// With it on, the recorder's own watchers run as they do in the app: the stall observer and
    /// the frame watch's display link in the test's run-loop mode too, and `InputWatch` hears each
    /// key and wheel event, as its event monitor would hand them over. What isn't exercised is
    /// AppKit calling that monitor: the keys go to the field editor directly.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct DiagnosticsCostTests {
        final class NoSignIn: SignInPresenter {
            func present(_ url: URL, onCancel: @escaping @MainActor () -> Void) {}
            func dismiss() {}
        }

        struct Work: Equatable {
            var rowBodies = 0
            var texts = 0
            var measures = 0
            var hiddenRows = 0
            var hiddenTexts = 0
            var hiddenMeasures = 0

            init(_ counts: PerfCounts.Snapshot) {
                rowBodies = counts.rowBodies
                texts = counts.texts
                measures = counts.measures
                hiddenRows = counts.hiddenRowBodies
                hiddenTexts = counts.hiddenTexts
                hiddenMeasures = counts.hiddenMeasures
            }
        }

        /// A mode of the test's own while counting: the default mode also runs other tests' work
        /// waiting on the main queue, and the counts are the whole process's.
        private static let counting = CFRunLoopMode("UsualUITests.DiagnosticsCost" as CFString)

        private static func settle(_ window: NSWindow, turns: Int = 6, mode: CFRunLoopMode = .defaultMode) {
            for _ in 0..<turns {
                window.contentView?.layoutSubtreeIfNeeded()
                _ = CFRunLoopRunInMode(mode, 0, false)
            }
        }

        private static func scrollView(in view: NSView) -> TranscriptScrollView? {
            if let scroll = view as? TranscriptScrollView, scroll.isShown { return scroll }
            return view.subviews.lazy.compactMap { scrollView(in: $0) }.first
        }

        private static func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        /// The view work for the typing and the scroll, in a fresh window of the long demo.
        private static func key(_ character: String, in window: NSWindow) -> NSEvent? {
            NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: window.windowNumber, context: nil, characters: character,
                charactersIgnoringModifiers: character, isARepeat: false, keyCode: 0)
        }

        private static func wheel(_ points: CGFloat) -> NSEvent? {
            let event = CGEvent(
                scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: Int32(points), wheel2: 0, wheel3: 0)
            return event.flatMap(NSEvent.init(cgEvent:))
        }

        /// The view work for the typing and the scroll in `window`, recording or not.
        private func measure(
            recording: Bool, in window: NSWindow, field: NSTextField, scroll: TranscriptScrollView,
            defaults: UserDefaults
        ) throws -> (typing: Work, scroll: Work, typed: Int, screens: Double) {
            if recording { Diagnostics.setRecording(true, defaults: defaults) }
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            Self.settle(window, mode: Self.counting)

            var before = PerfCounts.now
            for index in 0..<200 {
                let character = index.isMultiple(of: 6) ? " " : "a"
                // The monitor that hands InputWatch its events is there only while recording.
                if recording, let key = Self.key(character, in: window) { InputWatch.shared.handle(key) }
                editor.insertText(character, replacementRange: editor.selectedRange())
                Self.settle(window, turns: 2, mode: Self.counting)
            }
            Self.settle(window, mode: Self.counting)
            let typing = Work(PerfCounts.now - before)
            let typed = editor.string.count
            editor.string = ""

            StagedZoomTests.move(scroll, to: scroll.viewport.end)
            Self.settle(window, mode: Self.counting)
            before = PerfCounts.now
            var screens = 0.0
            while scroll.viewport.offset > 0 {
                let step = min(scroll.viewport.offset, scroll.viewport.height * 0.8)
                if recording, let wheel = Self.wheel(step) { InputWatch.shared.handle(wheel) }
                StagedZoomTests.move(scroll, to: scroll.viewport.offset - step)
                Self.settle(window, turns: 2, mode: Self.counting)
                screens += step / scroll.viewport.height
            }
            Self.settle(window, mode: Self.counting)
            let scrolled = Work(PerfCounts.now - before)
            // Stopping ends the bursts, which writes them, then everything is on disk.
            if recording {
                Diagnostics.setRecording(false, defaults: defaults)
                Diagnostics.recorder.flush(wait: true)
            }
            return (typing, scrolled, typed, screens)
        }

        @Test func recordingAddsNoViewWorkToTypingOrScrolling() async throws {
            let suite = "UsualUITests.DiagnosticsCost.\(UUID().uuidString)"
            let defaults = try #require(UserDefaults(suiteName: suite))
            defer { defaults.removePersistentDomain(forName: suite) }
            defaults.set("atlas", forKey: AppModel.selectedContactKey)
            let folder = FileManager.default.temporaryDirectory.appending(path: "DiagnosticsCost-\(UUID().uuidString)")
            defer { try? FileManager.default.removeItem(at: folder) }
            Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
            StallWatch.alsoModes = [Self.counting]
            FrameWatch.alsoModes = [RunLoop.Mode(Self.counting.rawValue as String)]
            defer {
                StallWatch.alsoModes = []
                FrameWatch.alsoModes = []
                Diagnostics.setRecording(false, defaults: defaults)
            }
            let model = AppModel.demo(longConversations: true)
            DiagnosticsUI.install(model: model)

            // One window for both: building the long chat is most of the test's time, and while
            // it runs other tests wait for the main actor.
            let window = FocusWindow.make(width: 1456, height: 950)
            window.contentView = NSHostingView(
                rootView: RootView(model: model, presenter: NoSignIn()).defaultAppStorage(defaults))
            Self.settle(window)
            let field = try #require(window.contentView.flatMap(Self.field))
            let scroll = try #require(window.contentView.flatMap(Self.scrollView))
            // Every earlier page built first: they come in lots on timers of their own, which a
            // count mustn't depend on. Then the scroll is the same both times. Asked of this
            // window's own rows: other tests open the same demo chat, so a count by message ID
            // can be theirs.
            let atlas = try #require(model.contacts.first { $0.id == "atlas" })
            let first = try #require(model.thread(for: atlas).state.items.first?.id)
            try await poll(
                "Atlas's first message laid out",
                step: {
                    StagedZoomTests.move(scroll, to: 0)
                    Self.settle(window, turns: 2)
                }
            ) { scroll.anchor?.top(of: first) != nil }

            // Off first, so anything kept for the process (decoded pictures, fonts) is warm for on.
            let off = try measure(recording: false, in: window, field: field, scroll: scroll, defaults: defaults)
            let lines = { () -> [String] in
                DiagnosticsRecorder.files(in: folder)
                    .compactMap { try? String(contentsOf: $0.url, encoding: .utf8) }
                    .flatMap { $0.split(separator: "\n").map(String.init) }
            }
            #expect(lines().isEmpty)
            let on = try measure(recording: true, in: window, field: field, scroll: scroll, defaults: defaults)
            let written = lines()
            // The watchers ran: InputWatch heard every key, in a burst or more (a slow layout can
            // put a second between two keys), and the scroll.
            let events = written.compactMap {
                try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any]
            }
            let keys = events.filter { $0["e"] as? String == "ui.typing" }.reduce(0) { $0 + ($1["keys"] as? Int ?? 0) }
            #expect(keys == 200)
            #expect(events.contains { $0["e"] as? String == "ui.scroll" })
            // With the whole chat built, scrolling builds no row on the Mac, whose stack isn't
            // lazy, and typing builds none either. What's checked is that both happened.
            #expect(on.typed == 200 && off.typed == 200)
            #expect(on.screens > 20, "the scroll covered \(on.screens) screens")
            print(
                "Diagnostics cost: off \(off.typing) \(off.scroll), on \(on.typing) \(on.scroll),",
                "\(written.count) lines")
            #expect(on.typing == off.typing)
            #expect(on.scroll == off.scroll)
        }
    }
#endif
