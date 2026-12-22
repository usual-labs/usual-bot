#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// What recording diagnostics costs the views: typing 200 characters and scrolling the long
    /// demo's Atlas (its longest chat) from its end to its start build, measure and lay out the same rows with it on
    /// as off. Counts, not timings, so a slow runner can't fail it.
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
        private func run(recording: Bool) async throws -> (
            typing: Work, scroll: Work, lines: Int, typed: Int, screens: Double
        ) {
            let suite = "UsualUITests.DiagnosticsCost.\(UUID().uuidString)"
            let defaults = try #require(UserDefaults(suiteName: suite))
            defer { defaults.removePersistentDomain(forName: suite) }
            defaults.set("atlas", forKey: AppModel.selectedContactKey)
            let folder = FileManager.default.temporaryDirectory.appending(path: "DiagnosticsCost-\(UUID().uuidString)")
            defer { try? FileManager.default.removeItem(at: folder) }
            Diagnostics.recorder = DiagnosticsRecorder(folder: folder)
            let model = AppModel.demo(longConversations: true)
            DiagnosticsUI.install(model: model)
            if recording { Diagnostics.setRecording(true, defaults: defaults) }
            defer { Diagnostics.setRecording(false, defaults: defaults) }

            let window = FocusWindow.make(width: 1456, height: 950)
            window.contentView = NSHostingView(
                rootView: RootView(model: model, presenter: NoSignIn()).defaultAppStorage(defaults))
            Self.settle(window)
            let field = try #require(window.contentView.flatMap(Self.field))
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            Self.settle(window)

            var before = PerfCounts.now
            for index in 0..<200 {
                editor.insertText(index.isMultiple(of: 6) ? " " : "a", replacementRange: editor.selectedRange())
                Self.settle(window, turns: 2, mode: Self.counting)
            }
            Self.settle(window, mode: Self.counting)
            let typing = Work(PerfCounts.now - before)
            // Read now: the poll below lets other tests run, and their windows can take the keyboard.
            let typed = (window.firstResponder === editor ? editor.string : field.stringValue).count

            let scroll = try #require(window.contentView.flatMap(Self.scrollView))
            // Every earlier page built first: they come in lots on timers of their own, which a
            // count mustn't depend on. Then the scroll is the same every run. Asked of this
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
            StagedZoomTests.move(scroll, to: scroll.viewport.end)
            Self.settle(window)
            before = PerfCounts.now
            var screens = 0.0
            while scroll.viewport.offset > 0 {
                let step = min(scroll.viewport.offset, scroll.viewport.height * 0.8)
                StagedZoomTests.move(scroll, to: scroll.viewport.offset - step)
                Self.settle(window, turns: 2, mode: Self.counting)
                screens += step / scroll.viewport.height
            }
            Self.settle(window, mode: Self.counting)
            let scrolled = Work(PerfCounts.now - before)
            Diagnostics.recorder.flush(wait: true)
            let lines = DiagnosticsRecorder.files(in: folder)
                .compactMap { try? String(contentsOf: $0.url, encoding: .utf8) }
                .reduce(0) { $0 + $1.split(separator: "\n").count }
            editor.string = ""
            return (typing, scrolled, lines, typed, screens)
        }

        @Test func recordingAddsNoViewWorkToTypingOrScrolling() async throws {
            // Off first, so anything kept for the process (decoded pictures, fonts) is warm for on.
            let off = try await run(recording: false)
            let on = try await run(recording: true)
            #expect(off.lines == 0)
            #expect(on.lines > 0, "recording wrote nothing")
            // With the whole chat built, scrolling builds no row on the Mac, whose stack isn't
            // lazy, and typing builds none either. What's checked is that both happened.
            #expect(on.typed == 200 && off.typed == 200)
            #expect(on.screens > 20, "the scroll covered \(on.screens) screens")
            print("Diagnostics cost: off \(off), on \(on)")
            #expect(on.typing == off.typing)
            #expect(on.scroll == off.scroll)
        }
    }
#endif
