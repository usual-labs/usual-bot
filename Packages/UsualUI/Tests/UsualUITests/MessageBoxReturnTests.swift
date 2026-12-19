#if os(macOS)
    import AppKit
    import SwiftUI
    import Testing

    @testable import UsualUI

    @MainActor struct MessageBoxReturnTests {
        @Observable final class Draft {
            var text = "帮我检查一下"
        }

        private func field(in view: NSView) -> NSTextField? {
            if let field = view as? NSTextField, field.isEditable { return field }
            return view.subviews.lazy.compactMap { field(in: $0) }.first
        }

        /// An offscreen window has a field editor, but isn't NSApp.keyWindow. Set the marked
        /// text on that editor directly so the test doesn't depend on the Mac's input source.
        @Test(arguments: [false, true])
        func returnCommitsBeforeTheSendShortcutSends(commandReturn: Bool) throws {
            let suite = UUID().uuidString
            let settings = try #require(UserDefaults(suiteName: suite))
            defer { settings.removePersistentDomain(forName: suite) }
            settings.set(commandReturn, forKey: AppPreferences.commandReturnKey)
            @Bindable var draft = Draft()
            let prefix = draft.text
            let letters = "docker"
            var sent: [String] = []
            let box = MessageBox(
                conversation: "forge", text: $draft.text,
                placeholder: "Message", isRunning: false, canSend: true, stopLabel: "Stop",
                send: { sent.append($0) }, stop: {})
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 500, height: 100), styleMask: [.titled],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            defer { window.close() }
            let host = NSHostingView(rootView: box.defaultAppStorage(settings))
            window.contentView = host
            host.layoutSubtreeIfNeeded()
            let field = try #require(field(in: host))
            try #require(window.makeFirstResponder(field))
            let editor = try #require(window.firstResponder as? NSTextView)
            editor.setMarkedText(
                letters, selectedRange: NSRange(location: letters.utf16.count, length: 0),
                replacementRange: NSRange(location: prefix.utf16.count, length: 0))
            try #require(editor.hasMarkedText())
            try #require(draft.text == prefix)
            try #require(editor.string == prefix + letters)

            func pressReturn(_ modifiers: NSEvent.ModifierFlags = []) throws {
                let key = try #require(
                    NSEvent.keyEvent(
                        with: .keyDown, location: .zero, modifierFlags: modifiers,
                        timestamp: ProcessInfo.processInfo.systemUptime,
                        windowNumber: window.windowNumber, context: nil, characters: "\r",
                        charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36))
                window.sendEvent(key)
                host.layoutSubtreeIfNeeded()
            }

            try pressReturn()
            #expect(sent.isEmpty)
            #expect(!editor.hasMarkedText())
            #expect(draft.text == prefix + letters)
            #expect(editor.string == prefix + letters)

            try pressReturn(commandReturn ? .command : [])
            #expect(sent == [prefix + letters])
            #expect(draft.text.isEmpty)
        }
    }
#endif
