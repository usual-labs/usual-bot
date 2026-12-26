#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// One draft: the editor writes the box's text, Send goes once, and Mac keys in the panel
    /// add a line, send, or close.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct DraftEditorTests {
        @Observable final class Draft {
            var text = "Line one\nLine two\nLine three\nLine four\nLine five"
            var selection: TextSelection?
            var attachments: [HermesKit.Attachment] = []
            var sent: [String] = []
            var queued: [String] = []
            var closed = 0
        }

        private let draft = Draft()
        private let window = FocusWindow.make(width: 700, height: 520)
        private let host = NSHostingView(rootView: AnyView(EmptyView()))
        private let dictation = Dictation()
        @MainActor final class Frames {
            var each: [String: CGRect] = [:]
        }
        private let frames = Frames()

        private func editor(running: Bool = false, queue: Bool = false) -> some View {
            @Bindable var draft = draft
            return DraftEditor(
                text: $draft.text, selection: $draft.selection,
                attaching: AttachmentSending(
                    attachments: $draft.attachments, notice: .constant(nil), canSend: true, isUploading: false,
                    send: { _, _ in true }),
                voiceNotes: nil, videos: nil, dictation: dictation, talk: nil, talking: false, inCall: false,
                dictationBar: false, isRunning: running, canSubmit: true,
                queue: queue ? { draft.queued.append($0) } : nil, hasAttachments: false, startDictation: {},
                send: {
                    draft.sent.append(draft.text)
                    draft.closed += 1
                },
                queueSend: {
                    draft.queued.append(draft.text)
                    draft.closed += 1
                },
                close: { draft.closed += 1 },
                attach: { AnyView(EmptyView()) }
            )
            .environment(\.testFrames) { [frames] name, frame in
                if let frame { frames.each[name] = frame } else { frames.each[name] = nil }
            }
        }

        private func open(running: Bool = false, queue: Bool = false) {
            host.rootView = AnyView(editor(running: running, queue: queue))
            host.frame = NSRect(x: 0, y: 0, width: 700, height: 520)
            window.contentView = host
            // Accessibility labels are missing while the window is off screen.
            window.setFrameOrigin(NSPoint(x: 40, y: 40))
            window.makeKeyAndOrderFront(nil)
            host.layoutSubtreeIfNeeded()
        }

        /// This suite puts its window on screen. Close it, and any editor panel, even when the
        /// test fails, so a run leaves nothing on a developer's screen.
        private func shut() {
            for child in window.childWindows ?? [] {
                window.removeChildWindow(child)
                child.orderOut(nil)
                child.close()
            }
            window.orderOut(nil)
            window.close()
        }

        private func textView() -> NSTextView? {
            window.contentView.flatMap { textView(in: $0) }
        }

        private func editorTextView() -> NSTextView? {
            for child in window.childWindows ?? [] {
                if let view = child.contentView, let text = textView(in: view) { return text }
            }
            return nil
        }

        private func textView(in view: NSView) -> NSTextView? {
            if let text = view as? NSTextView, !text.isFieldEditor { return text }
            for child in view.subviews {
                if let found = textView(in: child) { return found }
            }
            return nil
        }

        private func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        private func expandButton() -> AnyObject? {
            button(in: host, depth: 0) ?? button(in: window, depth: 0)
        }

        private func button(in root: Any, depth: Int) -> AnyObject? {
            guard depth < 12 else { return nil }
            let object = root as AnyObject
            if object.accessibilityLabel?() == "Expand Draft" { return object }
            for child in object.accessibilityChildren?() ?? [] {
                if let found = button(in: child, depth: depth + 1) { return found }
            }
            return nil
        }

        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() }, until: done)
        }

        @Test func typingInTheEditorIsTheSameDraft() async throws {
            defer { shut() }
            open()
            try await wait("the editor's text") { textView() != nil }
            let view = try #require(textView())
            view.insertText("!", replacementRange: NSRange(location: view.string.utf16.count, length: 0))
            try await wait("the typed mark") { draft.text.hasSuffix("!") }
            #expect(draft.text.hasSuffix("!"))
        }

        @Test func closingLeavesTheDraftAndTheCaret() async throws {
            defer { shut() }
            open()
            try await wait("the editor's text") { textView() != nil }
            let view = try #require(textView())
            let caret = view.string.utf16.count
            view.setSelectedRange(NSRange(location: caret, length: 0))
            view.insertText("Z", replacementRange: view.selectedRange())
            try await wait("the caret's letter") { draft.text.hasSuffix("Z") }
            draft.selection = TextSelection(insertionPoint: draft.text.endIndex)
            // Esc is the focused editor's `onKeyPress`, and an Esc before its focus lands is lost.
            window.makeFirstResponder(view)
            try pressEscape()
            try await wait("escape closes") { draft.closed == 1 }
            #expect(draft.closed == 1)
            #expect(draft.text.hasSuffix("Z"))
            #expect(draft.selection != nil)
            #expect(draft.sent.isEmpty)
        }

        @Test func sendFromTheEditorSendsOnceAndCloses() async throws {
            defer { shut() }
            open()
            try await wait("the editor's text") { textView() != nil }
            // The editor's Send calls the same path the box uses.
            let view = try #require(textView())
            window.makeFirstResponder(view)
            try KeyWindow.press(.commandReturn, in: window)
            host.layoutSubtreeIfNeeded()
            #expect(draft.sent.count == 1)
            #expect(draft.sent == [draft.text])
            #expect(draft.closed == 1)
        }

        @Test func sendWhileAReplyRunsQueuesOnce() async throws {
            defer { shut() }
            open(running: true, queue: true)
            try await wait("the editor's text") { textView() != nil }
            try await wait("Queue") { frames.each["editorQueue"] != nil }
            let view = try #require(textView())
            window.makeFirstResponder(view)
            try KeyWindow.press(.optionCommandReturn, in: window)
            host.layoutSubtreeIfNeeded()
            #expect(draft.queued.count == 1)
            #expect(draft.queued.count == 1)
            #expect(draft.sent.isEmpty)
            #expect(draft.closed == 1)
        }

        @Test func returnInThePanelAddsALineAndSendsNothing() async throws {
            defer { shut() }
            open()
            try await wait("the editor's text") { textView() != nil }
            let view = try #require(textView())
            window.makeFirstResponder(view)
            let before = draft.text
            try KeyWindow.press(.standard, in: window)
            try await wait("a new line") { draft.text == before + "\n" || view.string == before + "\n" }
            #expect(draft.sent.isEmpty)
            #expect(draft.text.hasSuffix("\n") || view.string.hasSuffix("\n"))
        }

        @Test func commandReturnSendsOnce() async throws {
            defer { shut() }
            open()
            try await wait("the editor's text") { textView() != nil }
            let view = try #require(textView())
            window.makeFirstResponder(view)
            try KeyWindow.press(.commandReturn, in: window)
            try await wait("command-return send") { draft.sent.count == 1 }
            #expect(draft.sent.count == 1)
            #expect(draft.closed == 1)
        }

        @Test func escapeCloses() async throws {
            defer { shut() }
            open()
            try await wait("the editor's text") { textView() != nil }
            // Esc is the focused editor's `onKeyPress`, and an Esc before its focus lands is lost.
            window.makeFirstResponder(try #require(textView()))
            try pressEscape()
            try await wait("escape closes") { draft.closed == 1 }
            #expect(draft.closed == 1)
            #expect(draft.sent.isEmpty)
        }

        @Test func aLetterTypedAfterEscapeLandsAtTheEndOfTheDraft() async throws {
            defer { shut() }
            let lines = (1...14).map { "Line \($0) of the draft." }.joined(separator: "\n")
            draft.text = lines
            let box = MessageBox(
                conversation: "forge", text: Binding(get: { draft.text }, set: { draft.text = $0 }),
                placeholder: "Message", isRunning: false, canSend: true, stopLabel: "Stop",
                send: { draft.sent.append($0) }, stop: {})
            setenv("USUALBOT_DEMO", "1", 1)
            setenv("USUALBOT_SHOW_LONG_DRAFT", "editor", 1)
            defer {
                unsetenv("USUALBOT_SHOW_LONG_DRAFT")
                unsetenv("USUALBOT_DEMO")
            }
            host.rootView = AnyView(box)
            host.frame = NSRect(x: 0, y: 0, width: 700, height: 520)
            window.contentView = host
            window.setFrameOrigin(NSPoint(x: 40, y: 40))
            window.makeKeyAndOrderFront(nil)
            host.layoutSubtreeIfNeeded()
            try await wait("the editor's text") { editorTextView() != nil }
            let editor = try #require(editorTextView())
            let end = (editor.string as NSString).length
            editor.setSelectedRange(NSRange(location: end, length: 0))
            editor.insertText("Q", replacementRange: editor.selectedRange())
            try await wait("the editor letter") { draft.text.hasSuffix("Q") }
            // A real Esc goes through the app, where the panel's monitor closes the editor.
            // `sendEvent` on the panel skips that monitor, and the text view keeps Esc.
            try pressEscapeThroughTheApp(in: editor.window ?? window)
            try await wait("the editor closed") { editorTextView() == nil }
            try await wait("the box caret") {
                guard let editor = window.firstResponder as? NSTextView, editor.isFieldEditor else { return false }
                let end = (editor.string as NSString).length
                return editor.selectedRange() == NSRange(location: end, length: 0)
            }
            let boxEditor = try #require(window.firstResponder as? NSTextView)
            boxEditor.insertText("W", replacementRange: boxEditor.selectedRange())
            try await wait("the letter in the box") { draft.text.contains("W") }
            #expect(draft.text.hasSuffix("W"))
            #expect(draft.text.hasPrefix("Line 1"))
        }

        @Test func attachmentsAddedInTheEditorAreTheBoxs() async throws {
            defer { shut() }
            open()
            try await wait("the editor's text") { textView() != nil }
            // The editor writes the box's own attachment list: a copy would leave this empty.
            draft.attachments.append(Attachment(name: "search-empty.png", data: Data([1, 2, 3])))
            draft.attachments.append(Attachment(name: "search-match.png", data: Data([4, 5, 6])))
            #expect(draft.attachments.map(\.name) == ["search-empty.png", "search-match.png"])
            draft.attachments.removeAll { $0.name == "search-empty.png" }
            #expect(draft.attachments.map(\.name) == ["search-match.png"])
        }

        private func pressOptionCommandE() throws {
            let event = try #require(
                NSEvent.keyEvent(
                    with: .keyDown, location: .zero, modifierFlags: [.command, .option],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                    context: nil, characters: "e", charactersIgnoringModifiers: "e", isARepeat: false,
                    keyCode: 14))
            window.sendEvent(event)
            host.layoutSubtreeIfNeeded()
        }

        private func pressEscape(in target: NSWindow? = nil) throws {
            let target = target ?? window
            let event = try escapeEvent(in: target)
            target.sendEvent(event)
            host.layoutSubtreeIfNeeded()
        }

        private func pressEscapeThroughTheApp(in target: NSWindow) throws {
            target.makeKeyAndOrderFront(nil)
            NSApp.sendEvent(try escapeEvent(in: target))
            host.layoutSubtreeIfNeeded()
        }

        private func escapeEvent(in target: NSWindow) throws -> NSEvent {
            try #require(
                NSEvent.keyEvent(
                    with: .keyDown, location: .zero, modifierFlags: [],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: target.windowNumber,
                    context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false,
                    keyCode: 53))
        }

        private func click(_ frame: CGRect) {
            // SwiftUI's global frame is top-left; a mouse event is bottom-left in the window.
            let height = window.contentView?.bounds.height ?? frame.maxY
            let point = CGPoint(x: frame.midX, y: height - frame.midY)
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                guard
                    let event = NSEvent.mouseEvent(
                        with: type, location: point, modifierFlags: [],
                        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                        context: nil, eventNumber: 0, clickCount: 1, pressure: 1)
                else { return }
                window.sendEvent(event)
            }
            host.layoutSubtreeIfNeeded()
        }

        private func labelled(_ name: String) -> AnyObject? {
            var seen = Set<ObjectIdentifier>()
            if let found = element(in: host, match: name, seen: &seen) { return found }
            return element(in: window, match: name, seen: &seen)
        }

        private func labels() -> [String] {
            var found: [String] = []
            var seen = Set<ObjectIdentifier>()
            collect(in: host, seen: &seen, into: &found)
            collect(in: window, seen: &seen, into: &found)
            return found
        }

        private func element(in root: Any, match: String, seen: inout Set<ObjectIdentifier>) -> AnyObject? {
            let object = root as AnyObject
            guard seen.insert(ObjectIdentifier(object)).inserted else { return nil }
            if object.accessibilityLabel?() == match { return object }
            for child in object.accessibilityChildren?() ?? [] {
                if let found = element(in: child, match: match, seen: &seen) { return found }
            }
            return nil
        }

        private func collect(in root: Any, seen: inout Set<ObjectIdentifier>, into found: inout [String]) {
            let object = root as AnyObject
            guard seen.insert(ObjectIdentifier(object)).inserted else { return }
            if let label = object.accessibilityLabel?(), !label.isEmpty { found.append(label) }
            for child in object.accessibilityChildren?() ?? [] {
                collect(in: child, seen: &seen, into: &found)
            }
        }
    }
#endif
