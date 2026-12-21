#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import HermesKit
    @testable import UsualUI

    /// The ⌥Space panel's field: Return and ⌘Return leave text being composed to the input method.
    @MainActor struct QuickMessageReturnTests {
        private let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 600, height: 400), styleMask: [.titled],
            backing: .buffered, defer: false)

        private func withPanel(_ test: (NSTextView, () -> [Contact.ID]) throws -> Void) throws {
            let suite = UUID().uuidString
            let settings = try #require(UserDefaults(suiteName: suite))
            defer { settings.removePersistentDomain(forName: suite) }
            var opened: [Contact.ID] = []
            let panel = QuickMessageView(
                model: AppModel.demo(), shownAt: .now, openChat: { opened.append($0) }, close: {})
            window.isReleasedWhenClosed = false
            defer { window.close() }
            let editor = try KeyWindow.focusField(in: window, showing: panel.defaultAppStorage(settings))
            try test(editor) { opened }
        }

        @Test func returnCommitsTheTextBeforeItSends() throws {
            try withPanel { editor, _ in
                editor.insertText("帮我检查一下", replacementRange: editor.selectedRange())
                let letters = KeyWindow.mark("docker", in: editor)
                try KeyWindow.press(.standard, in: window)
                #expect(!editor.hasMarkedText())
                #expect(editor.string == "帮我检查一下" + letters)
                try KeyWindow.press(.standard, in: window)
                #expect(editor.string.isEmpty)
            }
        }

        @Test(arguments: [KeyWindow.Key.keypadEnter, .fnReturn])
        func enterSendsLikeReturn(key: KeyWindow.Key) throws {
            try withPanel { editor, _ in
                editor.insertText("hello", replacementRange: editor.selectedRange())
                KeyWindow.mark("docker", in: editor)
                try KeyWindow.press(key, in: window)
                #expect(editor.string == "hellodocker")
                try KeyWindow.press(key, in: window)
                #expect(editor.string.isEmpty)
            }
        }

        @Test func commandReturnWaitsForTheTextBeforeItOpensTheChat() throws {
            try withPanel { editor, opened in
                editor.insertText("hello", replacementRange: editor.selectedRange())
                KeyWindow.mark("docker", in: editor)
                try KeyWindow.press(.commandReturn, in: window)
                #expect(opened().isEmpty)
                // A single-line field keeps the mark through ⌘Return; the input method confirms it.
                editor.unmarkText()
                try KeyWindow.press(.commandReturn, in: window)
                #expect(opened().count == 1)
            }
        }
    }
#endif
