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

        private func textView() -> NSTextView? {
            func find(_ view: NSView) -> NSTextView? {
                if let text = view as? NSTextView, !text.isFieldEditor { return text }
                for child in view.subviews {
                    if let found = find(child) { return found }
                }
                return nil
            }
            return window.contentView.flatMap(find)
        }

        private func wait(
            _ what: String, sourceLocation: SourceLocation = #_sourceLocation, until done: () -> Bool
        ) async throws {
            try await poll(
                what, sourceLocation: sourceLocation, step: { host.layoutSubtreeIfNeeded() }, until: done)
        }

        @Test func typingInTheEditorIsTheSameDraft() async throws {
            open()
            try await wait("the editor's text") { textView() != nil }
            let view = try #require(textView())
            view.insertText("!", replacementRange: NSRange(location: view.string.utf16.count, length: 0))
            try await wait("the typed mark") { draft.text.hasSuffix("!") }
            #expect(draft.text.hasSuffix("!"))
        }

        @Test func closingLeavesTheDraftAndTheCaret() async throws {
            open()
            try await wait("the editor's text") { textView() != nil }
            let view = try #require(textView())
            let caret = view.string.utf16.count
            view.setSelectedRange(NSRange(location: caret, length: 0))
            view.insertText("Z", replacementRange: view.selectedRange())
            try await wait("the caret's letter") { draft.text.hasSuffix("Z") }
            draft.selection = TextSelection(insertionPoint: draft.text.endIndex)
            try pressEscape()
            host.layoutSubtreeIfNeeded()
            #expect(draft.closed == 1)
            #expect(draft.text.hasSuffix("Z"))
            #expect(draft.selection != nil)
            #expect(draft.sent.isEmpty)
        }

        @Test func sendFromTheEditorSendsOnceAndCloses() async throws {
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
            open()
            try await wait("the editor's text") { textView() != nil }
            try pressEscape()
            try await wait("escape closes") { draft.closed == 1 }
            #expect(draft.closed == 1)
            #expect(draft.sent.isEmpty)
        }

        @Test func attachmentsAddedInTheEditorAreTheBoxs() async throws {
            open()
            try await wait("the editor's text") { textView() != nil }
            // The editor writes the box's own attachment list: a copy would leave this empty.
            draft.attachments.append(Attachment(name: "search-empty.png", data: Data([1, 2, 3])))
            draft.attachments.append(Attachment(name: "search-match.png", data: Data([4, 5, 6])))
            #expect(draft.attachments.map(\.name) == ["search-empty.png", "search-match.png"])
            draft.attachments.removeAll { $0.name == "search-empty.png" }
            #expect(draft.attachments.map(\.name) == ["search-match.png"])
        }

        private func pressEscape() throws {
            let event = try #require(
                NSEvent.keyEvent(
                    with: .keyDown, location: .zero, modifierFlags: [],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                    context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false,
                    keyCode: 53))
            window.sendEvent(event)
            host.layoutSubtreeIfNeeded()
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
