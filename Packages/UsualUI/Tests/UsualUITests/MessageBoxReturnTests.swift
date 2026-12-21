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

        private func withBox(
            commandReturn: Bool = false, approvalKeys: ApprovalKeys? = nil, mentions: [Mention] = [],
            _ test: (NSTextView) throws -> Void
        ) throws {
            let suite = UUID().uuidString
            let settings = try #require(UserDefaults(suiteName: suite))
            defer { settings.removePersistentDomain(forName: suite) }
            settings.set(commandReturn, forKey: AppPreferences.commandReturnKey)
            @Bindable var draft = draft
            // A clock that stands still: every press comes at once, however slow the machine.
            let box = MessageBox(
                conversation: "forge", text: $draft.text,
                placeholder: "Message", isRunning: false, canSend: true, stopLabel: "Stop", mentions: mentions,
                approvalKeys: approvalKeys, send: { draft.sent.append($0) }, stop: {},
                now: { Date(timeIntervalSinceReferenceDate: 0) })
            window.isReleasedWhenClosed = false
            defer { window.close() }
            let editor = try KeyWindow.focusField(in: window, showing: box.defaultAppStorage(settings))
            try test(editor)
        }

        private func press(_ key: KeyWindow.Key) throws { try KeyWindow.press(key, in: window) }

        /// An offscreen window has a field editor, but isn't NSApp.keyWindow. Set the marked
        /// text on that editor directly so the test doesn't depend on the Mac's input source.
        @Test(arguments: [KeyWindow.Key.standard, .commandReturn, .keypadEnter, .fnReturn])
        func theSendShortcutCommitsBeforeItSends(shortcut: KeyWindow.Key) throws {
            try withBox(commandReturn: shortcut == .commandReturn) { editor in
                let prefix = draft.text
                let letters = KeyWindow.mark("docker", in: editor)
                try #require(draft.text == prefix)

                try press(shortcut)
                #expect(draft.sent.isEmpty)
                #expect(!editor.hasMarkedText())
                #expect(draft.text == prefix + letters)
                #expect(editor.string == prefix + letters)

                try press(shortcut)
                #expect(draft.sent == [prefix + letters])
                #expect(draft.text.isEmpty)
            }
        }

        @Test(arguments: [KeyWindow.Key.standard, .commandReturn, .keypadEnter, .fnReturn])
        func theSendShortcutSendsWhenNothingIsComposed(shortcut: KeyWindow.Key) throws {
            try withBox(commandReturn: shortcut == .commandReturn) { _ in
                let message = draft.text
                try press(shortcut)
                #expect(draft.sent == [message])
            }
        }

        @Test func returnCommitsAndAddsNoLineWhenCommandReturnSends() throws {
            try withBox(commandReturn: true) { editor in
                let prefix = draft.text
                let letters = KeyWindow.mark("docker", in: editor)
                try press(.standard)
                #expect(!editor.hasMarkedText())
                #expect(draft.text == prefix + letters)
                #expect(draft.sent.isEmpty)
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

        /// Type, Return, one word, Return: two messages, even within the moment a menu pick holds.
        @Test(arguments: [KeyWindow.Key.standard, .commandReturn])
        func aSecondMessageSentAtOnceStillGoes(shortcut: KeyWindow.Key) throws {
            try withBox(commandReturn: shortcut == .commandReturn) { editor in
                let first = draft.text
                try press(shortcut)
                editor.insertText("ok", replacementRange: editor.selectedRange())
                window.contentView?.layoutSubtreeIfNeeded()
                try #require(draft.text == "ok")
                try press(shortcut)
                #expect(draft.sent == [first, "ok"], "\(draft.sent)")
            }
        }

        /// A line break first, then a send at once: the message still goes.
        @Test func sendingRightAfterANewLineGoes() throws {
            try withBox { _ in
                let first = draft.text
                try KeyWindow.press(.shiftReturn, in: window)
                try press(.standard)
                #expect(draft.sent == [first + "\n"])
            }
        }

        /// Return picks from the `@` menu; a Return straight after doesn't send what you picked.
        @Test func returnRightAfterAPickDoesNotSendIt() throws {
            draft.text = "@fo"
            let forge = Mention(id: "forge", name: "Forge", contact: Contact(id: "forge", name: "Forge"))
            try withBox(mentions: [forge]) { _ in
                try press(.standard)
                #expect(draft.text == "@forge ")
                #expect(draft.sent.isEmpty)
                try press(.standard)
                #expect(draft.sent.isEmpty)
                try press(.standard)
                #expect(draft.sent == ["@forge "])
            }
        }

        @Test func keypadEnterDoesNotApproveAnEmptyBox() throws {
            draft.text = ""
            let prompt = ApprovalPrompt(id: "a1", sessionID: "s", command: "test", description: "", choices: [.once])
            var answers: [ApprovalPrompt.Choice] = []
            let keys = ApprovalKeys(prompt) { answers.append($0) }
            try withBox(approvalKeys: keys) { _ in
                try press(.keypadEnter)
                try press(.fnReturn)
                #expect(answers.isEmpty)
                try press(.standard)
                #expect(answers == [.once])
            }
        }
    }
#endif
