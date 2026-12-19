#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    @MainActor struct MessageBoxReturnTests {
        @Observable final class Draft {
            var text = "帮我检查一下"
            var sent: [String] = []
        }

        private let draft = Draft()
        private let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 500, height: 100), styleMask: [.titled],
            backing: .buffered, defer: false)

        private func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        private func withBox(
            commandReturn: Bool = false, approvalKeys: ApprovalKeys? = nil, _ test: (NSTextView) throws -> Void
        ) throws {
            let suite = UUID().uuidString
            let settings = try #require(UserDefaults(suiteName: suite))
            defer { settings.removePersistentDomain(forName: suite) }
            settings.set(commandReturn, forKey: AppPreferences.commandReturnKey)
            @Bindable var draft = draft
            let box = MessageBox(
                conversation: "forge", text: $draft.text,
                placeholder: "Message", isRunning: false, canSend: true, stopLabel: "Stop",
                approvalKeys: approvalKeys, send: { draft.sent.append($0) }, stop: {})
            window.isReleasedWhenClosed = false
            defer { window.close() }
            let host = NSHostingView(rootView: box.defaultAppStorage(settings))
            window.contentView = host
            host.layoutSubtreeIfNeeded()
            let field = try #require(field(in: host))
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            editor.setSelectedRange(NSRange(location: draft.text.utf16.count, length: 0))
            try test(editor)
        }

        enum Key { case standard, commandReturn, keypadEnter }

        private func press(_ key: Key) throws {
            let characters = key == .keypadEnter ? "\u{3}" : "\r"
            let modifiers: NSEvent.ModifierFlags =
                switch key {
                case .standard: []
                case .commandReturn: .command
                case .keypadEnter: .numericPad
                }
            let event = try #require(
                NSEvent.keyEvent(
                    with: .keyDown, location: .zero, modifierFlags: modifiers,
                    timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: window.windowNumber, context: nil, characters: characters,
                    charactersIgnoringModifiers: characters, isARepeat: false, keyCode: key == .keypadEnter ? 76 : 36))
            window.sendEvent(event)
            window.contentView?.layoutSubtreeIfNeeded()
        }

        /// An offscreen window has a field editor, but isn't NSApp.keyWindow. Set the marked
        /// text on that editor directly so the test doesn't depend on the Mac's input source.
        @Test(arguments: [Key.standard, .commandReturn, .keypadEnter])
        func returnCommitsBeforeTheSendShortcutSends(shortcut: Key) throws {
            try withBox(commandReturn: shortcut == .commandReturn) { editor in
                let prefix = draft.text
                let letters = "docker"
                editor.setMarkedText(
                    letters, selectedRange: NSRange(location: letters.utf16.count, length: 0),
                    replacementRange: editor.selectedRange())
                try #require(editor.hasMarkedText())
                try #require(draft.text == prefix)
                try #require(editor.string == prefix + letters)

                try press(shortcut == .keypadEnter ? .keypadEnter : .standard)
                #expect(draft.sent.isEmpty)
                #expect(!editor.hasMarkedText())
                #expect(draft.text == prefix + letters)
                #expect(editor.string == prefix + letters)

                try press(shortcut)
                #expect(draft.sent == [prefix + letters])
                #expect(draft.text.isEmpty)
            }
        }

        @Test func returnAddsANewLineWhenCommandReturnSends() throws {
            try withBox(commandReturn: true) { _ in
                let prefix = draft.text
                try press(.standard)
                #expect(draft.sent.isEmpty)
                #expect(draft.text == prefix + "\n")
            }
        }

        @Test func keypadEnterDoesNotApproveAnEmptyBox() throws {
            draft.text = ""
            let prompt = ApprovalPrompt(id: "a1", sessionID: "s", command: "test", description: "", choices: [.once])
            var answers: [ApprovalPrompt.Choice] = []
            let keys = ApprovalKeys(prompt) { answers.append($0) }
            try withBox(approvalKeys: keys) { _ in
                try press(.keypadEnter)
                #expect(answers.isEmpty)
                try press(.standard)
                #expect(answers == [.once])
            }
        }
    }
#endif
